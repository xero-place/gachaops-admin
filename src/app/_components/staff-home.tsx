'use client';

// 弊社スタッフのホーム。今日の売上とメダル（全企業・全マシンの合計）、確認が必要なこと、よく使う作業。
import Link from 'next/link';
import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight, ChartColumn, ChevronRight, MonitorSmartphone, Play, QrCode, Sparkles, UserCog, UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { api } from '@/lib/api';
import { fetchAllDevices, isOffline } from '@/lib/all-devices';
import { fmtUsdCents } from '@/lib/market';
import { signupAdmin, type HomeSummary } from '@/lib/signup-admin';
import { useCurrentUser } from '@/lib/use-current-user';
import { cn } from '@/lib/utils';
import type { Device, SalesStat } from '@/types/domain';
import { DayBars, type DayValue } from './day-bars';
import { tr } from '@/i18n/tr';

interface Bucket { cash_yen: number; qr_yen: number; total_yen: number; medal_count: number; qr_usd_minor?: number }
interface Stock { device_id: string; remaining_balls: number; is_low: boolean; free_mode?: boolean }

// 「|」は、狭い画面で行を分けてよい所
const TASKS: { href: string; icon: LucideIcon; label: string }[] = [
  { href: '/customers/invite', icon: UserPlus, get label() { return tr('新しい顧客を|登録する'); } },
  { href: '/play', icon: Play, get label() { return tr('映像を|流す・止める'); } },
  { href: '/customers/assign-machines', icon: MonitorSmartphone, get label() { return tr('顧客にマシンを|追加する'); } },
  { href: '/machines/move', icon: ArrowLeftRight, get label() { return tr('マシンを別の|顧客へ移す'); } },
  { href: '/customers', icon: UserCog, get label() { return tr('顧客の画面を|操作する'); } },
  { href: '/machines/qr', icon: QrCode, get label() { return tr('QR決済を|入れる・切る'); } },
  { href: '/device-groups', icon: Sparkles, get label() { return tr('演出を|変える'); } },
  { href: '/sales-events', icon: ChartColumn, get label() { return tr('売上を|見る'); } },
];

const num = (n: number) => n.toLocaleString('ja-JP');
const yen = (n: number) => `¥${num(n)}`;

export function StaffHome() {
  const { user } = useCurrentUser();
  const ownId = user?.customer_id ?? '';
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

  // 桁が増えたら、2つとも字を小さくして重ならないようにする
  const digits = String(Math.max(today?.total_yen ?? 0, today?.medal_count ?? 0)).length;

  return (
    <div className="flex w-full max-w-[1320px] flex-col gap-5 lg:gap-7">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:gap-[18px]">
        <section aria-label={tr('今日の売上')} className="flex min-w-0 flex-col rounded-card border bg-card p-4 sm:p-6">
          <div className="grid grid-cols-2 gap-3">
            <Figure label={tr('今日の売上')} value={today && yen(today.total_yen)} digits={digits} on={show === 'yen'} onClick={() => setShow('yen')} />
            <Figure label={tr('今日のメダル')} value={today && num(today.medal_count)} unit={tr('枚')} digits={digits} on={show === 'medal'} onClick={() => setShow('medal')} />
          </div>
          <dl className="mt-4 flex flex-wrap gap-x-7 gap-y-1 px-1 text-sm">
            <Part label={tr('現金')} value={today && yen(today.cash_yen)} />
            <Part label={tr('キャッシュレス')} value={today && yen(today.qr_yen)} />
            {!!today?.qr_usd_minor && <Part label={tr('ドル')} value={fmtUsdCents(today.qr_usd_minor)} />}
          </dl>
          <div className="mt-6 flex min-h-[190px] flex-1 flex-col justify-end">
            {bars && <DayBars data={bars} today={bars[bars.length - 1].date} format={(v) => (show === 'yen' ? yen(v) : tr('{0}枚', num(v)))} />}
          </div>
        </section>

        <section className="flex min-w-0 flex-col overflow-hidden rounded-card border bg-card">
          <h2 className="px-5 pb-3.5 pt-5 text-[15px] font-bold">{tr('確認が必要なこと')}</h2>
          <MachineRow label={tr('売り切れ')} list={lists?.soldOut} ownId={ownId} href="/devices?soldout=1" />
          <MachineRow label={tr('もうすぐ売り切れ')} list={lists?.low} ownId={ownId} href="/devices?low=1" />
          <MachineRow label={tr('オフライン')} list={lists?.offline} ownId={ownId} href="/devices?status=offline&from=home" />
          <Row label={tr('排出の確認')} value={summary?.unconfirmed_dispense_7d} unit={tr('件')} alert href="/sales-events?undispensed=1" />
          <Row label={tr('承認待ちの顧客')} value={summary?.pending_signups} unit={tr('件')} href="/customers/approvals" />
        </section>
      </div>

      <section>
        <h2 className="mb-3 text-[15px] font-bold">{tr('よく使う作業')}</h2>
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 xl:grid-cols-4">
          {TASKS.map((x) => (
            <Link
              key={x.label}
              href={x.href}
              className="flex min-h-[68px] items-center gap-3 rounded-card border bg-card px-4 py-3 text-sm font-bold leading-snug transition-colors [word-break:keep-all] hover:border-foreground/25 max-sm:text-[13px] max-sm:flex-col max-sm:items-start max-sm:justify-center max-sm:gap-2"
            >
              <x.icon className="h-[21px] w-[21px] shrink-0 text-primary" aria-hidden="true" />
              <span>{x.label.split('|').map((p, i) => <Fragment key={p}>{i > 0 && <wbr />}{p}</Fragment>)}</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

/** 売上とメダル。押すと下のグラフが切り替わる */
function Figure({ label, value, unit, digits, on, onClick }: {
  label: string; value: string | null; unit?: string; digits: number; on: boolean; onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'min-w-0 border-b-[2.5px] px-1 pb-2.5 text-left transition-colors',
        on ? 'border-primary' : 'border-border hover:border-foreground/25',
      )}
    >
      <span className={cn('block text-[13px]', on ? 'font-bold' : 'text-muted-foreground')}>{label}</span>
      <span
        className={cn(
          'mt-0.5 block whitespace-nowrap font-bold leading-tight tracking-tight tabular-nums',
          digits > 8 ? 'text-[clamp(14px,4.5vw,20px)]' : 'text-[clamp(17px,5.6vw,28px)]',
          digits > 7 ? 'sm:text-[26px]' : 'sm:text-[34px]',
        )}
      >
        {value ?? '—'}
        {value !== null && unit && <span className="ml-1 text-sm font-normal tracking-normal text-muted-foreground">{unit}</span>}
      </span>
    </button>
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
function MachineRow({ label, list, ownId, href }: {
  label: string; list: Device[] | null | undefined; ownId: string; href: string;
}) {
  const theirs = (list ?? []).filter((d) => d.customer_id !== ownId);
  const own = (list?.length ?? 0) - theirs.length;
  const names = theirs.slice(0, NAMES).map((d) => d.name).join('・');
  const rest = theirs.length - NAMES;
  const sub = [
    names && (rest > 0 ? tr('{0} ほか{1}台', names, num(rest)) : names),
    own > 0 && tr('弊社のマシン {0}台', num(own)),
  ].filter(Boolean).join(' ／ ');
  return <Row label={label} sub={sub} value={list?.length} unit={tr('台')} alert={theirs.length > 0} href={href} />;
}

function Row({ label, sub, value, unit, alert = false, href }: {
  label: string; sub?: string; value: number | undefined; unit: string; alert?: boolean; href: string;
}) {
  const none = !value;
  return (
    <Link href={href} className="flex min-h-[60px] flex-1 items-center gap-3 border-t px-5 py-2.5 transition-colors hover:bg-accent">
      <span className="min-w-0 flex-1">
        <span className={cn('block text-sm', none ? 'text-muted-foreground' : 'font-bold')}>{label}</span>
        {sub && <span className="block text-[13px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">{sub}</span>}
      </span>
      <span className={cn('shrink-0 whitespace-nowrap text-xl font-bold tabular-nums', none ? 'text-muted-foreground' : alert && 'text-destructive')}>
        {value === undefined ? '—' : num(value)}
        {value !== undefined && <span className="ml-0.5 text-[13px] font-normal">{unit}</span>}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
    </Link>
  );
}
