'use client';

import { useState, useEffect } from 'react';
import { api } from '@/lib/api';
import { tokenStore } from '@/lib/token-store';
import { AppShell } from '@/components/layout/app-shell';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  ArrowDownRight,
  ArrowUpRight,
  Activity,
  AlertTriangle,
  Boxes,
  Coins,
  HandCoins,
  ReceiptText,
  Wifi,
  Loader2,
} from 'lucide-react';
import { fmtYen, fmtRelative } from '@/lib/format';
import { fmtUsdCents, useUsCustomers } from '@/lib/market';
import { DeviceStatusBadge } from '@/components/domain/status-badges';
import Link from 'next/link';
import { SalesTrendChart } from '../_components/sales-trend-chart';
import { useDashboardData, useOfflineDevicesList } from '@/lib/dashboard-data';
import { usePageT } from '@/i18n/usePageT';
import { dashboardDict } from '@/i18n/ns/dashboard';

export default function DashboardPage() {
  const t = usePageT(dashboardDict);
  const isSuperAdmin = tokenStore.getUser()?.role === 'lv1_super';
  const [customerFilter, setCustomerFilter] = useState<string>('');  // ''=全顧客横断
  const [customers, setCustomers] = useState<{ id: string; name: string }[]>([]);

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
  const { items: offlineDevices } = useOfflineDevicesList(6);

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

  return (
    <AppShell title={t.title} breadcrumb={[t.home]}>
      {isSuperAdmin && (
        <div className="mb-4 flex items-center gap-2">
          <span className="text-sm text-muted-foreground">{t.filterLabel}</span>
          <select
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            className="h-8 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">{t.allCustomers}</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
      )}
      {error && (
        <div className="mb-4 p-3 rounded-md bg-destructive/10 border border-destructive/30 text-sm text-destructive">
          {t.fetchError(error)}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        <KpiCard
          label={t.revenueToday}
          value={usOnly ? fmtUsdCents(overview.qr_revenue_today_usd_minor) : fmtYen(overview.revenue_today_yen)}
          delta={!usOnly && salesStats.length >= 2 ? salesDelta : undefined}
          deltaLabel={t.revenueTodayDelta}
          usdMinor={usOnly ? 0 : overview.qr_revenue_today_usd_minor}
          usdLabel={t.usdLine}
          icon={<ReceiptText className="h-4 w-4" />}
          accent="primary"
        />
        <KpiCard
          label={t.ordersToday}
          value={String(overview.orders_today)}
          deltaLabel={t.ordersTodayDelta(totalOrdersIn14d)}
          icon={<Activity className="h-4 w-4" />}
        />
        <KpiCard
          label={t.devicesActive}
          value={`${overview.device_online} / ${overview.device_total}`}
          deltaLabel={overview.device_total > 0 ? t.utilizationRate(onlinePct) : t.noDevices}
          icon={<Wifi className="h-4 w-4" />}
          accent={onlinePct >= 90 ? 'ok' : onlinePct >= 50 ? undefined : 'warn'}
        />
        <KpiCard
          label={t.lowStockAlert}
          value={String(overview.low_stock_inventories)}
          deltaLabel={t.activeTasks(overview.active_tasks)}
          icon={<AlertTriangle className="h-4 w-4" />}
          accent={overview.low_stock_inventories > 5 ? 'warn' : undefined}
        />
        <KpiCard
          label={t.qrRevenue}
          value={usOnly ? fmtUsdCents(overview.qr_revenue_today_usd_minor) : fmtYen(overview.qr_revenue_today_yen)}
          deltaLabel={t.qrRevenueDelta}
          usdMinor={usOnly ? 0 : overview.qr_revenue_today_usd_minor}
          usdLabel={t.usdLine}
          icon={<ReceiptText className="h-4 w-4" />}
        />
        {!usOnly && (
        <KpiCard
          label={t.cashRevenue}
          value={fmtYen(overview.coin_revenue_today_yen)}
          deltaLabel={t.cashRevenueDelta}
          icon={<Coins className="h-4 w-4" />}
        />
        )}
        {!usOnly && (
        <KpiCard
          label={t.medalCount}
          value={t.medalUnit(overview.medal_count_today)}
          deltaLabel={t.medalDelta}
          icon={<HandCoins className="h-4 w-4" />}
        />
        )}
      </div>

      <Card className="mb-6">
        <CardHeader className="flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle>{t.salesTrend}</CardTitle>
            <p className="text-xs text-muted-foreground mt-1">
              {t.salesTrendSub(usOnly ? fmtUsdCents(salesStats.reduce((a, s) => a + (s.qr_revenue_usd_minor ?? 0), 0)) : fmtYen(totalSalesIn14d), totalOrdersIn14d)}
            </p>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link href="/orders">{t.toOrders}</Link>
          </Button>
        </CardHeader>
        <CardContent>
          {salesStats.length > 0 ? (
            <SalesTrendChart
              usd={usOnly}
              data={salesStats.map((s) => (usOnly ? {
                // S409d: 米国の顧客はドル（セント→ドル）で描く
                date: s.date,
                orders: s.orders,
                revenue_yen: (s.qr_revenue_usd_minor ?? 0) / 100,
                refunded_count: 0,
                refunded_yen: 0,
                qr_revenue_yen: (s.qr_revenue_usd_minor ?? 0) / 100,
                cash_revenue_yen: 0,
                medal_count: s.medal_count ?? 0,
              } : {
                date: s.date,
                orders: s.orders,
                revenue_yen: s.revenue_yen,
                refunded_count: 0,
                refunded_yen: 0,
                qr_revenue_yen: s.qr_revenue_yen ?? 0,
                cash_revenue_yen: s.cash_revenue_yen ?? 0,
                medal_count: s.medal_count ?? 0,
              }))}
            />
          ) : (
            <div className="text-center text-sm text-muted-foreground py-12">
              {t.noData}
            </div>
          )}
        </CardContent>
      </Card>

      {offlineDevices.length > 0 && (
        <Card className="border-destructive/50 bg-destructive/5">
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-destructive" />
              {t.offlineDevices} ({offlineDevices.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {offlineDevices.map((d) => (
                <div key={d.id} className="flex items-center gap-3 p-2 rounded-md bg-card">
                  <Boxes className="h-4 w-4 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm truncate">{d.name}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {t.lastConnected} {fmtRelative(d.last_heartbeat_at ?? null)}
                    </div>
                  </div>
                  <DeviceStatusBadge status={d.status as 'online' | 'offline' | 'maintenance' | 'never_connected'} />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </AppShell>
  );
}

function KpiCard({
  label,
  value,
  delta,
  deltaLabel,
  icon,
  accent,
  usdMinor,
  usdLabel,
}: {
  label: string;
  value: string;
  delta?: number;
  deltaLabel?: string;
  icon?: React.ReactNode;
  accent?: 'primary' | 'ok' | 'warn';
  usdMinor?: number;   // S409d: ドル（セント）。あるときだけ円の下に小さく
  usdLabel?: string;
}) {
  const accentClass =
    accent === 'primary'
      ? 'text-primary'
      : accent === 'ok'
        ? 'text-ok'
        : accent === 'warn'
          ? 'text-warn'
          : 'text-foreground';
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs text-muted-foreground">{label}</span>
          <span className="text-muted-foreground">{icon}</span>
        </div>
        <div className={`text-2xl font-semibold tabular-nums ${accentClass}`}>{value}</div>
        {(deltaLabel || delta !== undefined) && (
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            {delta !== undefined && (
              <span className={delta >= 0 ? 'text-ok' : 'text-destructive'}>
                {delta >= 0 ? <ArrowUpRight className="inline h-3 w-3" /> : <ArrowDownRight className="inline h-3 w-3" />}
                {delta >= 0 ? '+' : ''}{delta.toFixed(1)}%
              </span>
            )}
            <span>{deltaLabel}</span>
          </div>
        )}
        {!!usdMinor && usdMinor > 0 && (
          <div className="mt-2 pt-2 border-t border-dashed border-border/60 flex items-baseline justify-between gap-2 text-[11px]">
            <span className="text-muted-foreground">{usdLabel}</span>
            <span className="tabular-nums text-sm font-semibold">{fmtUsdCents(usdMinor)}</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
