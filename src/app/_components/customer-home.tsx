'use client';

// お客様のホーム。自社の今日の売上とメダル、確認が必要なこと、よく使う作業。
// 売上は自社に割り当てられてからの日だけを出す。
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock, ChartColumn, ChevronRight, Clock, PackagePlus, PartyPopper, Play, Tag, Upload, UserPlus,
} from 'lucide-react';
import { api } from '@/lib/api';
import { fetchAllDevices, isOffline } from '@/lib/all-devices';
import { fmtUsdCents, useUsCustomers } from '@/lib/market';
import { useCurrentUser } from '@/lib/use-current-user';
import { useLocale } from '@/store/useLocale';
import type { Device, SalesStat } from '@/types/domain';
import { DayBars, type DayValue } from './day-bars';
import { Headline, Switch } from './figures';
import { Part, Row, TaskList, type TaskGroup } from './home-parts';
import { tr } from '@/i18n/tr';

interface Bucket { cash_yen: number; qr_yen: number; total_yen: number; medal_count: number; qr_usd_minor?: number }
interface Stock { device_id: string; remaining_balls: number; is_low: boolean; free_mode?: boolean }

const num = (n: number) => n.toLocaleString('ja-JP');
const yen = (n: number) => `¥${num(n)}`;
const NAMES = 6;

const STEPS = [
  { href: '/programs', get label() { return tr('流したい映像を追加する'); } },
  { href: '/play', get label() { return tr('マシンで映像を流す'); } },
  { href: '/choose-machine?tab=settings', get label() { return tr('1回の価格を確かめる'); } },
];

export function CustomerHome() {
  const { ready, isCustomerAdmin, role } = useCurrentUser();
  const en = useLocale((s) => s.locale) === 'en';
  const usc = useUsCustomers();
  const usd = usc.ready && !usc.failed && usc.ids.size > 0;
  const [sales, setSales] = useState<{ today: Bucket; cumulative: Bucket } | null>(null);
  const [days, setDays] = useState<SalesStat[] | null>(null);
  const [since, setSince] = useState<{ assigned_since?: string | null; first_assigned?: string | null } | null>(null);
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [stock, setStock] = useState<Stock[] | null>(null);
  const [show, setShow] = useState<'sales' | 'medal'>('sales');

  // 1つが読めなくても、ほかは出す（読めなかった所は「—」）
  useEffect(() => {
    let alive = true;
    const load = <T,>(p: Promise<T>, set: (v: T) => void) => {
      p.then((v) => { if (alive) set(v); }).catch(() => undefined);
    };
    load(api.get<{ today: Bucket; cumulative: Bucket }>('/sales-events/summary'), setSales);
    load(api.get<SalesStat[]>('/stats/sales?days=14'), setDays);
    load(api.get<{ assigned_since?: string | null; first_assigned?: string | null }>('/dashboard/overview'), setSince);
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
      online: devices.filter((d) => !isOffline(d)),
      offline: devices.filter(isOffline),
      soldOut: stock && devices.filter((d) => has(d, (s) => s.remaining_balls <= 0)),
      low: stock && devices.filter((d) => has(d, (s) => s.is_low && s.remaining_balls > 0)),
    };
  }, [devices, stock]);

  // 円かドルかが分かるまで、金額は出さない
  const today = usc.ready ? sales?.today ?? null : null;
  const money = (b: Bucket) => (usd ? fmtUsdCents(b.qr_usd_minor ?? 0) : yen(b.total_yen));
  // 割り当てられる前の日は出さない。返した台で売上があった日は、その日から出す
  const sold = since && days?.find((d) => (!since.first_assigned || d.date >= since.first_assigned)
    && (d.revenue_yen || d.qr_revenue_usd_minor || d.medal_count))?.date;
  const from = [since?.assigned_since, sold].filter((v): v is string => !!v).sort()[0];
  // 今日の棒は、上の数字と必ず同じにする
  const bars: DayValue[] | null = days && since && usc.ready ? days.map((d, i) => {
    const now = i === days.length - 1 ? today : null;
    return {
      date: d.date,
      value: show === 'medal' ? (now?.medal_count ?? d.medal_count ?? 0)
        : usd ? (now?.qr_usd_minor ?? d.qr_revenue_usd_minor ?? 0) : (now?.total_yen ?? d.revenue_yen),
    };
  }).filter((d) => !from || d.date >= from) : null;

  const canOperate = role === 'lv2_admin' || role === 'lv3_operator';
  const firstTime = !!sales && sales.cumulative.total_yen === 0 && !sales.cumulative.qr_usd_minor && sales.cumulative.medal_count === 0;
  const tasks: TaskGroup[] = [
    {
      title: tr('映像'),
      items: [
        { href: '/play', icon: Play, label: tr('映像を流す・止める') },
        { href: '/programs', icon: Upload, label: tr('映像を追加する') },
        { href: '/plan-schedules', icon: CalendarClock, label: tr('日時を決めて流す') },
        ...(canOperate ? [{ href: '/device-groups', icon: PartyPopper, label: tr('演出を変える') }] : []),
      ],
    },
    {
      title: tr('マシン'),
      items: [
        { href: '/choose-machine?tab=settings', icon: Tag, label: tr('1回の価格を変える') },
        { href: '/choose-machine?tab=stock', icon: PackagePlus, label: tr('カプセルを補充した') },
        { href: '/devices', icon: Clock, label: tr('営業時間を決める') },
      ],
    },
    {
      title: isCustomerAdmin ? tr('売上とメンバー') : tr('売上'),
      items: [
        { href: '/sales-events', icon: ChartColumn, label: tr('売上を見る') },
        ...(isCustomerAdmin ? [{ href: '/settings?add=member#members', icon: UserPlus, label: tr('メンバーを追加する') }] : []),
      ],
    },
  ];
  const names = (l: Device[] | null | undefined) => {
    const s = (l ?? []).slice(0, NAMES).map((d) => d.name).join('・');
    const rest = (l?.length ?? 0) - NAMES;
    return s && (rest > 0 ? tr('{0} ほか{1}台', s, num(rest)) : s);
  };
  const machine = (label: string, list: Device[] | null | undefined, href: string, alert = false) => (
    <Row label={label} sub={names(list)} value={list?.length} unit={tr('台')} alert={alert} href={href} />
  );

  if (!ready) return null;

  return (
    <div className="w-full max-w-[1320px]">
      {firstTime && (
        <section className="mb-9 border-b pb-7">
          <h2 className="mb-3 text-[15px] font-bold">{tr('はじめての方へ')}</h2>
          <ol className="grid gap-x-10 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.href}>
                <Link href={s.href} className="group flex min-h-[48px] items-center gap-3 border-t py-2 text-sm font-bold">
                  <span className="w-4 shrink-0 tabular-nums text-muted-foreground">{i + 1}</span>
                  <span className="min-w-0 flex-1 underline-offset-4 group-hover:underline">{s.label}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="grid gap-x-14 gap-y-9 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:max-xl:gap-x-10">
        <section aria-label={tr('今日の売上')} className="min-w-0">
          <Headline
            main={{ label: tr('今日の売上'), value: today && money(today) }}
            side={{ label: tr('今日のメダル'), value: today && num(today.medal_count), unit: tr('枚') }}
          />
          <div className="mt-4 flex flex-wrap items-center gap-x-7 gap-y-2">
            {!usd && (
              <dl className="flex flex-wrap gap-x-7 gap-y-1 text-sm">
                <Part label={tr('現金')} value={today && yen(today.cash_yen)} />
                <Part label={tr('キャッシュレス')} value={today && yen(today.qr_yen)} />
              </dl>
            )}
            <div className="max-sm:w-full sm:ml-auto">
              <Switch value={show} onChange={setShow} options={[['sales', tr('売上')], ['medal', en ? 'Medals' : 'メダル']]} />
            </div>
          </div>
          <div className="mt-3 min-h-[190px] sm:mt-6 sm:min-h-[224px]">
            {bars && bars.length > 0 && (
              <DayBars className="sm:h-[224px]" data={bars} today={bars[bars.length - 1].date}
                format={(v) => (show === 'medal' ? tr('{0}枚', num(v)) : usd ? fmtUsdCents(v) : yen(v))} />
            )}
          </div>
        </section>

        <section className="min-w-0">
          <h2 className="mb-3 text-[15px] font-bold">{tr('マシンの様子')}</h2>
          <div className="border-b">
            {machine(tr('売り切れ'), lists?.soldOut, '/devices?soldout=1', true)}
            {machine(tr('もうすぐ売り切れ'), lists?.low, '/devices?low=1')}
            {machine(tr('オフライン'), lists?.offline, '/devices?status=offline&from=home', true)}
            <Row label={tr('動いているマシン')} value={lists?.online.length} unit={tr('台')} href="/devices" />
          </div>
        </section>
      </div>

      <section className="mt-10 lg:mt-12">
        <h2 className="mb-5 text-[15px] font-bold">{tr('よく使う作業')}</h2>
        <div className="grid gap-x-14 gap-y-7 md:grid-cols-3 md:max-xl:gap-x-8">
          {tasks.map((g) => <TaskList key={g.title} group={g} />)}
        </div>
      </section>
    </div>
  );
}
