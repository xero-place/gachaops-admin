'use client';

import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Search } from 'lucide-react';
import { AppShell } from '@/components/layout/app-shell';
import { LoadFailed } from '@/components/domain/load-failed';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ApiError, api } from '@/lib/api';
import { KINDS, actionText, changeLine, changes, csvCell, kindOf, targetText, whoText, type AuditLog, type Change } from '@/lib/audit-text';
import { fmtDate } from '@/lib/format';
import { tokenStore } from '@/lib/token-store';
import { tr } from '@/i18n/tr';
import { usePageT } from '@/i18n/usePageT';
import { auditLogsDict } from '@/i18n/ns/auditLogs';

type Row = {
  log: AuditLog; who: string; whoKey: string; kind: string; action: string; target: string; changes: Change[]; customer: string; text: string;
};
const STEP = 100;

async function fetchAll(): Promise<AuditLog[]> {
  const all = new Map<string, AuditLog>();
  let cursor: string | null = null;
  for (let i = 0; i < 50; i++) {
    const res: { items?: AuditLog[]; pagination?: { next_cursor?: string | null } } = await api.get(
      `/audit-logs?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    for (const x of res.items ?? []) all.set(x.id, x);
    cursor = res.pagination?.next_cursor ?? null;
    if (!cursor) break;
  }
  return Array.from(all.values());
}

export default function AuditLogsPage() {
  const t = usePageT(auditLogsDict);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [customers, setCustomers] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<'' | 'error' | 'denied'>('');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [who, setWho] = useState('all');
  const [customer, setCustomer] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [limit, setLimit] = useState(STEP);
  const isSuperAdmin = tokenStore.getUser()?.role === 'lv1_super';

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [items, cs] = await Promise.all([
          fetchAll(),
          isSuperAdmin
            ? api.get<{ items?: { id: string; name: string }[] } | { id: string; name: string }[]>('/customers?limit=200').catch(() => [])
            : [],
        ]);
        if (cancelled) return;
        setLogs(items);
        setCustomers(Array.isArray(cs) ? cs : (cs.items ?? []));
      } catch (e) {
        console.error('[audit-logs] fetch failed:', e);
        if (!cancelled) setFailed(e instanceof ApiError && e.status === 403 ? 'denied' : 'error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [isSuperAdmin]);

  const rows = useMemo<Row[]>(() => {
    const names = new Map(customers.map((c) => [c.id, c.name]));
    return logs.map((log) => {
      const r = {
        log,
        who: whoText(log),
        whoKey: log.user_id ?? (log.by_staff ? 'staff' : log.action === 'onboard' ? 'auto' : 'gone'),
        kind: kindOf(log),
        action: actionText(log),
        target: targetText(log),
        changes: changes(log),
        customer: names.get(log.customer_id ?? '') ?? '',
      };
      return { ...r, text: [r.who, log.user_email, r.action, r.target, r.customer, ...r.changes.map(changeLine)].join(' ').toLowerCase() };
    });
    // 表示の言葉を変えた時に作り直すため t も見る
  }, [logs, customers, t]); // eslint-disable-line react-hooks/exhaustive-deps

  const people = useMemo(() => Array.from(new Map(rows.map((r) => [r.whoKey, r.who])).entries()), [rows]);

  const shown = useMemo(() => {
    const from = dateFrom ? new Date(`${dateFrom}T00:00:00+09:00`).getTime() : -Infinity;
    const to = dateTo ? new Date(`${dateTo}T23:59:59.999+09:00`).getTime() : Infinity;
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      const at = new Date(r.log.created_at).getTime();
      return (kind === 'all' || r.kind === kind)
        && (who === 'all' || r.whoKey === who)
        && (customer === 'all' || r.log.customer_id === customer)
        && at >= from && at <= to
        && (!q || r.text.includes(q));
    });
  }, [rows, kind, who, customer, dateFrom, dateTo, search]);

  useEffect(() => { setLimit(STEP); }, [kind, who, customer, dateFrom, dateTo, search]);

  const saveCsv = () => {
    const head = [t.colDatetime, t.colUser, ...(isSuperAdmin ? [t.colCustomer] : []), t.actionPlaceholder, t.colAction, t.colResource, t.colChanges, t.colIp];
    const body = shown.map((r) => [
      fmtDate(r.log.created_at), r.who, ...(isSuperAdmin ? [r.customer] : []), tr(r.kind), r.action, r.target,
      r.changes.map(changeLine).join('\n'), r.log.ip_address ?? '',
    ]);
    const csv = [head, ...body].map((line) => line.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${t.fileName}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (loading) {
    return (
      <AppShell title={t.title} breadcrumb={[t.home, t.title]}>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </AppShell>
    );
  }

  if (failed) return <AppShell title={t.title}><LoadFailed denied={failed === 'denied'} /></AppShell>;

  const cols = isSuperAdmin
    ? 'md:grid-cols-[148px_132px_minmax(0,1fr)_minmax(0,1.2fr)] xl:grid-cols-[160px_140px_160px_minmax(0,1fr)_minmax(0,1.3fr)]'
    : 'md:grid-cols-[160px_140px_minmax(0,1fr)_minmax(0,1.3fr)]';
  const date = 'h-10 min-w-0 rounded-[10px] border border-input bg-card px-3 text-base sm:text-sm max-sm:flex-1';

  return (
    <AppShell title={t.title} breadcrumb={[t.home, t.title]}>
      <div className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <div className="relative col-span-2 sm:min-w-[240px] sm:max-w-md sm:flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder={t.searchPlaceholder} value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger className="sm:w-[170px]" aria-label={t.actionPlaceholder}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t.allActions}</SelectItem>
            {KINDS.map((k) => <SelectItem key={k} value={k}>{tr(k)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={who} onValueChange={setWho}>
          <SelectTrigger className="sm:w-[170px]" aria-label={t.colUser}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t.allUsers}</SelectItem>
            {people.map(([k, name]) => <SelectItem key={k} value={k}>{name}</SelectItem>)}
          </SelectContent>
        </Select>
        {isSuperAdmin && (
          <Select value={customer} onValueChange={setCustomer}>
            <SelectTrigger className="max-sm:col-span-2 sm:w-[190px]" aria-label={t.customerPlaceholder}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allCustomers}</SelectItem>
              {customers.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <div className="col-span-2 flex items-center gap-1.5">
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className={date} aria-label={t.startDate} />
          <span className="text-xs text-muted-foreground">〜</span>
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className={date} aria-label={t.endDate} />
          {(dateFrom || dateTo) && (
            <button type="button" onClick={() => { setDateFrom(''); setDateTo(''); }} className="ml-1 shrink-0 text-xs text-muted-foreground hover:underline">{t.clear}</button>
          )}
        </div>
        <div className="col-span-2 flex items-center justify-between gap-3 sm:ml-auto">
          <span className="text-xs tabular-nums text-muted-foreground">{t.itemCount(shown.length, rows.length)}</span>
          <Button variant="outline" onClick={saveCsv} disabled={shown.length === 0} className="gap-1.5"><Download className="h-4 w-4" />CSV</Button>
        </div>
      </div>

      <Card className="rounded-none border-x-0 border-t-0 bg-transparent">
        <div className={`hidden gap-x-5 border-b border-input py-3 text-[13px] text-muted-foreground md:grid ${cols}`}>
          <span>{t.colDatetime}</span>
          <span>{t.colUser}</span>
          {isSuperAdmin && <span className="hidden xl:block">{t.colCustomer}</span>}
          <span>{t.colAction}</span>
          <span>{t.colChanges}</span>
        </div>
        <ul className="divide-y">
          {shown.slice(0, limit).map((r) => (
            <li key={r.log.id} className={`grid gap-x-5 gap-y-1.5 py-4 text-sm md:items-center ${cols}`}>
              <div className="flex flex-wrap justify-between gap-x-4 text-xs text-muted-foreground md:contents">
                <span className="whitespace-nowrap tabular-nums">{fmtDate(r.log.created_at)}</span>
                <div className="min-w-0 md:text-sm md:text-foreground">
                  <div className="truncate" title={r.log.user_email ?? undefined}>{r.who}</div>
                  {isSuperAdmin && r.customer && <div className="hidden truncate text-xs text-muted-foreground md:block xl:hidden">{r.customer}</div>}
                  {r.log.ip_address && <div className="hidden truncate text-xs text-muted-foreground md:block">{r.log.ip_address}</div>}
                </div>
              </div>
              {isSuperAdmin && <div className="order-last min-w-0 truncate text-xs text-muted-foreground md:hidden xl:order-none xl:block xl:text-sm">{r.customer || '—'}</div>}
              <div className="min-w-0">
                <div className="font-bold">{r.action}</div>
                {r.target && <div className="mt-0.5 break-words text-muted-foreground">{r.target}</div>}
              </div>
              <div className="min-w-0 space-y-0.5 break-words">
                {r.changes.map((c) => (
                  <div key={c.label}>
                    <span className="mr-2 text-muted-foreground">{c.label}</span>
                    {c.from !== undefined && <span className="text-muted-foreground">{c.from} → </span>}
                    <span>{c.to}</span>
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ul>
        {shown.length === 0 && <p className="py-12 text-center text-sm text-muted-foreground">{t.empty}</p>}
        {shown.length > limit && (
          <div className="border-t p-4 text-center">
            <Button variant="outline" onClick={() => setLimit((n) => n + STEP)}>{t.more}</Button>
          </div>
        )}
      </Card>
    </AppShell>
  );
}
