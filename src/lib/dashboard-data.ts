/**
 * Dashboard data hooks. Fetches overview data from the production API.
 */
'use client';

import { useEffect, useState } from 'react';
import { api } from './api';

export interface NormalisedOverview {
  device_total: number;
  device_online: number;
  device_offline: number;
  device_maintenance: number;
  store_total: number;
  orders_today: number;
  revenue_today_yen: number;
  revenue_7d_yen: number;
  active_tasks: number;
  low_stock_inventories: number;
  qr_revenue_today_yen: number;
  coin_revenue_today_yen: number;
  medal_count_today: number;
  qr_revenue_today_usd_minor: number;  // S409d: ドル（米国の台・セント）
}

interface RawOverview {
  device_total?: number;
  device_online?: number;
  device_offline?: number;
  device_maintenance?: number;
  store_total?: number;
  orders_today?: number;
  revenue_today_yen?: number;
  revenue_7d_yen?: number;
  active_tasks?: number;
  low_stock_count?: number;
  low_stock_inventories?: number;
  qr_revenue_today_yen?: number;
  coin_revenue_today_yen?: number;
  medal_count_today?: number;
  qr_revenue_today_usd_minor?: number;
}

function normalise(raw: RawOverview): NormalisedOverview {
  return {
    device_total: raw.device_total ?? 0,
    device_online: raw.device_online ?? 0,
    device_offline: raw.device_offline ?? 0,
    device_maintenance: raw.device_maintenance ?? 0,
    store_total: raw.store_total ?? 0,
    orders_today: raw.orders_today ?? 0,
    revenue_today_yen: raw.revenue_today_yen ?? 0,
    revenue_7d_yen: raw.revenue_7d_yen ?? 0,
    active_tasks: raw.active_tasks ?? 0,
    low_stock_inventories: raw.low_stock_inventories ?? raw.low_stock_count ?? 0,
    qr_revenue_today_yen: raw.qr_revenue_today_yen ?? 0,
    coin_revenue_today_yen: raw.coin_revenue_today_yen ?? 0,
    medal_count_today: raw.medal_count_today ?? 0,
    qr_revenue_today_usd_minor: raw.qr_revenue_today_usd_minor ?? 0,
  };
}

export interface SalesPoint {
  date: string;
  revenue_yen: number;
  orders: number;
  qr_revenue_yen?: number;
  qr_revenue_usd_minor?: number;  // S409d
  cash_revenue_yen?: number;
  medal_count?: number;
}

export interface DashboardData {
  overview: NormalisedOverview | null;
  salesStats: SalesPoint[];
  loading: boolean;
  error: string | null;
}

const EMPTY_OVERVIEW: NormalisedOverview = {
  device_total: 0,
  device_online: 0,
  device_offline: 0,
  device_maintenance: 0,
  store_total: 0,
  orders_today: 0,
  revenue_today_yen: 0,
  revenue_7d_yen: 0,
  active_tasks: 0,
  low_stock_inventories: 0,
  qr_revenue_today_yen: 0,
  coin_revenue_today_yen: 0,
  medal_count_today: 0,
  qr_revenue_today_usd_minor: 0,
};

export function useDashboardData(customerId?: string): DashboardData {
  const [overview, setOverview] = useState<NormalisedOverview | null>(null);
  const [salesStats, setSalesStats] = useState<SalesPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const cq = customerId ? `&customer_id=${encodeURIComponent(customerId)}` : '';
        const [ovRaw, salesRaw] = await Promise.all([
          api.get<RawOverview>(`/dashboard/overview${customerId ? `?customer_id=${encodeURIComponent(customerId)}` : ''}`),
          api.get<SalesPoint[] | { data: SalesPoint[] }>(`/stats/sales?days=14${cq}`),
        ]);
        if (cancelled) return;
        setOverview(normalise(ovRaw));
        const arr = Array.isArray(salesRaw) ? salesRaw : (salesRaw as { data: SalesPoint[] }).data ?? [];
        setSalesStats(arr);
      } catch (e) {
        if (cancelled) return;
        const msg = e instanceof Error ? e.message : String(e);
        setError(msg);
        setOverview(EMPTY_OVERVIEW);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [customerId]);

  return { overview, salesStats, loading, error };
}

interface RawDevice {
  id: string;
  name: string;
  status: string;
  last_heartbeat_at?: string | null;
  store_id?: string;
  store_name?: string;
  current_program_id?: string | null;
  current_program_name?: string | null;
}

interface DeviceListResponse {
  items?: RawDevice[];
  data?: RawDevice[];
  total?: number;
}

export function useOfflineDevicesList(limit = 5, customerId?: string) {
  const [items, setItems] = useState<RawDevice[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setItems([]);
    setCount(0);
    (async () => {
      try {
        const r = await api.get<DeviceListResponse | RawDevice[]>(
          `/devices?status=offline&limit=200${customerId ? `&customer_id=${encodeURIComponent(customerId)}` : ''}`
        );
        if (cancelled) return;
        const arr = Array.isArray(r) ? r : (r.items ?? r.data ?? []);
        setItems(arr.slice(0, limit));
        setCount(arr.length);
      } catch {
        if (!cancelled) setItems([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [limit, customerId]);

  return { items, count, loading };
}
