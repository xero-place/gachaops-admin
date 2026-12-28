'use client';

// 弊社スタッフのホーム。今日の売上とメダル（全企業・全マシンの合計）、確認が必要なこと、よく使う作業。
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight, ChartColumn, ChevronRight, MonitorSmartphone, Play, QrCode, PartyPopper, UserCog, UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { api } from '@/lib/api';
import { fetchAllDevices, isOffline } from '@/lib/all-devices';
import { fmtUsdCents } from '@/lib/market';
import { signupAdmin, type HomeSummary } from '@/lib/signup-admin';
import { useCurrentUser } from '@/lib/use-current-user';
import { cn } from '@/lib/utils';
import { useLocale } from '@/store/useLocale';
import type { Device, SalesStat } from '@/types/domain';
import { DayBars, type DayValue } from './day-bars';
import { Headline, Switch } from './figures';
import { tr } from '@/i18n/tr';

interface Bucket { cash_yen: number; qr_yen: number; total_yen: number; medal_count: number; qr_usd_minor?: number }
interface Stock { device_id: string; remaining_balls: number; is_low: boolean; free_mode?: boolean }

const TASKS: { title: string; items: { href: string; icon: LucideIcon; label: string }[] }[] = [
  {
    get title() { return tr('顧客'); },
    items: [
      { href: '/customers/invite', icon: UserPlus, get label() { return tr('新しい顧客を登録する'); } },
      { href: '/customers/assign-machines', icon: MonitorSmartphone, get label() { return tr('顧客にマシンを追加する'); } },
      { href: '/customers', icon: UserCog, get label() { return tr('顧客の画面を操作する'); } },
    ],
  },
  {
    get title() { return tr('マシン'); },
    items: [
      { href: '/machines/move', icon: ArrowLeftRight, get label() { return tr('マシンを別の顧客へ移す'); } },
      { href: '/machines/qr', icon: QrCode, get label() { return tr('QR決済を入れる・切る'); } },
      { href: '/device-groups', icon: PartyPopper, get label() { return tr('演出を変える'); } },
    ],
  },
  {
    get title() { return tr('映像と売上'); },
    items: [
      { href: '/play', icon: Play, get label() { return tr('映像を流す・止める'); } },
      { href: '/sales-events', icon: ChartColumn, get label() { return tr('売上を見る'); } },
    ],
  },
];

const num = (n: number) => n.toLocaleString('ja-JP');
const yen = (n: number) => `¥${num(n)}`;

export function StaffHome() {
  const { user } = useCurrentUser();
  const ownId = user?.customer_id ?? '';
  const en = useLocale((s) => s.locale) === 'en';
  const [summary, setSummary] = useState<HomeSummary | null>(null);
  const [today, setToday] = useState<Bucket | null>(null);
  const [days, setDays] = useState<SalesStat[] | null>(null);
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [stock, setStock] = useState<Stock[] | null>(null);
  const [show, setShow] = useState<'yen' | 'medal'>('yen');

  // 1つが読めなくても、ほかは出す（読めなかった所は「—」）
  useEffect(() => {
    let alive = true;
    const load = <T,>(p: Promise<T>, set: (v: T) => void) => {
      p.then((v) => { if (alive) set(v); }).catch(() => undefined);
    };
    load(signupAdmin.homeSummary(), setSummary);
    load(api.get<{ today: Bucket }>('/sales-events/summary'), (r) => setToday(r.today));
    load(api.get<SalesStat[]>('/stats/sales?days=14'), setDays);
    load(fetchAllDevices(), setDevices);
    load(api.get<Stock[]>('/gacha/machines'), setStock);
    return () => { alive = false; };
  }, []);

  const lists = useMemo(() => {
    if (!devices) return null;
    const left = new Map((stock ?? []).map((s) => [s.device_id, s]));
    const has = (d: Device, f: (s: Stock) => boolean) => {
      const s = left.get(d.id);
      return !!s && !s.free_mode && f(s);
    };
    return {
      offline: devices.filter(isOffline),
      soldOut: stock && devices.filter((d) => has(d, (s) => s.remaining_balls <= 0)),
      low: stock && devices.filter((d) => has(d, (s) => s.is_low && s.remaining_balls > 0)),
    };
  }, [devices, stock]);

  // 今日の棒は、上に出している数字と必ず同じにする
  const bars: DayValue[] | null = days && days.map((d, i) => {
    const now = i === days.length - 1 ? today : null;
    return {
      date: d.date,
      value: show === 'yen' ? (now?.total_yen ?? d.revenue_yen) : (now?.medal_count ?? d.medal_count ?? 0),
    };
  });

  return (
    <div className="w-full max-w-[1320px]">
      <div className="grid gap-x-14 gap-y-9 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:max-xl:gap-x-10">
        <section aria-label={tr('今日の売上')} className="min-w-0">
          <Headline
            main={{ label: tr('今日の売上'), value: today && yen(today.total_yen) }}
            side={{ label: tr('今日のメダル'), value: today && num(today.medal_count), unit: tr('枚') }}
          />
          <div className="mt-4 flex flex-wrap items-center gap-x-7 gap-y-2">
            <dl className="flex flex-wrap gap-x-7 gap-y-1 text-sm">
              <Part label={tr('現金')} value={today && yen(today.cash_yen)} />
              <Part label={tr('キャッシュレス')} value={today && yen(today.qr_yen)} />
              {!!today?.qr_usd_minor && <Part label={tr('ドル')} value={fmtUsdCents(today.qr_usd_minor)} />}
            </dl>
            <div className="max-sm:w-full sm:ml-auto">
              <Switch value={show} onChange={setShow} options={[['yen', tr('売上')], ['medal', en ? 'Medals' : 'メダル']]} />
            </div>
          </div>
          <div className="mt-3 min-h-[190px] sm:mt-6 sm:min-h-[224px]">
            {bars && <DayBars className="sm:h-[224px]" data={bars} today={bars[bars.length - 1].date} format={(v) => (show === 'yen' ? yen(v) : tr('{0}枚', num(v)))} />}
          </div>
        </section>

        <section className="min-w-0">
          <h2 className="mb-3 text-[15px] font-bold">{tr('確認が必要なこと')}</h2>
          <div className="border-b">
            <MachineRow label={tr('売り切れ')} list={lists?.soldOut} ownId={ownId} urgent href="/devices?soldout=1" />
            <MachineRow label={tr('もうすぐ売り切れ')} list={lists?.low} ownId={ownId} href="/devices?low=1" />
            <MachineRow label={tr('オフライン')} list={lists?.offline} ownId={ownId} urgent href="/devices?status=offline&from=home" />
            <Row label={tr('承認待ちの顧客')} value={summary?.pending_signups} unit={tr('件')} href="/customers/approvals" />
            <Row label={tr('排出の確認')} value={summary?.unconfirmed_dispense_7d} unit={tr('件')} alert href="/sales-events?undispensed=1" />
          </div>
        </section>
      </div>

      <section className="mt-10 lg:mt-12">
        <h2 className="mb-5 text-[15px] font-bold">{tr('よく使う作業')}</h2>
        <div className="grid gap-x-14 gap-y-7 md:grid-cols-3 md:max-xl:gap-x-8">
          {TASKS.map((g) => (
            <div key={g.title} className="min-w-0">
              <h3 className="mb-2 text-[13px] text-muted-foreground">{g.title}</h3>
              <ul className="divide-y border-y md:border-b-0">
                {g.items.map((x) => (
                  <li key={x.label}>
                    <Link href={x.href} className="group flex min-h-[48px] items-center gap-3 py-2 text-sm font-bold leading-snug">
                      <x.icon className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1 underline-offset-4 group-hover:underline">{x.label}</span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Part({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-bold tabular-nums">{value ?? '—'}</dd>
    </div>
  );
}

const NAMES = 4;

/** 台数は全部のマシンの合計。番号はお客様のマシンを出し、弊社のマシンは台数でまとめる */
function MachineRow({ label, list, ownId, urgent = false, href }: {
  label: string; list: Device[] | null | undefined; ownId: string; urgent?: boolean; href: string;
}) {
  const theirs = (list ?? []).filter((d) => d.customer_id !== ownId);
  const own = (list?.length ?? 0) - theirs.length;
  const names = theirs.slice(0, NAMES).map((d) => d.name).join('・');
  const rest = theirs.length - NAMES;
  const sub = [
    names && (rest > 0 ? tr('{0} ほか{1}台', names, num(rest)) : names),
    own > 0 && tr('弊社のマシン {0}台', num(own)),
  ].filter(Boolean).join(' ／ ');
  return <Row label={label} sub={sub} value={list?.length} unit={tr('台')} alert={urgent && theirs.length > 0} href={href} />;
}

function Row({ label, sub, value, unit, alert = false, href }: {
  label: string; sub?: string; value: number | undefined; unit: string; alert?: boolean; href: string;
}) {
  const none = !value;
  return (
    <Link href={href} className="flex min-h-[56px] items-center gap-3 border-t py-2 transition-colors hover:bg-accent">
      <span className="min-w-0 flex-1">
        <span className={cn('block text-sm', none ? 'text-muted-foreground' : 'font-bold')}>{label}</span>
        {sub && <span className="block text-[13px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">{sub}</span>}
      </span>
      <span className={cn('shrink-0 whitespace-nowrap text-xl font-bold tabular-nums', none ? 'font-normal text-muted-foreground' : alert && 'text-destructive')}>
        {value === undefined ? '—' : num(value)}
        {value !== undefined && <span className="ml-1 text-sm font-normal text-muted-foreground">{unit}</span>}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
    </Link>
  );
}
