'use client';

// グループに入れるマシンを選ぶ一覧（新しく作る・編集で共通）
import { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePageT } from '@/i18n/usePageT';
import { deviceGroupsDict } from '@/i18n/ns/deviceGroups';

export type PickerDevice = { id: string; name?: string; status?: string; customer_id?: string };

const fieldCls =
  'h-11 w-full rounded-[10px] border border-input bg-card px-3.5 text-base outline-none focus-visible:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring/30';

const norm = (v: string) => v.normalize('NFKC').toLowerCase();

export function MachinePicker({ devices, customers, selected, lockedCustomer, firstCustomer, onToggle }: {
  devices: PickerDevice[];
  customers: { id: string; name?: string }[];
  selected: string[];
  lockedCustomer: string | null;  // 1 つのグループに入れられるのは、同じお客様のマシンだけ
  firstCustomer?: string;  // 編集では、このお客様のマシンを上に出す
  onToggle: (id: string) => void;
}) {
  const t = usePageT(deviceGroupsDict);
  const [q, setQ] = useState('');
  const [cust, setCust] = useState('');
  const custName = useMemo(() => new Map(customers.map((c) => [c.id, c.name ?? ''])), [customers]);
  const custIds = useMemo(() => [...new Set(devices.map((d) => d.customer_id ?? ''))].filter(Boolean)
    .sort((a, b) => (custName.get(a) ?? '').localeCompare(custName.get(b) ?? '', 'ja')), [devices, custName]);
  const many = custIds.length > 1;
  const word = norm(q.trim());
  const rows = devices
    .filter((d) => (!cust || d.customer_id === cust)
      && (!word || norm(`${d.name ?? ''} ${custName.get(d.customer_id ?? '') ?? ''}`).includes(word)))
    .sort((a, b) => (firstCustomer ? Number(b.customer_id === firstCustomer) - Number(a.customer_id === firstCustomer) : 0)
      || Number(b.status === 'online') - Number(a.status === 'online'));

  return (
    <div className="space-y-3">
      <div className={cn('grid gap-2', many && 'sm:grid-cols-2')}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={many ? t.pickSearch : t.pickSearchOne} aria-label={many ? t.pickSearch : t.pickSearchOne} className={cn(fieldCls, 'pl-10')} />
        </div>
        {many && (
          <select value={cust} onChange={(e) => setCust(e.target.value)} aria-label={t.pickAllCustomers} className={fieldCls}>
            <option value="">{t.pickAllCustomers}</option>
            {custIds.map((id) => <option key={id} value={id}>{custName.get(id) || t.custUnset}</option>)}
          </select>
        )}
      </div>
      <div className="max-h-[min(420px,46dvh)] divide-y overflow-y-auto rounded-[12px] border">
        {rows.map((d) => {
          const on = selected.includes(d.id);
          const online = d.status === 'online';
          const off = !on && lockedCustomer !== null && d.customer_id !== lockedCustomer;
          return (
            <button
              key={d.id}
              type="button"
              role="checkbox"
              aria-checked={on}
              disabled={off}
              onClick={() => onToggle(d.id)}
              className={cn(
                'flex min-h-[60px] w-full items-center gap-3.5 px-4 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                on ? 'bg-primary/[0.06]' : 'hover:bg-accent',
                off && 'cursor-not-allowed opacity-35 hover:bg-transparent',
              )}
            >
              <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border-2', on ? 'border-primary bg-primary text-primary-foreground' : 'border-foreground/25 bg-card')}>
                {on && <Check className="h-4 w-4" strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[15px] font-bold leading-snug text-foreground">{d.name || t.pickNoName}</span>
                {many && <span className="mt-0.5 block break-words text-[13px] leading-snug text-muted-foreground">{custName.get(d.customer_id ?? '') || t.custUnset}</span>}
              </span>
              <span className={cn('inline-flex shrink-0 items-center gap-1.5 text-[13px]', online ? 'text-ok' : 'text-muted-foreground')}>
                <span className={cn('h-2 w-2 rounded-full', online ? 'bg-ok' : 'bg-muted-foreground/40')} aria-hidden="true" />
                {online ? t.online : t.offline}
              </span>
            </button>
          );
        })}
        {rows.length === 0 && <div className="px-4 py-8 text-center text-sm text-muted-foreground">{t.pickNone}</div>}
      </div>
    </div>
  );
}
