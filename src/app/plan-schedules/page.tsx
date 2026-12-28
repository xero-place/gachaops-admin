'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { fmtDate } from '@/lib/format';
import { AppShell } from '@/components/layout/app-shell';
import { LoadFailed } from '@/components/domain/load-failed';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { api, ApiError } from '@/lib/api';
import { useCan } from '@/lib/use-can';
import { tokenStore } from '@/lib/token-store';  // S145
import { Loader2, Plus, Trash2, CalendarClock } from 'lucide-react';
import { usePageT } from '@/i18n/usePageT';
import { planSchedulesDict } from '@/i18n/ns/planSchedules';
import { tr } from '@/i18n/tr';

// 日時指定型スロット（S125）。start_at/end_at は ISO8601(+09:00)。
type PlanSlot = {
  start_at: string;
  end_at: string;
  program_id: string;
  program_name: string;
  revert_program_id?: string;   // 終了後に戻す番組（任意）
  revert_program_name?: string;
};

type PlanSchedule = {
  id: string;
  customer_id?: string;
  name: string;
  target_device_group_id: string | null;
  slots: PlanSlot[];
  active: boolean;
  created_at?: string;
};

type GroupLite = { id: string; name: string };
type ProgramLite = { id: string; name: string; published?: boolean; has_media?: boolean; processing?: boolean };
// ★S272: 流せない映像（作成中・中身が空・準備中）は選べないようにする
const unplayable = (p: ProgramLite): string | null =>
  p.published === false ? tr('作成中') : p.has_media === false ? tr('映像が入っていません') : p.processing ? tr('準備中') : null;
const progLabel = (p: ProgramLite) => (unplayable(p) ? tr('{0}（{1}・選べません）', p.name, unplayable(p)) : p.name);

// 15分刻みの時刻リスト（00:00〜23:45・96個）
const TIME_OPTIONS = Array.from({ length: 96 }, (_, i) => {
  const h = Math.floor(i / 4);
  const m = (i % 4) * 15;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
});

// 今日と1ヶ月先の YYYY-MM-DD（日付ピッカーの min/max）
function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const TODAY = new Date();
const ONE_MONTH = new Date(TODAY.getTime() + 31 * 24 * 60 * 60 * 1000);

// 日付 + 時刻 → ISO8601(+09:00)。plan_scheduler は +09:00 必須（naive無効）。
function toIso(date: string, time: string): string {
  return `${date}T${time}:00+09:00`;
}
// 表示用フォーマット（ISO → "M/D HH:MM"）
const fmtSlot = (iso: string) => fmtDate(iso);

export default function PlanSchedulesPage() {
  const t = usePageT(planSchedulesDict);
  const can = useCan();
  const isSuperAdmin = tokenStore.getUser()?.role === 'lv1_super';  // S145
  const [planSchedules, setPlanSchedules] = useState<PlanSchedule[]>([]);
  const [groups, setGroups] = useState<GroupLite[]>([]);
  const [programs, setPrograms] = useState<ProgramLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // 編集中のフォーム状態
  const [draftName, setDraftName] = useState('');
  const [draftGroup, setDraftGroup] = useState<string>('');
  const [draftActive, setDraftActive] = useState(true);
  const [draftSlots, setDraftSlots] = useState<PlanSlot[]>([]);
  const [isNew, setIsNew] = useState(false);

  // slot 追加フォーム
  const [addDate, setAddDate] = useState(ymd(TODAY));
  const [addFrom, setAddFrom] = useState('09:00');
  const [addTo, setAddTo] = useState('18:00');
  const [failed, setFailed] = useState(false);
  const loadedOnce = useRef(false);  // 一度読めた後の読み直しの失敗では、画面を消さない
  const [custNames, setCustNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (tokenStore.getUser()?.role !== 'lv1_super') return;
    api.get<{ items?: { id: string; name: string }[] } | { id: string; name: string }[]>('/customers?limit=200')
      .then((r) => setCustNames(Object.fromEntries((Array.isArray(r) ? r : (r.items ?? [])).map((c) => [c.id, c.name]))))
      .catch(() => undefined);
  }, []);
  const [addProgram, setAddProgram] = useState('');
  const [addRevert, setAddRevert] = useState('');

  const reload = useCallback(async () => {
    try {
      const [sres, gres, pres] = await Promise.all([
        api.get<{ items?: PlanSchedule[] } | PlanSchedule[]>('/plan-schedules?limit=100'),
        api.get<{ items?: GroupLite[] } | GroupLite[]>('/device-groups?limit=200'),
        api.get<{ items?: ProgramLite[] } | ProgramLite[]>('/programs?limit=500'),
      ]);
      const sArr = Array.isArray(sres) ? sres : (sres.items ?? []);
      const gArr = Array.isArray(gres) ? gres : (gres.items ?? []);
      const pArr = Array.isArray(pres) ? pres : (pres.items ?? []);
      setPlanSchedules(sArr);
      setGroups(gArr);
      setPrograms(pArr);
      loadedOnce.current = true;
      setFailed(false);
      if (sArr.length > 0 && !selectedId) setSelectedId(sArr[0].id);
    } catch (e) {
      console.error('[plan-schedules] fetch failed:', e);
      if (!loadedOnce.current) setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => { void reload(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const schedule = useMemo(
    () => planSchedules.find((p) => p.id === selectedId),
    [planSchedules, selectedId],
  );

  // 選択スケジュールが変わったらフォームに反映（新規モードでないとき）
  useEffect(() => {
    if (isNew) return;
    if (schedule) {
      setDraftName(schedule.name);
      setDraftGroup(schedule.target_device_group_id ?? '');
      setDraftActive(schedule.active);
      // start_at を持つ日時型 slot だけ表示（旧 weekday 形は除外）
      setDraftSlots((schedule.slots ?? []).filter((s) => !!s.start_at));
    }
  }, [schedule, isNew]);

  const startNew = () => {
    setIsNew(true);
    setSelectedId('');
    setDraftName('');
    setDraftGroup('');
    setDraftActive(true);
    setDraftSlots([]);
    setMsg(null);
  };

  const addSlot = () => {
    if (!addProgram) { setMsg(t.selectProgram); return; }
    if (addFrom >= addTo) { setMsg(t.endAfterStart); return; }
    const prog = programs.find((p) => p.id === addProgram);
    const rev = programs.find((p) => p.id === addRevert);
    const slot: PlanSlot = {
      start_at: toIso(addDate, addFrom),
      end_at: toIso(addDate, addTo),
      program_id: addProgram,
      program_name: prog?.name ?? '',
      ...(addRevert ? { revert_program_id: addRevert, revert_program_name: rev?.name ?? '' } : {}),
    };
    setDraftSlots((prev) => [...prev, slot].sort((a, b) => a.start_at.localeCompare(b.start_at)));
    setMsg(null);
  };

  const removeSlot = (idx: number) => {
    setDraftSlots((prev) => prev.filter((_, i) => i !== idx));
  };

  const save = async () => {
    if (!draftName.trim()) { setMsg(t.enterName); return; }
    setSaving(true);
    setMsg(null);
    try {
      const body = {
        name: draftName.trim(),
        target_device_group_id: draftGroup || null,
        slots: draftSlots,
        active: draftActive,
      };
      if (isNew) {
        const created = await api.post<PlanSchedule>('/plan-schedules', body);
        setIsNew(false);
        await reload();
        setSelectedId(created.id);
        setMsg(t.created);
      } else if (schedule) {
        await api.patch<PlanSchedule>(`/plan-schedules/${schedule.id}`, body);
        await reload();
        setMsg(t.saved);
      }
    } catch (e) {
      const m = e instanceof ApiError ? (e.problem.detail || e.problem.title) : (e as Error).message;
      setMsg(t.saveFailed(m));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!schedule) return;
    if (!confirm(t.confirmDelete(schedule.name))) return;
    setSaving(true);
    try {
      await api.delete(`/plan-schedules/${schedule.id}`);
      setSelectedId('');
      await reload();
      setMsg(t.deleted);
    } catch (e) {
      const m = e instanceof ApiError ? (e.problem.detail || e.problem.title) : (e as Error).message;
      setMsg(t.deleteFailed(m));
    } finally {
      setSaving(false);
    }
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

  const editing = isNew || !!schedule;

  if (failed) return <AppShell title={t.title}><LoadFailed /></AppShell>;

  return (
    <AppShell
      title={t.title}
      breadcrumb={[t.home, t.title]}
      actions={can.manage && <Button className="max-sm:h-10 max-sm:px-3" onClick={startNew}><Plus />{t.newBtn}</Button>}
    >
      <div className="flex items-center gap-2 mb-4">
        <Select value={selectedId} onValueChange={(v) => { setIsNew(false); setSelectedId(v); }}>
          <SelectTrigger className="w-full sm:w-[340px]">
            <SelectValue placeholder={t.selectSchedule} />
          </SelectTrigger>
          <SelectContent>
            {planSchedules.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name} {p.active ? t.activeSuffix : t.inactiveSuffix}
                {isSuperAdmin && custNames[p.customer_id ?? ''] ? `　${custNames[p.customer_id ?? '']}` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {editing && (
        <Card>
          <CardHeader>
            <CardTitle>{isNew ? t.newSchedule : schedule?.name}</CardTitle>
          </CardHeader>
          <CardContent>
            <fieldset disabled={!can.manage} className="space-y-6">
            {/* 基本情報 */}
            <div className="grid gap-4 [&>*]:min-w-0 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">{t.name}</Label>
                <Input value={draftName} onChange={(e) => setDraftName(e.target.value)}
                  placeholder={t.namePlaceholder} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t.targetGroup}</Label>
                <Select value={draftGroup || 'none'} onValueChange={(v) => setDraftGroup(v === 'none' ? '' : v)}>
                  <SelectTrigger><SelectValue placeholder={t.selectGroup} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t.unselected}</SelectItem>
                    {groups.map((g) => (
                      <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Switch checked={draftActive} onCheckedChange={setDraftActive} />
              <Label className="text-sm">{t.enablePlan}</Label>
            </div>

            {/* slot 一覧 */}
            <div className="space-y-2">
              <Label className="text-sm font-medium">{t.slots(draftSlots.length)}</Label>
              {draftSlots.length === 0 ? (
                <p className="text-xs text-muted-foreground">{can.manage ? t.noSlots : t.noSlotsView}</p>
              ) : (
                <div className="space-y-1">
                  {draftSlots.map((s, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[10px] border px-4 py-3 text-sm">
                      <CalendarClock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <span className="tabular-nums max-sm:basis-[80%]"><span className="whitespace-nowrap">{fmtSlot(s.start_at)}</span>{t.slotRange}<span className="whitespace-nowrap">{fmtSlot(s.end_at)}</span></span>
                      <span className="text-muted-foreground">{s.program_name || s.program_id}</span>
                      {s.revert_program_id && (
                        <span className="text-xs text-muted-foreground">{t.revertNote(s.revert_program_name || s.revert_program_id)}</span>
                      )}
                      <button className="ml-auto text-muted-foreground hover:text-destructive"
                        onClick={() => removeSlot(i)} aria-label={t.delete}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* slot 追加フォーム */}
            <div className="rounded-md border border-border p-3 space-y-3">
              <Label className="text-xs font-medium">{t.addSlot}</Label>
              <div className="grid gap-3 [&>*]:min-w-0 sm:grid-cols-3 xl:grid-cols-[150px_110px_110px_minmax(0,1fr)_minmax(0,1fr)]">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">{t.date}</Label>
                  <Input type="date" value={addDate} min={ymd(TODAY)} max={ymd(ONE_MONTH)}
                    onChange={(e) => setAddDate(e.target.value)}
                    onClick={(e) => {
                      const el = e.currentTarget as HTMLInputElement & { showPicker?: () => void };
                      if (typeof el.showPicker === 'function') {
                        try { el.showPicker(); } catch { /* showPicker 非対応時は標準動作 */ }
                      }
                    }} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">{t.start}</Label>
                  <Select value={addFrom} onValueChange={setAddFrom}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent className="max-h-[min(15rem,var(--radix-select-content-available-height))]">
                      {TIME_OPTIONS.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">{t.end}</Label>
                  <Select value={addTo} onValueChange={setAddTo}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent className="max-h-[min(15rem,var(--radix-select-content-available-height))]">
                      {TIME_OPTIONS.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">{t.program}</Label>
                  <Select value={addProgram || 'none'} onValueChange={(v) => setAddProgram(v === 'none' ? '' : v)}>
                    <SelectTrigger><SelectValue placeholder={t.program} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t.select}</SelectItem>
                      {programs.map((p) => <SelectItem key={p.id} value={p.id} disabled={!!unplayable(p)}>{progLabel(p)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">{t.revertProgram}</Label>
                  <Select value={addRevert || 'none'} onValueChange={(v) => setAddRevert(v === 'none' ? '' : v)}>
                    <SelectTrigger><SelectValue placeholder={t.noRevert} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t.noRevertOption}</SelectItem>
                      {programs.map((p) => <SelectItem key={p.id} value={p.id} disabled={!!unplayable(p)}>{progLabel(p)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <Button variant="outline" size="sm" className="gap-1.5" onClick={addSlot}>
                <Plus className="h-3.5 w-3.5" />{t.addThisSlot}
              </Button>
            </div>

            {/* 保存・削除 */}
            {can.manage && <div className="flex items-center gap-2">
              <Button size="sm" disabled={saving} onClick={save}>
                {saving ? t.saving : (isNew ? t.create : t.save)}
              </Button>
              {!isNew && schedule && (
                <Button variant="outline" size="sm" disabled={saving} onClick={remove}
                  className="text-destructive">
                  {t.delete}
                </Button>
              )}
              {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
            </div>}
            </fieldset>
          </CardContent>
        </Card>
      )}

      {!editing && (
        <p className="text-sm text-muted-foreground">{can.manage ? t.selectOrCreate : t.selectOnly}</p>
      )}
    </AppShell>
  );
}
