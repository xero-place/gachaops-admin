'use client';

import { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/layout/app-shell';
import { LoadFailed } from '@/components/domain/load-failed';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { TaskStatusBadge } from '@/components/domain/status-badges';
import type { TaskStatus } from '@/types/domain';
import { api } from '@/lib/api';
import { Loader2 } from 'lucide-react';

type Task = {
  id: string;
  customer_id?: string;
  name: string;
  status: TaskStatus;
  payload_type: string;
  payload_ref_id: string;
  payload_ref_name: string;
  scheduled_at: string | null;
  total: number;
  succeeded: number;
  failed: number;
  in_progress: number;
  pending: number;
  created_by: string | null;
  created_at: string;
};
import { fmtDate, fmtRelative } from '@/lib/format';
import { Search, Activity, Plus } from 'lucide-react';
import { usePageT } from '@/i18n/usePageT';
import { tasksDict } from '@/i18n/ns/tasks';

export default function TasksPage() {
  const t = usePageT(tasksDict);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get<{items?: Task[]} | Task[]>('/tasks?limit=200');
        if (cancelled) return;
        const arr = Array.isArray(res) ? res : (res.items ?? []);
        setTasks(arr);
      } catch (e) {
        console.error('[tasks] fetch failed:', e);
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const filtered = useMemo(() => {
    // APK履歴: APK配信タスクのみ表示（番組/アセット配信は別扱い）
    const apkOnly = tasks.filter((t) => t.payload_type === 'apk');
    if (!search) return apkOnly;
    const s = search.toLowerCase();
    return apkOnly.filter(
      (t) =>
        t.name.toLowerCase().includes(s) ||
        (t.payload_ref_name?.toLowerCase().includes(s) ?? false),
    );
  }, [tasks, search]);

  if (loading) {
    return (
      <AppShell title={t.title} breadcrumb={[t.home, t.title]}>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </AppShell>
    );
  }

  if (failed) return <AppShell title={t.title} breadcrumb={[t.home, t.title]}><LoadFailed /></AppShell>;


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
          <div className="ml-auto" />
          <Button size="sm" className="gap-1.5">
            <Plus className="h-3.5 w-3.5" />{t.newTask}
          </Button>
</div>

      <Card className="rounded-none border-x-0 border-t-0 bg-transparent">
        <Table className="[&_td:first-child]:pl-0 [&_td:last-child]:pr-0 [&_th:first-child]:pl-0 [&_th:last-child]:pr-0">
          <TableHeader>
            <TableRow>
              <TableHead>{t.colTask}</TableHead>
              <TableHead>{t.colPayload}</TableHead>
              <TableHead>{t.colStatus}</TableHead>
              <TableHead>{t.colProgress}</TableHead>
              <TableHead>{t.colScheduled}</TableHead>
              <TableHead>{t.colCreatedBy}</TableHead>
              <TableHead className="text-right">{t.colCreated}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((t) => {
              const progress = t.total === 0 ? 0 : Math.round(((t.succeeded + t.failed) / t.total) * 100);
              return (
                <TableRow key={t.id}>
                  <TableCell>
                    <Link href={`/tasks/${t.id}`} className="hover:underline">
                      <div className="text-sm">{t.name}</div>
                    </Link>
                  </TableCell>
                  <TableCell className="text-xs">
                    <div className="flex items-center gap-1.5">
                      <Activity className="h-3 w-3 text-muted-foreground" />
                      {t.payload_ref_name}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5 uppercase">{t.payload_type}</div>
                  </TableCell>
                  <TableCell><TaskStatusBadge status={t.status} /></TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2 min-w-[200px]">
                      <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
                        <div className={`h-full ${t.failed > 0 && t.status !== 'distributing' ? 'bg-warn' : 'bg-primary'}`} style={{ width: `${progress}%` }} />
                      </div>
                      <span className="text-xs tabular-nums text-muted-foreground w-20 text-right">
                        {(t.succeeded + t.failed).toLocaleString('ja-JP')} / {t.total.toLocaleString('ja-JP')}
                      </span>
                    </div>
                    {(t.failed > 0 || t.in_progress > 0) && (
                      <div className="flex gap-2 mt-1 text-xs">
                        {t.in_progress > 0 && <span className="text-foreground">⇄ {t.in_progress}</span>}
                        {t.failed > 0 && <span className="text-destructive">✕ {t.failed}</span>}
                        {t.pending > 0 && <span className="text-muted-foreground">… {t.pending}</span>}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{fmtDate(t.scheduled_at)}</TableCell>
                  <TableCell className="text-xs">{t.created_by}</TableCell>
                  <TableCell className="text-right text-xs text-muted-foreground">{fmtRelative(t.created_at)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </AppShell>
  );
}
