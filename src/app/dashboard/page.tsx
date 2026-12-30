'use client';

import { useState, useEffect } from 'react';
import { api } from '@/lib/api';
import { tokenStore } from '@/lib/token-store';
import { AppShell } from '@/components/layout/app-shell';
import { LoadFailed } from '@/components/domain/load-failed';
import { Flow } from '@/components/ui/flow';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ChevronRight, Loader2 } from 'lucide-react';
import { fmtYen, fmtRelative } from '@/lib/format';
import { fmtUsdCents, useUsCustomers } from '@/lib/market';
import Link from 'next/link';
import { MetricSelect, SalesTrendChart, type Metric } from '../_components/sales-trend-chart';
import { useDashboardData, useOfflineDevicesList } from '@/lib/dashboard-data';
import { usePageT } from '@/i18n/usePageT';
import { dashboardDict } from '@/i18n/ns/dashboard';

export default function DashboardPage() {
  const t = usePageT(dashboardDict);
  const isSuperAdmin = tokenStore.getUser()?.role === 'lv1_super';
  const [customerFilter, setCustomerFilter] = useState<string>('');  // ''=全顧客横断
  const [customers, setCustomers] = useState<{ id: string; name: string }[]>([]);

  const [metric, setMetric] = useState<Metric>('total');

  useEffect(() => {
    if (!isSuperAdmin) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await api.get<{ items?: { id: string; name: string }[]; data?: { id: string; name: string }[] } | { id: string; name: string }[]>('/customers');
        if (cancelled) return;
        const arr = Array.isArray(r) ? r : (r.items ?? r.data ?? []);
        setCustomers(arr);
      } catch {
        if (!cancelled) setCustomers([]);
      }
    })();
    return () => { cancelled = true; };
  }, [isSuperAdmin]);

  const { overview, salesStats, loading, error } = useDashboardData(customerFilter || undefined);
  // S409d: 米国の顧客（運営が米国の顧客で絞り込んだときも）は売上をドルで
  const usc = useUsCustomers();
  const usOnly = usc.ready && !usc.failed && (isSuperAdmin ? (!!customerFilter && usc.ids.has(customerFilter)) : usc.ids.size > 0);
  const { items: offlineDevices, count: offlineCount } = useOfflineDevicesList(6, customerFilter || undefined);

  if (loading || !overview) {
    return (
      <AppShell title={t.title} breadcrumb={[t.home]}>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </AppShell>
    );
  }

  const onlinePct = overview.device_total > 0
    ? Math.round((overview.device_online / overview.device_total) * 100)
    : 0;

  let salesDelta = 0;
  if (salesStats.length >= 2) {
    const today = salesStats[salesStats.length - 1];
    const yesterday = salesStats[salesStats.length - 2];
    if (yesterday.revenue_yen > 0) {
      salesDelta = ((today.revenue_yen - yesterday.revenue_yen) / yesterday.revenue_yen) * 100;
    }
  }

  const totalSalesIn14d = salesStats.reduce((a, s) => a + s.revenue_yen, 0);
  const totalOrdersIn14d = salesStats.reduce((a, s) => a + s.orders, 0);

  const qr = overview.qr_revenue_today_yen;
  const cash = overview.coin_revenue_today_yen;
  const chart = usOnly
    // S409d: 米国の顧客はドル（セント→ドル）で描く
    ? salesStats.map((d) => {
      const v = (d.qr_revenue_usd_minor ?? 0) / 100;
      return { ...d, revenue_yen: v, qr_revenue_yen: v, cash_revenue_yen: 0, refunded_count: 0, refunded_yen: 0 };
    })
    : salesStats.map((d) => ({ ...d, refunded_count: 0, refunded_yen: 0 }));

  const customerSelect = isSuperAdmin && (
    <Select value={customerFilter || 'all'} onValueChange={(v) => setCustomerFilter(v === 'all' ? '' : v)}>
      <SelectTrigger aria-label={customers.find((c) => c.id === customerFilter)?.name ?? t.allCustomers} className="sm:w-[260px]"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{t.allCustomers}</SelectItem>
        {customers.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );

  return (
    <AppShell title={t.title} breadcrumb={[t.home]} meta={customerSelect || undefined}>
      {error ? <LoadFailed /> : (
      <div className="max-w-[1320px]">
        <div className="grid gap-x-14 gap-y-7 max-xl:pt-3 lg:grid-cols-2 lg:max-xl:gap-x-10">
          <section className="min-w-0">
            <p className="text-sm text-muted-foreground">{t.revenueToday}</p>
            <div className="mt-2.5 flex flex-wrap items-baseline gap-x-4 gap-y-2">
              <span className="-ml-0.5 whitespace-nowrap text-[clamp(28px,10.5vw,40px)] font-bold leading-none tracking-tight tabular-nums sm:text-[52px]">
                <Flow text={usOnly ? fmtUsdCents(overview.qr_revenue_today_usd_minor) : fmtYen(overview.revenue_today_yen)} />
              </span>
              {!usOnly && salesStats.length >= 2 && (
                <span className={`whitespace-nowrap text-[13px] tabular-nums ${salesDelta < 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
                  {t.fromYesterday(`${salesDelta < 0 ? '−' : '+'}${Math.abs(salesDelta).toFixed(1)}%`)}
                </span>
              )}
            </div>
            {!usOnly && (
              <>
                <div className="mb-3 mt-6 flex h-2 gap-0.5 overflow-hidden rounded-[2px] bg-foreground/10" aria-hidden="true">
                  {qr > 0 && <span className="bg-foreground" style={{ flexGrow: qr }} />}
                  {cash > 0 && <span className="bg-foreground/30" style={{ flexGrow: cash }} />}
                </div>
                <dl className="flex justify-between gap-4 tabular-nums">
                  <div><dt className="text-sm text-muted-foreground">{t.qrRevenue}</dt><dd className="mt-0.5 text-lg font-bold sm:text-2xl"><Flow text={fmtYen(qr)} /></dd></div>
                  <div className="text-right"><dt className="text-sm text-muted-foreground">{t.cashRevenue}</dt><dd className="mt-0.5 text-lg font-bold sm:text-2xl"><Flow text={fmtYen(cash)} /></dd></div>
                </dl>
                {overview.qr_revenue_today_usd_minor > 0 && (
                  <p className="mt-3 text-sm"><span className="mr-3 text-muted-foreground">{t.usdLine}</span><b className="tabular-nums"><Flow text={fmtUsdCents(overview.qr_revenue_today_usd_minor)} /></b></p>
                )}
              </>
            )}
          </section>
          <dl className="self-start border-b">
            <Line label={t.ordersToday} note={t.ordersTodayDelta(totalOrdersIn14d)} value={overview.orders_today.toLocaleString('ja-JP')} />
            <Line
              label={t.devicesActive}
              note={overview.device_total > 0 ? t.utilizationRate(onlinePct) : t.noDevices}
              warn={overview.device_total > 0 && onlinePct < 50}
              value={overview.device_online.toLocaleString('ja-JP')}
              rest={` / ${overview.device_total.toLocaleString('ja-JP')}`}
            />
            <Line label={t.lowStockAlert} note={t.activeTasks(overview.active_tasks)} warn={overview.low_stock_inventories > 5} value={overview.low_stock_inventories.toLocaleString('ja-JP')} />
            {!usOnly && <Line label={t.medalCount} value={t.medalUnit(overview.medal_count_today)} />}
          </dl>
        </div>

        <section className="mt-9 lg:mt-12">
          <div className="mb-4 flex flex-wrap items-center gap-x-7 gap-y-2 sm:mb-6">
            <h2 className="text-[15px] font-bold">{t.salesTrend}</h2>
            <p className="text-sm tabular-nums text-muted-foreground max-sm:order-3 max-sm:w-full">
              {t.salesTrendSub(usOnly ? fmtUsdCents(salesStats.reduce((a, s) => a + (s.qr_revenue_usd_minor ?? 0), 0)) : fmtYen(totalSalesIn14d), totalOrdersIn14d)}
            </p>
            <div className="ml-auto max-sm:order-4 max-sm:ml-0 max-sm:w-full"><MetricSelect value={metric} onChange={setMetric} /></div>
            {isSuperAdmin && (
              <Link href="/orders" className="inline-flex min-h-[44px] items-center gap-1 text-sm font-bold underline-offset-4 hover:underline max-sm:ml-auto">
                {t.toOrders}<ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
          </div>
          {salesStats.length > 0
            ? <SalesTrendChart usd={usOnly} data={chart} metric={metric} />
            : <p className="py-12 text-center text-sm text-muted-foreground">{t.noData}</p>}
        </section>

        {offlineDevices.length > 0 && (
          <section className="mt-9 lg:mt-12">
            <h2 className="mb-3 text-[15px] font-bold">{t.offlineDevices}<span className="ml-2 tabular-nums text-destructive"><Flow text={offlineCount.toLocaleString('ja-JP')} /></span></h2>
            <ul className="grid grid-cols-1 gap-x-14 md:grid-cols-2 xl:grid-cols-3">
              {offlineDevices.map((d) => (
                <li key={d.id} className="flex min-h-[52px] items-center gap-3 border-t py-2 text-sm">
                  <b className="min-w-0 flex-1 truncate">{d.name}</b>
                  <span className="shrink-0 text-[13px] text-muted-foreground">{t.lastConnected} {fmtRelative(d.last_heartbeat_at ?? null)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      )}
    </AppShell>
  );
}

function Line({ label, note, value, rest, warn = false }: { label: string; note?: string; value: string; rest?: string; warn?: boolean }) {
  return (
    <div className="flex min-h-[52px] items-center gap-x-4 border-t py-2">
      <dt className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 text-sm">
        {label}
        {note && <span className="text-[13px] tabular-nums text-muted-foreground sm:text-sm">{note}</span>}
      </dt>
      <dd className={`min-w-[76px] shrink-0 whitespace-nowrap text-right text-lg font-bold tabular-nums sm:min-w-[104px] sm:text-xl ${warn ? 'text-warn' : ''}`}><Flow text={value} />{rest}</dd>
    </div>
  );
}
