'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { usePlaybackStream } from '@/hooks/use-playback-stream';
import { PlaybackStatus } from '@/components/domain/playback-status';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { AppShell } from '@/components/layout/app-shell';
import { Card, CardContent } from '@/components/ui/card';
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
import { Button } from '@/components/ui/button';
import { PaySummaryText, usePaySummary } from '@/components/domain/pay-summary';
import { useUsCustomerIds } from '@/lib/market';
import { Checkbox } from '@/components/ui/checkbox';
import { Volume2, Search, Zap, Undo2, X, Loader2, Plus, ExternalLink, CalendarClock, Pencil } from 'lucide-react';
import {
  DeviceStatusBadge,
} from '@/components/domain/status-badges';
import { LiveControlSheet } from '@/components/domain/live-control-sheet';
import { DeviceCreateDialog } from '@/components/domain/device-create-dialog';
import { api, ApiError } from '@/lib/api';
import { tokenStore } from '@/lib/token-store';  // S145: lv1_super判定
import type { Device, Store } from '@/types/domain';
import { useLiveStore, applyOverridesToDevices } from '@/stores/live-control-store';
import { fmtRelative } from '@/lib/format';
import { getUpcomingReservation, fmtReservation, type PlanScheduleLite } from '@/lib/plan-reservation';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { DeviceStatus } from '@/types/domain';
import { usePageT } from '@/i18n/usePageT';
import { devicesDict } from '@/i18n/ns/devices';

interface ListResponse<T> { items?: T[]; data?: T[]; total?: number }

export default function DevicesPage() {
  const t = usePageT(devicesDict);
  const router = useRouter();
  const isSuperAdmin = tokenStore.getUser()?.role === 'lv1_super';  // S145: 顧客名表示の出し分け
  const myCustomerId = tokenStore.getUser()?.customer_id ?? '';  // S262f: 弊社(在庫)の会社ID
  const { states: playbackStates } = usePlaybackStream();
  const [videoDevice, setVideoDevice] = useState<Device | null>(null);
  // S146: 端末名変更
  const [renameDevice, setRenameDevice] = useState<Device | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [planSchedules, setPlanSchedules] = useState<PlanScheduleLite[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stockMap, setStockMap] = useState<Record<string, { remaining_balls: number; total_balls: number; low_stock_threshold: number; is_low: boolean; free_mode?: boolean }>>({});
  const [latestApkCode, setLatestApkCode] = useState<number | null>(null);  // 最新APKのversionCode(最大)
  // S262r: 料金・支払い（新しい読み取り専用API。取れなければ列ごと隠す）
  const paySummary = usePaySummary();
  const usIds = useUsCustomerIds();  // S409c

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [devR, strR, planR, machR, apkR] = await Promise.all([
          api.get<ListResponse<Device> | Device[]>('/devices?limit=200'),
          api.get<ListResponse<Store> | Store[]>('/stores?limit=200'),
          api.get<ListResponse<PlanScheduleLite> | PlanScheduleLite[]>('/plan-schedules?limit=100'),
          api.get<{ device_id: string; remaining_balls: number; total_balls: number; low_stock_threshold: number; is_low: boolean; free_mode?: boolean }[]>('/gacha/machines').catch(() => []),
          api.get<{ items?: { version_code: number; uploaded_at: string }[] } | { version_code: number; uploaded_at: string }[]>('/apk/releases?limit=100').catch(() => []),
        ]);
        if (cancelled) return;
        const dArr = Array.isArray(devR) ? devR : (devR.items ?? devR.data ?? []);
        const sArr = Array.isArray(strR) ? strR : (strR.items ?? strR.data ?? []);
        const pArr = Array.isArray(planR) ? planR : (planR.items ?? planR.data ?? []);
        setDevices(dArr);
        setStores(sArr);
        setPlanSchedules(pArr);
        const mArr = Array.isArray(machR) ? machR : [];
        const mMap: Record<string, { remaining_balls: number; total_balls: number; low_stock_threshold: number; is_low: boolean; free_mode?: boolean }> = {};
        for (const m of mArr) { mMap[m.device_id] = { remaining_balls: m.remaining_balls, total_balls: m.total_balls, low_stock_threshold: m.low_stock_threshold, is_low: m.is_low, free_mode: m.free_mode }; }
        setStockMap(mMap);
        const apkArr = Array.isArray(apkR) ? apkR : (apkR.items ?? []);
        // 「最新」= APKページと同じ定義（最新アップロード日時のリリース）。max(version_code)だと
        // 過去にvc358より大きい番号のテスト版があると全機が要更新になるため、uploaded_at基準にする。
        const latestRel = [...apkArr].sort((a, b) => new Date(b.uploaded_at).getTime() - new Date(a.uploaded_at).getTime())[0];
        setLatestApkCode(latestRel ? latestRel.version_code : null);
      } catch (e) {
        if (cancelled) return;
        setLoadError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function handleRename() {
    if (!renameDevice) return;
    const newName = renameValue.trim();
    if (!newName) { setRenameError(t.enterName); return; }
    setRenaming(true);
    setRenameError(null);
    try {
      await api.patch(`/devices/${renameDevice.id}`, { name: newName });
      setDevices((prev) => prev.map((d) => d.id === renameDevice.id ? { ...d, name: newName } : d));
      setRenameDevice(null);
    } catch (e) {
      const msg = e instanceof ApiError ? (e.problem.detail || e.problem.title) : String(e);
      setRenameError(t.renameFailed(msg));
    } finally {
      setRenaming(false);
    }
  }

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [storeFilter, setStoreFilter] = useState<string>('all');
  const [groupFilter, setGroupFilter] = useState<string>('all');  // S209: group filter
  // S200: remember list filters across navigation (device detail → back).
  // Restore after mount (hydration-safe); skip the first persist so the saved
  // value is never overwritten by the initial defaults.
  // S262c: ホームの「売り切れのマシン」から ?soldout=1 で来たときだけ、在庫0のマシンに絞る（表示だけの絞り込み）
  const [soldOutOnly, setSoldOutOnly] = useState(false);
  // S262f: ホームの数字から来たときは、ホームの台数と同じく「顧客のマシン」だけに絞る（弊社の在庫を除く）
  const [customersOnly, setCustomersOnly] = useState(false);
  const [fromHomeOffline, setFromHomeOffline] = useState(false);
  const filtersHydrated = useRef(false);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('gachaops_devices_filter');
      if (raw) {
        const f = JSON.parse(raw) as { search?: string; statusFilter?: string; storeFilter?: string; groupFilter?: string };
        if (typeof f.search === 'string') setSearch(f.search);
        if (typeof f.statusFilter === 'string') setStatusFilter(f.statusFilter);
        if (typeof f.storeFilter === 'string') setStoreFilter(f.storeFilter);
        if (typeof f.groupFilter === 'string') setGroupFilter(f.groupFilter);
      }
    } catch {
      // ignore corrupt / unavailable storage
    }
  }, []);
  // 「店舗」ページの「端末を表示」から ?store_id=... で来たら、その店舗のみに絞り込む。
  // sessionStorage 復元(上の effect)より後に実行されるため URL 指定が優先される。
  useEffect(() => {
    try {
      // S262c: ホームの「つながっていないマシン」「売り切れのマシン」から来たときの絞り込み
      const usp = new URLSearchParams(window.location.search);
      const st = usp.get('status');
      if (st && ['online', 'offline', 'maintenance', 'never_connected'].includes(st)) {
        setStatusFilter(st);
        setStoreFilter('all');
        setGroupFilter('all');
        setSearch('');
      }
      if (usp.get('scope') === 'customers') setCustomersOnly(true);
      if (st === 'offline' && usp.get('scope') === 'customers') { setFromHomeOffline(true); setStatusFilter('all'); }
      if (usp.get('soldout') === '1') {
        setSoldOutOnly(true);
        setStatusFilter('all');
        setStoreFilter('all');
        setGroupFilter('all');
        setSearch('');
      }
      const sid = new URLSearchParams(window.location.search).get('store_id');
      if (sid) {
        setStoreFilter(sid);
        setStatusFilter('all');
        setGroupFilter('all');
        setSearch('');
      }
    } catch {
      // ignore
    }
  }, []);
  useEffect(() => {
    if (!filtersHydrated.current) {
      filtersHydrated.current = true;
      return;
    }
    try {
      sessionStorage.setItem(
        'gachaops_devices_filter',
        JSON.stringify({ search, statusFilter, storeFilter, groupFilter }),
      );
    } catch {
      // ignore storage failures (private mode etc.)
    }
  }, [search, statusFilter, storeFilter, groupFilter]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const overrides = useLiveStore((s) => s.overrides);
  const restorePlan = useLiveStore((s) => s.restorePlan);

  const effectiveDevices = useMemo(() => applyOverridesToDevices(devices, overrides), [devices, overrides]);

  // S209: group options derived from loaded devices (group_ids <-> group_names by index).
  const groupOptions = useMemo(() => {
    const m = new Map<string, string>();
    devices.forEach((d) => {
      (d.group_ids ?? []).forEach((gid, i) => {
        if (gid && !m.has(gid)) m.set(gid, d.group_names?.[i] ?? gid);
      });
    });
    return Array.from(m, ([id, name]) => ({ id, name }));
  }, [devices]);

  // 記憶していた店舗/グループ絞り込みが「現在のアカウント」に存在しない場合(運営の成り代わりで
  // 別顧客の店舗IDが sessionStorage に残っている等)は「すべて」に戻す。
  // これをしないと、該当しない絞り込みのままで端末が1件も表示されない。
  useEffect(() => {
    if (storeFilter !== 'all' && stores.length > 0 && !stores.some((s) => s.id === storeFilter)) {
      setStoreFilter('all');
    }
  }, [stores, storeFilter]);
  useEffect(() => {
    if (groupFilter !== 'all' && devices.length > 0 && !groupOptions.some((g) => g.id === groupFilter)) {
      setGroupFilter('all');
    }
  }, [groupOptions, devices.length, groupFilter]);

  const filtered = useMemo(() => {
    return effectiveDevices.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (customersOnly && myCustomerId && d.customer_id === myCustomerId) return false;
      // S262f: ホームの「つながっていないマシン」と同じ数え方（オンライン以外＝未接続・メンテナンス中も含む）
      if (fromHomeOffline && d.status === 'online') return false;
      if (soldOutOnly) {
        const st = stockMap[d.id];
        if (!st || st.free_mode || st.remaining_balls > 0) return false;
      }
      if (storeFilter !== 'all' && d.store_id !== storeFilter) return false;
      if (groupFilter !== 'all' && !(d.group_ids ?? []).includes(groupFilter)) return false;
      if (search) {
        const s = search.toLowerCase();
        if (!d.name.toLowerCase().includes(s)) return false;  // 名前のみ(シリアルは検索対象外)
      }
      return true;
    });
  }, [search, statusFilter, storeFilter, groupFilter, effectiveDevices, soldOutOnly, stockMap, customersOnly, myCustomerId, fromHomeOffline]);

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const toggleAllVisible = () => {
    setSelected((prev) => {
      const visibleOnline = filtered.filter((d) => d.status === 'online');
      const allChecked = visibleOnline.every((d) => prev.has(d.id));
      if (allChecked) {
        const next = new Set(prev);
        for (const d of visibleOnline) next.delete(d.id);
        return next;
      }
      const next = new Set(prev);
      for (const d of visibleOnline) next.add(d.id);
      return next;
    });
  };
  const clearSelection = () => setSelected(new Set());

  // Number of selected devices that have manual override applied (eligible for restore)
  const selectedManualCount = useMemo(() =>
    Array.from(selected).filter((id) => !!overrides[id]).length, [selected, overrides]);

  const counts = useMemo(() => {
    return {
      all: devices.length,
      online: devices.filter((d) => d.status === 'online').length,
      offline: devices.filter((d) => d.status === 'offline').length,
      maintenance: devices.filter((d) => d.status === 'maintenance').length,
    };
  }, [devices]);

  // S422: 表が入りきらないときだけ、「操作」の列を右端に残す（入りきるときは今までどおり）
  const tableCardRef = useRef<HTMLDivElement>(null);
  const [tableOverflow, setTableOverflow] = useState(false);
  useEffect(() => {
    const wrap = tableCardRef.current?.querySelector('table')?.parentElement;
    if (!wrap || typeof ResizeObserver === 'undefined') return;
    const check = () => setTableOverflow(wrap.scrollWidth > wrap.clientWidth + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(wrap);
    const tbl = wrap.querySelector('table');
    if (tbl) ro.observe(tbl);
    return () => ro.disconnect();
  }, [loading, filtered.length]);
  const actionStick = tableOverflow
    ? 'sticky right-0 z-[1] bg-card transition-colors shadow-[inset_0_-1px_0_hsl(var(--border)),-6px_0_6px_-6px_rgba(0,0,0,0.18)] group-hover:bg-[color-mix(in_srgb,hsl(var(--muted))_50%,hsl(var(--card)))] group-data-[state=selected]:bg-muted'
    : '';

  if (loading) {
    return (
      <AppShell title={t.title} breadcrumb={[t.home, t.title]}>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </AppShell>
    );
  }

  // S419: 表（パソコン）とカード（iPad・スマホ）で同じ中身を出すための部品
  const nameBlock = (d: Device, big = false) => (
    <>
      <div className={big ? 'flex flex-wrap items-center gap-x-1.5 text-[17px] font-bold leading-snug' : 'text-sm flex items-center gap-1.5'}>
        <span>{d.name}</span>
        {(() => {
          if (latestApkCode == null) return null;
          const nums = [...(d.app_version ?? '').matchAll(/\(vc(\d+)\)/g)].map((x) => Number(x[1]));
          const dvc = nums.length ? Math.max(...nums) : null;
          if (dvc == null) return null;
          return dvc >= latestApkCode
            ? <span className="text-[11px] font-normal text-muted-foreground">{t.latest}</span>
            : null;
        })()}
      </div>
      {/* S314: 「アプリの更新が必要」は対象マシンのみ、常にマシン名の下の行に出す */}
      {(() => {
        if (latestApkCode == null) return null;
        const nums = [...(d.app_version ?? '').matchAll(/\(vc(\d+)\)/g)].map((x) => Number(x[1]));
        const dvc = nums.length ? Math.max(...nums) : null;
        if (dvc == null || dvc >= latestApkCode) return null;
        return <div className="text-[11px] font-bold text-warn">{t.needsUpdate}</div>;
      })()}
      {isSuperAdmin && d.customer_name && (
        <div className="text-xs text-muted-foreground">{d.customer_name}</div>
      )}
    </>
  );
  const statusBlock = (d: Device) => (
    <>
      <DeviceStatusBadge status={d.status as DeviceStatus} />
      {/* S314: 最終接続は状態の下に小さく（列を1つ減らして横幅を詰める） */}
      <div className="mt-1 text-[11px] text-muted-foreground">{fmtRelative(d.last_heartbeat_at)}</div>
    </>
  );
  const playingBlock = (d: Device, full: boolean) => (
    <>
      {d.current_program_name
        ? <span className={full ? 'block [overflow-wrap:anywhere]' : 'block max-w-[200px] truncate'} title={d.current_program_name}>{d.current_program_name}</span>
        : <span className="text-muted-foreground">—</span>}
      {d.current_program_has_media === false && (
        <div className="mt-0.5 text-[11px] font-bold text-destructive">映像が入っていません（別の映像を流してください）</div>
      )}
      {(() => {
        const rsv = getUpcomingReservation(d.group_ids, planSchedules);
        return rsv ? (
          <div className="mt-1 flex items-center gap-1 text-[10px] text-blue-400">
            <CalendarClock className="h-2.5 w-2.5 shrink-0" />
            <span>{t.reservationText(fmtReservation(rsv.start_at), rsv.program_name)}</span>
          </div>
        ) : null;
      })()}
      {playbackStates[d.id] && (
        <div className="mt-1.5">
          <PlaybackStatus playback={playbackStates[d.id]} compact />
        </div>
      )}
    </>
  );
  const effectBlock = (d: Device, full: boolean) => (
    <>
      {/* S313: 詳細「演出」タブの「いまの設定」と同じ素材名。旧来の既定パック名や「ON」は出さない */}
      {!d.effect_on
        ? <span className="text-muted-foreground">OFF</span>
        : d.effect_name
          ? <span className={full ? 'flex flex-wrap items-baseline gap-x-1' : 'flex max-w-[170px] items-baseline gap-1'} title={(d.effect_names?.length ? d.effect_names : [d.effect_name]).join(' ／ ')}>
              <span className={full ? '[overflow-wrap:anywhere]' : 'truncate'}>{d.effect_name}</span>
              {(d.effect_more ?? 0) > 0 && <span className="shrink-0 text-muted-foreground">{t.effectMore(d.effect_more ?? 0)}</span>}
            </span>
          : <span className="text-muted-foreground">{t.effectUnset}</span>}
    </>
  );
  const volumeBlock = (d: Device) => (
    <div className="flex items-center gap-1.5">
      <Volume2 className="h-3 w-3 text-muted-foreground" />
      {d.volume}
    </div>
  );
  const stockBlock = (d: Device) => (
    <>
      {(() => {
        const st = stockMap[d.id];
        if (!st) return <span className="text-muted-foreground">—</span>;
        // S235: フリーモード中は個数ではなく Free と表示
        if (st.free_mode) {
          return (
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-semibold text-primary">{t.freeMode}</span>
              <div className="h-1 w-14 rounded-full bg-muted overflow-hidden">
                <div className="h-full w-full rounded-full bg-primary" />
              </div>
            </div>
          );
        }
        // ★stock-total: 分母を「設定した総数(total_balls)」にする(旧: アラートしきい値)
        const _denom = st.total_balls > 0 ? st.total_balls : Math.max(st.remaining_balls, 1);
        const pct = Math.min(100, Math.round((st.remaining_balls / _denom) * 100));
        return (
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-1.5">
              <span className={st.is_low ? 'text-destructive font-semibold' : ''}>{st.remaining_balls.toLocaleString('ja-JP')}</span>
              <span className="text-muted-foreground">/ {st.total_balls.toLocaleString('ja-JP')}</span>
            </div>
            {/* S422: 「補充してください」は数字の下（在庫の列を細くする） */}
            {st.is_low && (
              <span className="text-[11px] font-bold text-destructive">{t.refill}</span>
            )}
            <div className="h-1 w-14 rounded-full bg-muted overflow-hidden">
              <div className={`h-full rounded-full ${st.is_low ? 'bg-destructive' : 'bg-primary'}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })()}
    </>
  );
  const renameButton = (d: Device, big: boolean) => (
    <Button
      variant="ghost"
      size="icon"
      className={big ? 'h-10 w-10 border' : 'h-7 w-7'}
      title={t.renameTooltip}
      onClick={(e) => { e.stopPropagation(); setRenameDevice(d); setRenameValue(d.name); setRenameError(null); }}
    >
      <Pencil className="h-3.5 w-3.5" />
    </Button>
  );

  return (
    <AppShell title={t.title} breadcrumb={[t.home, t.title]}>
      {loadError && (
        <div className="mb-4 p-3 rounded-md bg-destructive/10 border border-destructive/30 text-sm text-destructive">
          {t.fetchError(loadError)}
        </div>
      )}
      {(soldOutOnly || fromHomeOffline) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border bg-card px-4 py-3 text-sm">
          <span className="font-bold">
            {soldOutOnly ? '売り切れ（残り0個）' : 'オフラインの'}マシンだけを表示しています{customersOnly ? '（顧客のマシンのみ・弊社の在庫を除く）' : ''}：{filtered.length}台
          </span>
          <Button variant="outline" size="sm" onClick={() => { setSoldOutOnly(false); setCustomersOnly(false); setFromHomeOffline(false); setStatusFilter('all'); }}>すべてのマシンを表示</Button>
        </div>
      )}
      {/* Stat strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        <StatCell label={t.statAll} value={counts.all} active={statusFilter === 'all'} onClick={() => setStatusFilter('all')} />
        <StatCell label={t.statOnline} value={counts.online} accent="ok" active={statusFilter === 'online'} onClick={() => setStatusFilter('online')} />
        <StatCell label={t.statOffline} value={counts.offline} accent="destructive" active={statusFilter === 'offline'} onClick={() => setStatusFilter('offline')} />
        <StatCell label={t.statMaintenance} value={counts.maintenance} accent="warn" active={statusFilter === 'maintenance'} onClick={() => setStatusFilter('maintenance')} />
      </div>

      {/* Filter bar */}
      <Card className="mb-4">
        <CardContent className="p-3 flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[240px] sm:max-w-md">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder={t.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 h-8 text-xs max-sm:h-11"
            />
          </div>
          <Select value={storeFilter} onValueChange={setStoreFilter}>
            <SelectTrigger className="w-[calc(50%-4px)] sm:w-[200px] h-8 text-xs max-sm:h-11">
              <SelectValue placeholder={t.storePlaceholder} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allStores}</SelectItem>
              {stores.map((s) => (
                <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-[calc(50%-4px)] sm:w-[140px] h-8 text-xs max-sm:h-11">
              <SelectValue placeholder={t.statusPlaceholder} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allStatuses}</SelectItem>
              <SelectItem value="online">{t.online}</SelectItem>
              <SelectItem value="offline">{t.offline}</SelectItem>
              <SelectItem value="maintenance">{t.maintenance}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={groupFilter} onValueChange={setGroupFilter}>
            <SelectTrigger className="w-full sm:w-[180px] h-8 text-xs max-sm:h-11">
              <SelectValue placeholder={t.groupPlaceholder} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allGroups}</SelectItem>
              {groupOptions.map((g) => (
                <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="w-full text-xs text-muted-foreground sm:ml-auto sm:w-auto">
            {t.itemCount(filtered.length, devices.length)}
          </div>
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5 max-sm:h-11 max-sm:w-full"
            onClick={() => {
              const ids = filtered.filter((d) => d.status === 'online').map((d) => d.id);
              setSelected(new Set(ids));
            }}
            disabled={filtered.filter((d) => d.status === 'online').length === 0}
          >
            <Zap className="h-3.5 w-3.5" />{t.selectFiltered}
          </Button>
          {/* S262: マシンの登録は弊社スタッフのみ（顧客には割り当てて渡す） */}
          {isSuperAdmin && (
          <Button
            size="sm"
            className="gap-1.5 max-sm:h-11 max-sm:w-full"
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />{t.createDevice}
          </Button>
          )}
        </CardContent>
      </Card>

      {/* Device table（S419: 1,181px 以上だけ。それより狭いときは下のカード） */}
      <Card ref={tableCardRef} className="hidden overflow-hidden min-[1181px]:block">
        <Table className="min-w-[880px] [&_th]:whitespace-nowrap [&_td]:whitespace-nowrap [&_th]:px-2.5 [&_td]:px-2.5">
          <TableHeader>
            <TableRow className="group">
              <TableHead className="w-10">
                <Checkbox
                  checked={
                    filtered.filter((d) => d.status === 'online').length > 0 &&
                    filtered.filter((d) => d.status === 'online').every((d) => selected.has(d.id))
                      ? true
                      : Array.from(selected).some((id) => filtered.find((d) => d.id === id))
                        ? 'indeterminate'
                        : false
                  }
                  onCheckedChange={toggleAllVisible}
                  aria-label={t.selectAllOnlineAria}
                />
              </TableHead>
              <TableHead>{t.colDevice}</TableHead>
              <TableHead>{t.colGroup}</TableHead>
              <TableHead>{t.colStatusLastSeen}</TableHead>
              {paySummary && <TableHead>料金・支払い</TableHead>}
              {/* S147c: モード列は非表示。play_modeは制御モードでUSB等の映像ソース実態を表せず誤解を生むため。発送後にルート1(signage連携で実ソース取得)で「映像」列として復活。 */}
              {/* <TableHead>モード</TableHead> */}
              <TableHead>{t.colPlaying}</TableHead>
              <TableHead>{t.colEffect}</TableHead>
              <TableHead>{t.colVolume}</TableHead>
              <TableHead>{t.colStock}</TableHead>
              {/* S422: 表が入りきらない幅でも「操作」は右端に残す */}
              <TableHead className={`text-right ${actionStick}`}>{t.colAction}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((d) => (
              <TableRow key={d.id} className="group" data-state={selected.has(d.id) ? 'selected' : undefined}>
                <TableCell>
                  <Checkbox
                    checked={selected.has(d.id)}
                    onCheckedChange={() => toggleOne(d.id)}
                    disabled={d.status !== 'online'}
                    aria-label={t.selectAria(d.name)}
                  />
                </TableCell>
                <TableCell>
                  <Link href={`/devices/${d.id}`} className="hover:underline">
                    {nameBlock(d)}
                  </Link>
                </TableCell>
                <TableCell className="text-xs">
                  {d.group_names && d.group_names.length > 0
                    ? d.group_names.join(t.groupSep)
                    : <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell>
                  {statusBlock(d)}
                </TableCell>
                {paySummary && (
                  <TableCell className="text-xs"><PaySummaryText s={paySummary[d.id]} stacked usd={usIds.has(d.customer_id)} /></TableCell>
                )}
                {/* S147c: モード列セル非表示（ヘッダーと対応）。発送後ルート1で復活。
                <TableCell>
                  <div className="flex items-center gap-1.5">
                    <PlayModeBadge mode={d.play_mode} />
                    {overrides[d.id] && <Zap className="h-3 w-3 text-warn" />}
                  </div>
                </TableCell>
                */}
                <TableCell className="text-xs">
                  {playingBlock(d, false)}
                </TableCell>
                <TableCell className="text-xs">
                  {effectBlock(d, false)}
                </TableCell>
                <TableCell className="text-xs tabular-nums">
                  {volumeBlock(d)}
                </TableCell>
                <TableCell className="text-xs tabular-nums">
                  {stockBlock(d)}
                </TableCell>
                <TableCell className={`text-right ${actionStick}`}>
                  {renameButton(d, false)}
                </TableCell>
              </TableRow>
            ))}
            {filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={10} className="text-center text-sm text-muted-foreground py-12">
                  {t.noMatch}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>


      {/* S419: iPad・スマホは1台1枚のカード（表と同じ中身をすべて出す） */}
      <div className={`grid grid-cols-1 gap-3 md:grid-cols-2 min-[1181px]:hidden ${selected.size > 0 ? 'pb-32' : ''}`}>
        {filtered.map((d) => (
          <div
            key={d.id}
            role="link"
            tabIndex={0}
            onClick={() => router.push(`/devices/${d.id}`)}
            onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) router.push(`/devices/${d.id}`); }}
            className={`flex min-w-0 cursor-pointer flex-col gap-2.5 rounded-card border bg-card p-3.5 transition-colors [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected.has(d.id) ? 'border-primary' : 'hover:border-foreground/25'}`}
          >
            <div className="flex items-start gap-2.5">
              <div className="-m-2 p-2 pt-3" onClick={(e) => e.stopPropagation()}>
                <Checkbox
                  checked={selected.has(d.id)}
                  onCheckedChange={() => toggleOne(d.id)}
                  disabled={d.status !== 'online'}
                  aria-label={t.selectAria(d.name)}
                />
              </div>
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{nameBlock(d, true)}</div>
              <div className="shrink-0 text-right">{statusBlock(d)}</div>
              {renameButton(d, true)}
            </div>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-t pt-2.5 text-[13px]">
              <dt className="whitespace-nowrap text-muted-foreground">{t.colGroup}</dt>
              <dd className="min-w-0 [overflow-wrap:anywhere]">
                {d.group_names && d.group_names.length > 0
                  ? d.group_names.map((g, i) => <span key={`${g}-${i}`} className="block">{g}</span>)
                  : <span className="text-muted-foreground">—</span>}
              </dd>
              {paySummary && (
                <>
                  <dt className="whitespace-nowrap text-muted-foreground">料金・支払い</dt>
                  <dd className="min-w-0"><PaySummaryText s={paySummary[d.id]} stacked usd={usIds.has(d.customer_id)} /></dd>
                </>
              )}
              <dt className="whitespace-nowrap text-muted-foreground">{t.colPlaying}</dt>
              <dd className="min-w-0">{playingBlock(d, true)}</dd>
              <dt className="whitespace-nowrap text-muted-foreground">{t.colEffect}</dt>
              <dd className="min-w-0">{effectBlock(d, true)}</dd>
              <dt className="whitespace-nowrap text-muted-foreground">{t.colVolume}</dt>
              <dd className="tabular-nums">{volumeBlock(d)}</dd>
              <dt className="whitespace-nowrap text-muted-foreground">{t.colStock}</dt>
              <dd className="tabular-nums">{stockBlock(d)}</dd>
            </dl>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="col-span-full rounded-card border bg-card py-12 text-center text-sm text-muted-foreground">{t.noMatch}</div>
        )}
      </div>

      {/* Floating selection bar */}
      {selected.size > 0 && (
        <div className="fixed bottom-3 left-3 right-3 z-40 rounded-lg border bg-card shadow-2xl px-3 py-2.5 flex flex-wrap items-center justify-center gap-2 backdrop-blur sm:bottom-6 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:flex-nowrap sm:px-4 sm:py-3 sm:gap-3">
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={clearSelection}>
            <X className="h-3.5 w-3.5" />
          </Button>
          <div className="text-sm">
            <span className="font-semibold tabular-nums">{selected.size}</span>
            <span className="text-muted-foreground">{t.selectedSuffix}</span>
          </div>
          <div className="h-5 w-px bg-border" />
          {/* ★S269: 「計画配信に戻す」は止める操作（計画が無いと待機中になる）ため弊社スタッフだけ */}
          {selectedManualCount > 0 && isSuperAdmin && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => {
                const ids = Array.from(selected).filter((id) => !!overrides[id]);
                restorePlan({
                  device_ids: ids,
                  scope_label: t.scopeLabel(ids.length),
                  applied_by: 'admin@gachaops.example',
                });
              }}
            >
              <Undo2 className="h-3.5 w-3.5" />{t.restorePlan} ({selectedManualCount})
            </Button>
          )}
          <Button size="sm" className="gap-1.5" onClick={() => setSheetOpen(true)}>
            <Zap className="h-3.5 w-3.5" />{t.switchSelected}
          </Button>
        </div>
      )}

      <LiveControlSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        scope={
          selected.size > 0
            ? {
                device_ids: Array.from(selected),
                label: t.scopeSelected(selected.size),
              }
            : null
        }
      />

      <DeviceCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        stores={stores}
        onCreated={(device) => {
          setDevices((prev) => [device, ...prev]);
        }}
      />

      <Dialog open={!!renameDevice} onOpenChange={(o) => { if (!o) setRenameDevice(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.renameTitle}</DialogTitle>
            <DialogDescription>{renameDevice?.serial}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <input
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !renaming) handleRename(); }}
              maxLength={200}
              autoFocus
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              placeholder={t.namePlaceholder}
            />
            {renameError && (
              <div className="rounded-md border border-red-500/50 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
                {renameError}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameDevice(null)} disabled={renaming}>{t.cancel}</Button>
            <Button onClick={handleRename} disabled={renaming} className="gap-1.5">
              {renaming && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!videoDevice} onOpenChange={(o) => { if (!o) setVideoDevice(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{videoDevice?.name ?? t.deviceFallback}{t.playbackTitleSuffix}</DialogTitle>
            <DialogDescription>
              {t.playbackDesc}
            </DialogDescription>
          </DialogHeader>
          {videoDevice && (
            <div className="space-y-4">
              <div className="rounded-md border p-4">
                <PlaybackStatus playback={playbackStates[videoDevice.id]} />
              </div>
              <p className="text-xs text-muted-foreground">
                {t.playbackNote}
              </p>
              <Link
                href={`/devices/${videoDevice.id}`}
                className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {t.viewDetail}
              </Link>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}

function StatCell({
  label,
  value,
  accent,
  active,
  onClick,
}: {
  label: string;
  value: number;
  accent?: 'ok' | 'destructive' | 'warn';
  active?: boolean;
  onClick: () => void;
}) {
  const colors = accent === 'ok' ? 'text-ok' : accent === 'destructive' ? 'text-destructive' : accent === 'warn' ? 'text-warn' : 'text-foreground';
  return (
    <button
      onClick={onClick}
      className={`text-left rounded-lg border bg-card p-4 transition-colors ${active ? 'ring-2 ring-primary border-primary' : 'hover:bg-accent'}`}
    >
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`text-2xl font-semibold tabular-nums mt-1 ${colors}`}>{value}</div>
    </button>
  );
}
