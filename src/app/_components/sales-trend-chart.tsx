'use client';

import type { SalesStat } from '@/types/domain';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { usePageT } from '@/i18n/usePageT';
import { salesTrendDict } from '@/i18n/ns/salesTrend';
import { DayBars } from './day-bars';

export type Metric = 'total' | 'qr' | 'cash' | 'medal';
const METRICS: Metric[] = ['total', 'qr', 'cash', 'medal'];

const valueOf = (d: SalesStat, m: Metric): number =>
  (m === 'qr' ? d.qr_revenue_yen : m === 'cash' ? d.cash_revenue_yen : m === 'medal' ? d.medal_count : d.revenue_yen) ?? 0;

export function MetricSelect({ value, onChange }: { value: Metric; onChange: (v: Metric) => void }) {
  const t = usePageT(salesTrendDict);
  const label = { total: t.metricTotal, qr: t.metricQr, cash: t.metricCash, medal: t.metricMedal };
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Metric)}>
      <SelectTrigger aria-label={label[value]} className="sm:w-[200px]"><SelectValue /></SelectTrigger>
      <SelectContent>
        {METRICS.map((m) => <SelectItem key={m} value={m}>{label[m]}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export function SalesTrendChart({ data, metric, usd = false }: { data: SalesStat[]; metric: Metric; usd?: boolean }) {
  const t = usePageT(salesTrendDict);
  const fmt = (v: number) =>
    metric === 'medal' ? t.medalUnit(v.toLocaleString('ja-JP'))
      : usd ? '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : `¥${v.toLocaleString('ja-JP')}`;
  return (
    <DayBars
      className="sm:h-[260px]"
      phone={data.length}
      data={data.map((d) => ({ date: d.date, value: valueOf(d, metric) }))}
      today={data[data.length - 1].date}
      format={fmt}
    />
  );
}
