'use client';

import { useState, useMemo, useEffect } from 'react';
import { tokenStore } from '@/lib/token-store';
import { AppShell } from '@/components/layout/app-shell';
import { LoadFailed } from '@/components/domain/load-failed';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { api } from '@/lib/api';
import { Loader2 } from 'lucide-react';

type AuditLog = {
  id: string;
  customer_id?: string;
  user_id: string | null;
  user_email?: string | null;
  user_name?: string | null;
  action: AuditAction;
  resource_type: string;
  resource_id: string | null;
  ip_address?: string | null;
  user_agent?: string | null;
  before?: unknown;
  after?: unknown;
  diff?: unknown;
  metadata?: Record<string, unknown>;
  created_at: string;
};

type User = {
  id: string;
  name: string;
  email: string;
};
import { fetchAllDevices } from '@/lib/all-devices';
import { fmtDate } from '@/lib/format';
import { Search, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { AuditAction } from '@/types/domain';
import { usePageT } from '@/i18n/usePageT';
import { auditLogsDict } from '@/i18n/ns/auditLogs';

const ACTION_VARIANT: Record<AuditAction, 'ok' | 'default' | 'destructive' | 'warn' | 'secondary' | 'muted'> = {
  create: 'ok',
  update: 'default',
  delete: 'destructive',
  login: 'muted',
  logout: 'muted',
  distribute: 'default',
  refund: 'warn',
  command: 'secondary',
};

export default function AuditLogsPage() {
  const t = usePageT(auditLogsDict);
  const ACTION_LABEL = t.actionLabels;
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [devNames, setDevNames] = useState<Record<string, string>>({});
  useEffect(() => {
    fetchAllDevices().then((ds) => setDevNames(Object.fromEntries(ds.map((d) => [d.id, d.name])))).catch(() => undefined);
  }, []);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<string>('all');
  const [userFilter, setUserFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');  // S146: 期間絞り込み
  const [dateTo, setDateTo] = useState<string>('');
  const [customerFilter, setCustomerFilter] = useState<string>('all');  // S146: 顧客絞り込み
  const [customers, setCustomers] = useState<{id:string; name:string}[]>([]);
  const isSuperAdmin = tokenStore.getUser()?.role === 'lv1_super';

  const filtered = useMemo(() => {
    const fromMs = dateFrom ? new Date(dateFrom + 'T00:00:00').getTime() : null;
    const toMs = dateTo ? new Date(dateTo + 'T23:59:59').getTime() : null;
    return auditLogs.filter((log) => {
      if (actionFilter !== 'all' && log.action !== actionFilter) return false;
      if (userFilter !== 'all' && log.user_id !== userFilter) return false;
      if (customerFilter !== 'all' && log.customer_id !== customerFilter) return false;
      if (fromMs !== null || toMs !== null) {
        const ts = new Date(log.created_at).getTime();
        if (fromMs !== null && ts < fromMs) return false;
        if (toMs !== null && ts > toMs) return false;
      }
      if (search) {
        const s = search.toLowerCase();
        if (
          !log.resource_type.toLowerCase().includes(s) &&
          !(t.resources[log.resource_type as keyof typeof t.resources] ?? '').toLowerCase().includes(s) &&
          !(devNames[log.resource_id ?? ''] ?? '').toLowerCase().includes(s) &&
          !(log.resource_id ?? '').toLowerCase().includes(s) &&
          !(log.user_email ?? '').toLowerCase().includes(s)
        )
          return false;
      }
      return true;
    });
  }, [auditLogs, search, actionFilter, userFilter, dateFrom, dateTo, customerFilter, devNames, t]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // S147: 監査ログは next_cursor を辿って全件取得（200件で頭打ちにしない）
        const fetchAllAuditLogs = async (): Promise<AuditLog[]> => {
          const all: AuditLog[] = [];
          let cursor: string | null = null;
          for (let i = 0; i < 50; i++) {
            const qs: string = cursor
              ? `/audit-logs?limit=200&cursor=${encodeURIComponent(cursor)}`
              : '/audit-logs?limit=200';
            const res = await api.get<{ items?: AuditLog[]; pagination?: { next_cursor?: string | null } } | AuditLog[]>(qs);
            const items = Array.isArray(res) ? res : (res.items ?? []);
            all.push(...items);
            const next = Array.isArray(res) ? null : (res.pagination?.next_cursor ?? null);
            if (!next) break;
            cursor = next;
          }
          return all;
        };

        const [aArr, uRes] = await Promise.all([
          fetchAllAuditLogs(),
          api.get<{items?: User[]} | User[]>('/users?limit=200'),
        ]);
        if (cancelled) return;
        const uArr = Array.isArray(uRes) ? uRes : (uRes.items ?? []);
        setAuditLogs(aArr);
        setUsers(uArr);
        // S146: lv1_super 時は顧客一覧を取得（顧客絞り込み用）
        if (tokenStore.getUser()?.role === 'lv1_super') {
          try {
            const cRes = await api.get<{items?: {id:string;name:string}[]} | {id:string;name:string}[]>('/customers?limit=200');
            if (!cancelled) setCustomers(Array.isArray(cRes) ? cRes : (cRes.items ?? []));
          } catch (e2) { console.error('[audit-logs] customers fetch failed:', e2); }
        }
      } catch (e) {
        console.error('[audit-logs] fetch failed:', e);
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (loading) {
    return (
      <AppShell title={t.title} breadcrumb={[t.home, t.title]}>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </AppShell>
    );
  }

  if (failed) return <AppShell title={t.title}><LoadFailed /></AppShell>;

  return (
    <AppShell title={t.title} breadcrumb={[t.home, t.title]}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder={t.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>
          <Select value={actionFilter} onValueChange={setActionFilter}>
            <SelectTrigger className="w-[140px]">
              <SelectValue placeholder={t.actionPlaceholder} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allActions}</SelectItem>
              {(Object.keys(ACTION_LABEL) as AuditAction[]).map((a) => (
                <SelectItem key={a} value={a}>{ACTION_LABEL[a]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={userFilter} onValueChange={setUserFilter}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder={t.userPlaceholder} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allUsers}</SelectItem>
              {users.map((u) => (
                <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {isSuperAdmin && (
            <Select value={customerFilter} onValueChange={setCustomerFilter}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder={t.customerPlaceholder} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t.allCustomers}</SelectItem>
                {customers.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <div className="flex items-center gap-1">
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)}
              className="h-10 min-w-0 rounded-[10px] border border-input bg-card px-3 text-sm max-sm:flex-1" title={t.startDate} />
            <span className="text-xs text-muted-foreground">〜</span>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)}
              className="h-10 min-w-0 rounded-[10px] border border-input bg-card px-3 text-sm max-sm:flex-1" title={t.endDate} />
            {(dateFrom || dateTo) && (
              <button type="button" onClick={() => { setDateFrom(''); setDateTo(''); }}
                className="text-xs text-muted-foreground hover:underline ml-1">{t.clear}</button>
            )}
          </div>
          <div className="ml-auto text-xs text-muted-foreground">
            {t.itemCount(filtered.length, auditLogs.length)}
          </div>
          <Button variant="outline" size="sm" className="gap-1.5">
            <Download className="h-3.5 w-3.5" />CSV
          </Button>
</div>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.colDatetime}</TableHead>
              <TableHead>{t.colUser}</TableHead>
              <TableHead>{t.colCustomer}</TableHead>
              <TableHead>{t.colAction}</TableHead>
              <TableHead>{t.colResource}</TableHead>
              <TableHead>{t.colIp}</TableHead>
              <TableHead>{t.colChanges}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.slice(0, 100).map((log) => (
              <TableRow key={log.id}>
                <TableCell className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                  {fmtDate(log.created_at)}
                </TableCell>
                <TableCell className="text-xs">{log.user_email}</TableCell>
                <TableCell className="text-xs">
                  {log.customer_id
                    ? <span className="whitespace-nowrap">{customers.find((c) => c.id === log.customer_id)?.name ?? '—'}</span>
                    : <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell className="whitespace-nowrap"><Badge variant={ACTION_VARIANT[log.action]}>{ACTION_LABEL[log.action]}</Badge></TableCell>
                <TableCell className="text-xs">
                  <div className="font-medium">{t.resources[log.resource_type as keyof typeof t.resources] ?? log.resource_type}</div>
                  {devNames[log.resource_id ?? ''] && <div className="whitespace-nowrap text-muted-foreground">{devNames[log.resource_id ?? '']}</div>}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">{log.ip_address}</TableCell>
                <TableCell className="text-xs text-muted-foreground max-w-[260px] truncate">
                  {log.action === 'update' && log.before && log.after
                    ? `${JSON.stringify(log.before)} → ${JSON.stringify(log.after)}`
                    : '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </AppShell>
  );
}
