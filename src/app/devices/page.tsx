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
import { LoadFailed } from '@/components/domain/load-failed';
import { Flow } from '@/components/ui/flow';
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
import { PayLines, usePaySummary } from '@/components/domain/pay-summary';
import { useUsCustomerIds } from '@/lib/market';
import { Checkbox } from '@/components/ui/checkbox';
import { Search, Zap, X, Loader2, Plus, ExternalLink, CalendarClock, Pencil, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { LiveControlSheet } from '@/components/domain/live-control-sheet';
import { DeviceCreateDialog } from '@/components/domain/device-create-dialog';
import { api, ApiError } from '@/lib/api';
import { fetchAllDevices, isOffline } from '@/lib/all-devices';
import { useCan } from '@/lib/use-can';
import { tokenStore } from '@/lib/token-store';  // S145: lv1_super判定
import type { Device, Store } from '@/types/domain';
import { useLiveStore, applyOverridesToDevices } from '@/stores/live-control-store';
import { fmtRelative } from '@/lib/format';
import { getUpcomingReservation, fmtReservation, type PlanScheduleLite } from '@/lib/plan-reservation';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { usePageT } from '@/i18n/usePageT';
import { devicesDict } from '@/i18n/ns/devices';
import { tr } from '@/i18n/tr';

interface ProgramThumb { id: string; scene_previews?: { thumbnail_url: string | null }[] }
interface ListResponse<T> { items?: T[]; data?: T[]; total?: number }

export default function DevicesPage() {
  const t = usePageT(devicesDict);
  const router = useRouter();
  const can = useCan();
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
          fetchAllDevices(),
          api.get<ListResponse<Store> | Store[]>('/stores?limit=200'),
          api.get<ListResponse<PlanScheduleLite> | PlanScheduleLite[]>('/plan-schedules?limit=100'),
          api.get<{ device_id: string; remaining_balls: number; total_balls: number; low_stock_threshold: number; is_low: boolean; free_mode?: boolean }[]>('/gacha/machines').catch(() => []),
          api.get<{ items?: { version_code: number; uploaded_at: string }[] } | { version_code: number; uploaded_at: string }[]>('/apk/releases?limit=100').catch(() => []),
        ]);
        if (cancelled) return;
        const sArr = Array.isArray(strR) ? strR : (strR.items ?? strR.data ?? []);
        const pArr = Array.isArray(planR) ? planR : (planR.items ?? planR.data ?? []);
        setDevices(devR);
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

  // 流している映像の絵。一覧より後から読み、読めなくても一覧はそのまま使える
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    api.get<ListResponse<ProgramThumb> | ProgramThumb[]>('/programs?limit=500')
      .then((r) => {
        if (!alive) return;
        const m: Record<string, string> = {};
        for (const p of Array.isArray(r) ? r : (r.items ?? r.data ?? [])) {
          const url = p.scene_previews?.find((x) => x.thumbnail_url)?.thumbnail_url;
          if (url) m[p.id] = url;
        }
        setThumbs(m);
      })
      .catch(() => undefined);
    return () => { alive = false; };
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
  const [customerFilter, setCustomerFilter] = useState<string>('all');
  const [filterOpen, setFilterOpen] = useState(false);  // スマホの絞り込み
  const noPick = can.ready && !can.operate;             // 見るだけの人は映像を切り替えられない
  const [picking, setPicking] = useState(false);        // スマホ・iPad で選ぶ印を出す
  // S200: remember list filters across navigation (device detail → back).
  // Restore after mount (hydration-safe); skip the first persist so the saved
  // value is never overwritten by the initial defaults.
  // S262c: ホームの「売り切れのマシン」から ?soldout=1 で来たときだけ、在庫0のマシンに絞る（表示だけの絞り込み）
  const [soldOutOnly, setSoldOutOnly] = useState(false);
  const [lowOnly, setLowOnly] = useState(false);
  // S262f: ホームの数字から来たときは、ホームの台数と同じく「顧客のマシン」だけに絞る（弊社の在庫を除く）
  const [customersOnly, setCustomersOnly] = useState(false);
  const [fromHomeOffline, setFromHomeOffline] = useState(false);
  const filtersHydrated = useRef(false);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('gachaops_devices_filter');
      if (raw) {
        const f = JSON.parse(raw) as { search?: string; statusFilter?: string; storeFilter?: string; groupFilter?: string; customerFilter?: string };
        if (typeof f.search === 'string') setSearch(f.search);
        if (typeof f.statusFilter === 'string') setStatusFilter(f.statusFilter);
        if (typeof f.storeFilter === 'string') setStoreFilter(f.storeFilter);
        if (typeof f.groupFilter === 'string') setGroupFilter(f.groupFilter);
        if (typeof f.customerFilter === 'string') setCustomerFilter(f.customerFilter);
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
      // ホームから来たときの絞り込みは、次に開いたときまで残さない
      const once = st === 'offline' && (usp.get('from') === 'home' || usp.get('scope') === 'customers');
      if (st && ['online', 'offline', 'maintenance', 'never_connected'].includes(st)) {
        setStatusFilter(once ? 'all' : st);
        setStoreFilter('all');
        setGroupFilter('all');
        setCustomerFilter('all');
        setSearch('');
      }
      if (usp.get('scope') === 'customers') setCustomersOnly(true);
      if (once) setFromHomeOffline(true);
      if (usp.get('soldout') === '1' || usp.get('low') === '1') {
        if (usp.get('soldout') === '1') setSoldOutOnly(true); else setLowOnly(true);
        setStatusFilter('all');
        setStoreFilter('all');
        setGroupFilter('all');
        setCustomerFilter('all');
        setSearch('');
      }
      const sid = new URLSearchParams(window.location.search).get('store_id');
      if (sid) {
        setStoreFilter(sid);
        setStatusFilter('all');
        setGroupFilter('all');
        setCustomerFilter('all');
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
        JSON.stringify({ search, statusFilter, storeFilter, groupFilter, customerFilter }),
      );
    } catch {
      // ignore storage failures (private mode etc.)
    }
  }, [search, statusFilter, storeFilter, groupFilter, customerFilter]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const overrides = useLiveStore((s) => s.overrides);

  const effectiveDevices = useMemo(() => applyOverridesToDevices(devices, overrides), [devices, overrides]);

  // 顧客で絞れるのは弊社だけ。選んだ顧客に合わせて、店舗とグループの候補も絞る
  const byCustomer = isSuperAdmin && customerFilter !== 'all';
  const customerOptions = useMemo(() => {
    const m = new Map<string, string>();
    devices.forEach((d) => { if (d.customer_id) m.set(d.customer_id, d.customer_name ?? d.customer_id); });
    return Array.from(m, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  }, [devices]);
  const storeOptions = useMemo(() => {
    if (!byCustomer) return stores;
    const ids = new Set(devices.filter((d) => d.customer_id === customerFilter).map((d) => d.store_id));
    return stores.filter((x) => ids.has(x.id));
  }, [stores, devices, byCustomer, customerFilter]);
  useEffect(() => {
    if (customerFilter !== 'all' && devices.length > 0 && (!isSuperAdmin || !customerOptions.some((c) => c.id === customerFilter))) {
      setCustomerFilter('all');
    }
  }, [customerFilter, customerOptions, devices.length, isSuperAdmin]);

  // S209: group options derived from loaded devices (group_ids <-> group_names by index).
  const groupOptions = useMemo(() => {
    const m = new Map<string, string>();
    devices.forEach((d) => {
      if (byCustomer && d.customer_id !== customerFilter) return;
      (d.group_ids ?? []).forEach((gid, i) => {
        if (gid && !m.has(gid)) m.set(gid, d.group_names?.[i] ?? gid);
      });
    });
    return Array.from(m, ([id, name]) => ({ id, name }));
  }, [devices, byCustomer, customerFilter]);

  // 記憶していた店舗/グループ絞り込みが「現在のアカウント」に存在しない場合(運営の成り代わりで
  // 別顧客の店舗IDが sessionStorage に残っている等)は「すべて」に戻す。
  // これをしないと、該当しない絞り込みのままで端末が1件も表示されない。
  useEffect(() => {
    if (storeFilter !== 'all' && stores.length > 0 && !storeOptions.some((s) => s.id === storeFilter)) {
      setStoreFilter('all');
    }
  }, [stores.length, storeOptions, storeFilter]);
  useEffect(() => {
    if (groupFilter !== 'all' && devices.length > 0 && !groupOptions.some((g) => g.id === groupFilter)) {
      setGroupFilter('all');
    }
  }, [groupOptions, devices.length, groupFilter]);

  const filtered = useMemo(() => {
    return effectiveDevices.filter((d) => {
      if (statusFilter === 'refill') {
        if (!needsRefill(stockMap[d.id])) return false;
      } else if (statusFilter === 'offline') {
        if (!isOffline(d)) return false;
      } else if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (byCustomer && d.customer_id !== customerFilter) return false;
      if (lowOnly && !(needsRefill(stockMap[d.id]) && stockMap[d.id].remaining_balls > 0)) return false;
      if (customersOnly && myCustomerId && d.customer_id === myCustomerId) return false;
      if (fromHomeOffline && !isOffline(d)) return false;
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
  }, [search, statusFilter, storeFilter, groupFilter, effectiveDevices, soldOutOnly, stockMap, customersOnly, myCustomerId, fromHomeOffline, byCustomer, customerFilter, lowOnly]);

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

  const counts = useMemo(() => {
    return {
      all: devices.length,
      online: devices.filter((d) => d.status === 'online').length,
      offline: devices.filter(isOffline).length,
      maintenance: devices.filter((d) => d.status === 'maintenance').length,
      refill: devices.filter((d) => needsRefill(stockMap[d.id])).length,
    };
  }, [devices, stockMap]);

  if (loading) {
    return (
      <AppShell title={t.title} breadcrumb={[t.home, t.title]}>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </AppShell>
    );
  }

  if (loadError && devices.length === 0) return <AppShell title={t.title}><LoadFailed /></AppShell>;

  // S419: 表（パソコン）とカード（iPad・スマホ）で同じ中身を出すための部品
  // 新しいアプリが出ているマシンだけに出す
  const updateNote = (d: Device) => {
    if (latestApkCode == null) return null;
    const nums = [...(d.app_version ?? '').matchAll(/\(vc(\d+)\)/g)].map((x) => Number(x[1]));
    const dvc = nums.length ? Math.max(...nums) : null;
    if (dvc == null || dvc >= latestApkCode) return null;
    return <span className="block text-xs font-bold text-warn">{t.needsUpdate}</span>;
  };
  const nameBlock = (d: Device, big = false) => (
    <>
      <span className={`font-bold leading-snug ${big ? 'block text-lg' : 'line-clamp-3 [overflow-wrap:anywhere]'}`} title={d.name}>{d.name}</span>
      {isSuperAdmin && d.customer_name && !big && (
        <span className="block truncate text-xs text-muted-foreground" title={d.customer_name}>{d.customer_name}</span>
      )}
      {!big && updateNote(d)}
    </>
  );
  const statusBlock = (d: Device) => {
    const on = d.status === 'online';
    const look = on ? '' : d.status === 'offline' ? 'font-bold text-destructive' : d.status === 'maintenance' ? 'font-bold text-warn' : 'text-muted-foreground';
    return (
      <>
        <span className={`inline-flex items-center gap-[7px] whitespace-nowrap text-sm ${look}`} title={fmtRelative(d.last_heartbeat_at)}>
          <span className={`h-2 w-2 shrink-0 rounded-full ${on ? 'bg-ok' : 'border-2 border-current'}`} aria-hidden="true" />
          {on ? t.online : d.status === 'offline' ? t.offline : d.status === 'maintenance' ? t.maintenance : t.neverConnected}
        </span>
        {!on && d.last_heartbeat_at && (
          <span className="block whitespace-nowrap pl-[15px] text-xs text-muted-foreground">{fmtRelative(d.last_heartbeat_at)}</span>
        )}
      </>
    );
  };
  const thumbBlock = (d: Device, cls: string) => {
    const src = d.current_program_id ? thumbs[d.current_program_id] : undefined;
    return (
      <span className={`relative block shrink-0 overflow-hidden bg-foreground/10 ${cls}`} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {src && <img src={src} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
      </span>
    );
  };
  const playingBlock = (d: Device, full: boolean) => (
    <>
      {d.current_program_name
        ? <span className={full ? 'block [overflow-wrap:anywhere]' : 'line-clamp-3 [overflow-wrap:anywhere] [line-break:strict] [text-wrap:balance]'} title={d.current_program_name}>{d.current_program_name}</span>
        : <span className="text-muted-foreground">—</span>}
      {d.current_program_has_media === false && (
        <div className="mt-0.5 whitespace-normal text-xs font-bold text-destructive">{tr('映像が入っていません（別の映像を流してください）')}</div>
      )}
      {(() => {
        const rsv = getUpcomingReservation(d.group_ids, planSchedules);
        return rsv ? (
          <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
            <CalendarClock className="h-2.5 w-2.5 shrink-0" />
            <span className={full ? '' : 'line-clamp-2 whitespace-normal'} title={t.reservationText(fmtReservation(rsv.start_at), rsv.program_name)}>{t.reservationText(fmtReservation(rsv.start_at), rsv.program_name)}</span>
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
        ? <span className="text-muted-foreground">{t.effectOff}</span>
        : d.effect_name
          ? <span className={full ? 'flex flex-wrap items-baseline gap-x-1' : 'block'} title={(d.effect_names?.length ? d.effect_names : [d.effect_name]).join(' ／ ')}>
              <span className={full ? '[overflow-wrap:anywhere]' : 'line-clamp-3 [overflow-wrap:anywhere] [line-break:strict] [text-wrap:balance]'}>{d.effect_name}</span>
              {(d.effect_more ?? 0) > 0 && <span className={full ? 'shrink-0 text-muted-foreground' : 'block text-xs text-muted-foreground'}>{t.effectMore(d.effect_more ?? 0)}</span>}
            </span>
          : <span className="text-muted-foreground">{t.effectUnset}</span>}
    </>
  );
  const stockBlock = (d: Device) => {
    const st = stockMap[d.id];
    if (!st) return <span className="text-muted-foreground">—</span>;
    // S235: フリーモード中は個数ではなく Free と表示
    if (st.free_mode) return <span className="text-sm">{t.freeMode}</span>;
    const low = needsRefill(st);
    // ★stock-total: 分母を「設定した総数(total_balls)」にする(旧: アラートしきい値)
    const denom = st.total_balls > 0 ? st.total_balls : Math.max(st.remaining_balls, 1);
    const pct = Math.min(100, Math.max(0, Math.round((st.remaining_balls / denom) * 100)));
    return (
      <span className="block" title={low ? t.refill : undefined}>
        <span className="block text-sm leading-snug tabular-nums">
          {st.remaining_balls <= 0
            ? <b className="text-destructive">{t.soldOut}</b>
            : (
              <>
                <b className={low ? 'text-destructive' : ''}>{st.remaining_balls.toLocaleString('ja-JP')}</b>
                <span className="text-xs text-muted-foreground"> / {st.total_balls.toLocaleString('ja-JP')}</span>
              </>
            )}
        </span>
        <span className="mt-1.5 block h-[3px] bg-foreground/10">
          <span className={`block h-full ${low ? 'bg-destructive' : 'bg-foreground/70'}`} style={{ width: `${pct}%` }} />
        </span>
      </span>
    );
  };
  const stockShort = (d: Device) => {
    const st = stockMap[d.id];
    if (!st) return null;
    if (st.free_mode) return <span className="text-xs text-muted-foreground">{t.freeMode}</span>;
    if (st.remaining_balls <= 0) return <b className="text-destructive">{t.soldOut}</b>;
    return (
      <span className="text-xs text-muted-foreground">
        {t.colStock} <b className={`text-[15px] ${needsRefill(st) ? 'text-destructive' : 'text-foreground'}`}>{st.remaining_balls.toLocaleString('ja-JP')}</b>
        {' / '}{st.total_balls.toLocaleString('ja-JP')}
      </span>
    );
  };
  const renameButton = (d: Device) => can.operate && (
    <Button
      variant="ghost"
      size="icon"
      className="h-9 w-9 text-muted-foreground max-xl:h-11 max-xl:w-11"
      title={t.renameTooltip}
      onClick={(e) => { e.stopPropagation(); setRenameDevice(d); setRenameValue(d.name); setRenameError(null); }}
    >
      <Pencil className="h-3.5 w-3.5" />
    </Button>
  );

  const onlineShown = filtered.filter((d) => d.status === 'online');
  const clearHome = () => { setSoldOutOnly(false); setLowOnly(false); setCustomersOnly(false); setFromHomeOffline(false); };
  const chooseTab = (v: string) => {
    clearHome();
    setStatusFilter(v);
    // 読み直したときに、ホームから来たときの絞り込みへ戻らないようにする
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
  };
  const fromHome = soldOutOnly || lowOnly;
  const narrowed = [customerFilter, storeFilter, groupFilter].filter((v) => v !== 'all').length;
  const tabs: { key: string; label: string; n: number; alert?: boolean; late?: string }[] = [
    { key: 'all', label: t.tabAll, n: counts.all },
    { key: 'online', label: t.online, n: counts.online, late: 'max-sm:order-1' },
    { key: 'offline', label: t.offline, n: counts.offline, alert: true },
    { key: 'refill', label: t.tabRefill, n: counts.refill, alert: true },
    { key: 'maintenance', label: t.maintenance, n: counts.maintenance, late: 'max-sm:order-2' },
  ];

  return (
    <AppShell
      title={t.title}
      breadcrumb={[t.home, t.title]}
      actions={isSuperAdmin ? <Button className="max-sm:h-10 max-sm:w-10 max-sm:px-0" onClick={() => setCreateOpen(true)}><Plus /><span className="max-sm:sr-only">{t.createDevice}</span></Button> : undefined}
    >
      {fromHome && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border bg-card px-4 py-3 text-sm">
          <span className="font-bold">
            {tr('{0}　{1}台', soldOutOnly ? tr('売り切れ') : tr('もうすぐ売り切れ'), filtered.length.toLocaleString('ja-JP'))}
          </span>
          <Button variant="outline" size="sm" onClick={() => chooseTab('all')}>{tr('すべてのマシンを表示')}</Button>
        </div>
      )}
      <div role="group" aria-label={t.statusPlaceholder} className="-mx-5 mb-4 overflow-x-auto px-5 [scrollbar-width:none] lg:mx-0 lg:px-0 [&::-webkit-scrollbar]:hidden">
        <div className="flex w-max min-w-full gap-[22px] border-b sm:gap-7">
          {tabs.map((x) => {
            const on = !fromHome && (fromHomeOffline ? 'offline' : statusFilter) === x.key;
            return (
              <button
                key={x.key}
                type="button"
                aria-pressed={on}
                onClick={() => chooseTab(x.key)}
                className={`${x.late ?? ''} -mb-px min-h-[44px] whitespace-nowrap border-b-2 text-sm ${on ? 'border-foreground font-bold' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
              >
                {x.label}
                <span className={`ml-1.5 tabular-nums ${x.alert && x.n > 0 ? 'font-bold text-destructive' : ''}`}><Flow text={x.n.toLocaleString('ja-JP')} /></span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-0 flex-1 xl:w-[260px] xl:flex-none">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t.searchPlaceholder}
            aria-label={t.searchPlaceholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 pl-9 text-sm"
          />
        </div>
        <Button
          variant="outline"
          className="px-3.5 sm:hidden"
          aria-expanded={filterOpen}
          aria-label={t.filter}
          onClick={() => setFilterOpen((v) => !v)}
        >
          <SlidersHorizontal />{narrowed > 0 && <span className="text-primary">{narrowed}</span>}
        </Button>
        {!noPick && (
          <Button variant="outline" className="px-3.5 xl:hidden" onClick={() => { if (picking) clearSelection(); setPicking(!picking); }}>
            {picking ? t.pickDone : t.pickShort}
          </Button>
        )}
        <div className={`${filterOpen ? 'grid' : 'hidden'} w-full grid-cols-1 gap-2.5 sm:grid sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none xl:w-auto xl:auto-cols-auto`}>
          {isSuperAdmin && (
            <Select value={customerFilter} onValueChange={setCustomerFilter}>
              <SelectTrigger className="xl:w-[180px]" aria-label={t.allCustomers}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t.allCustomers}</SelectItem>
                {customerOptions.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Select value={storeFilter} onValueChange={setStoreFilter}>
            <SelectTrigger className="xl:w-[170px]" aria-label={t.storePlaceholder}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allStores}</SelectItem>
              {storeOptions.map((x) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={groupFilter} onValueChange={setGroupFilter}>
            <SelectTrigger className="xl:w-[180px]" aria-label={t.groupPlaceholder}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allGroups}</SelectItem>
              {groupOptions.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {filtered.length !== devices.length && (
          <span className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">{t.itemCount(filtered.length, devices.length)}</span>
        )}
        {!noPick && (
          <Button
            variant="outline"
            className={`ml-auto max-xl:ml-0 max-sm:w-full ${picking ? '' : 'max-xl:hidden'}`}
            onClick={() => setSelected(new Set(onlineShown.map((d) => d.id)))}
            disabled={onlineShown.length === 0}
          >
            {picking ? t.pickAll : t.pick}
          </Button>
        )}
      </div>

      {/* Device table（S419: 横幅 1,280px 以上だけ。それより狭いときは下のカード） */}
      <div className="hidden border-b xl:block">
        <Table className="table-fixed [&_td:first-child]:pl-0 [&_td:last-child]:pr-0 [&_td]:h-16 [&_td]:py-2 [&_td]:pl-0 [&_td]:pr-4 [&_th:last-child]:pr-0 [&_th]:whitespace-nowrap [&_th]:pl-0 [&_th]:pr-4">
          <TableHeader>
            <TableRow className="group">
              <TableHead className={noPick ? 'hidden' : 'w-9'}>
                <Checkbox
                  className="block"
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
              <TableHead className="w-[13%]">{t.colDevice}</TableHead>
              <TableHead className="w-[10%]">{t.colGroup}</TableHead>
              <TableHead className="w-[116px]">{t.colStatusLastSeen}</TableHead>
              {paySummary && <TableHead className="w-[100px]">{t.colPrice}</TableHead>}
              <TableHead>{t.colPlaying}</TableHead>
              <TableHead className="w-[132px]">{t.colEffect}</TableHead>
              <TableHead className="w-[60px]">{t.colVolume}</TableHead>
              <TableHead className="w-[96px]">{t.colStock}</TableHead>
              {/* S422: 表が入りきらない幅でも「操作」は右端に残す */}
              <TableHead className="w-[64px]"><span className="sr-only">{t.colAction}</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((d) => (
              <TableRow
                key={d.id}
                className="group cursor-pointer"
                data-state={selected.has(d.id) ? 'selected' : undefined}
                onClick={() => { if (!window.getSelection()?.toString()) router.push(`/devices/${d.id}`); }}
              >
                <TableCell
                  className={noPick ? 'hidden' : 'cursor-default'}
                  onClick={(e) => {
                    e.stopPropagation();
                    // 印のまわりを押しても選べる
                    if (d.status === 'online' && !(e.target as HTMLElement).closest('[role="checkbox"]')) toggleOne(d.id);
                  }}
                >
                  <Checkbox
                    className="block"
                    checked={selected.has(d.id)}
                    onCheckedChange={() => toggleOne(d.id)}
                    disabled={d.status !== 'online'}
                    aria-label={t.selectAria(d.name)}
                  />
                </TableCell>
                <TableCell>
                  <Link href={`/devices/${d.id}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>{nameBlock(d)}</Link>
                </TableCell>
                <TableCell>
                  {d.group_names && d.group_names.length > 0
                    ? <span className="block truncate" title={d.group_names.join(t.groupSep)}>{d.group_names.join(t.groupSep)}</span>
                    : <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell>{statusBlock(d)}</TableCell>
                {paySummary && <TableCell><PayLines s={paySummary[d.id]} usd={usIds.has(d.customer_id)} /></TableCell>}
                <TableCell>
                  <div className="flex items-center gap-2.5">
                    {thumbBlock(d, 'h-9 w-6 rounded-[5px]')}
                    <div className="min-w-0 flex-1">{playingBlock(d, false)}</div>
                  </div>
                </TableCell>
                <TableCell>{effectBlock(d, false)}</TableCell>
                <TableCell className="tabular-nums">{d.volume}</TableCell>
                <TableCell className="tabular-nums">{stockBlock(d)}</TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    {renameButton(d)}
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={noPick ? 9 : 10} className="text-center text-sm text-muted-foreground py-12">
                  {t.noMatch}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>


      {/* S419: iPad・スマホは1台1枚のカード（表と同じ中身をすべて出す） */}
      <div className={`grid grid-cols-1 gap-x-10 border-b md:grid-cols-2 xl:hidden ${selected.size > 0 ? 'pb-32' : ''}`}>
        {filtered.map((d) => (
          <div
            key={d.id}
            role="link"
            tabIndex={0}
            onClick={() => router.push(`/devices/${d.id}`)}
            onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) router.push(`/devices/${d.id}`); }}
            className={`flex min-w-0 cursor-pointer items-start gap-3.5 border-t py-3.5 transition-colors [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected.has(d.id) ? '-mx-3 bg-accent px-3' : 'hover:bg-accent/50'} ${isOffline(d) || needsRefill(stockMap[d.id]) ? 'max-sm:-order-1' : ''}`}
          >
            {(picking || selected.size > 0) && (
              <div className="-my-2 -ml-2 -mr-3.5 self-center p-3" onClick={(e) => e.stopPropagation()}>
                <Checkbox
                  checked={selected.has(d.id)}
                  onCheckedChange={() => toggleOne(d.id)}
                  disabled={d.status !== 'online'}
                  aria-label={t.selectAria(d.name)}
                />
              </div>
            )}
            {thumbBlock(d, 'h-[66px] w-11 rounded-[5px]')}
            <div className="min-w-0 flex-1 text-sm leading-normal">
              <div className="flex items-start gap-1">
                {/* 名前が長いときは、状態を次の行へ送る */}
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
                  <div className="min-w-0">{nameBlock(d, true)}</div>
                  <div>{statusBlock(d)}</div>
                </div>
                {can.operate && <span className="-my-2.5 -mr-3">{renameButton(d)}</span>}
              </div>
              {updateNote(d)}
              <div className="flex flex-wrap gap-x-3 text-[13px] text-muted-foreground">
                {isSuperAdmin && d.customer_name && <span>{d.customer_name}</span>}
                {(d.group_names ?? []).map((g, i) => <span key={`${g}-${i}`}>{g}</span>)}
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3">
                {paySummary ? <PayLines s={paySummary[d.id]} usd={usIds.has(d.customer_id)} inline /> : <span />}
                {stockShort(d)}
              </div>
              <div className="mt-1.5">{playingBlock(d, true)}</div>
              <div className="flex flex-wrap gap-x-3 text-[13px] text-muted-foreground">
                <span className="flex min-w-0 gap-1.5"><span className="shrink-0 whitespace-nowrap">{t.colEffect}</span><span className="min-w-0">{effectBlock(d, true)}</span></span>
                <span className="tabular-nums">{t.colVolume} {d.volume}</span>
              </div>
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="col-span-full border-t py-12 text-center text-sm text-muted-foreground">{t.noMatch}</div>
        )}
      </div>

      {/* Floating selection bar */}
      {selected.size > 0 && (
        <div className="fixed bottom-[calc(72px+env(safe-area-inset-bottom))] left-3 right-3 z-40 rounded-lg border bg-card shadow-2xl px-3 py-2.5 flex flex-wrap items-center justify-center gap-2 backdrop-blur sm:bottom-6 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:flex-nowrap sm:px-4 sm:py-3 sm:gap-3">
          <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={t.pickDone} onClick={() => { clearSelection(); setPicking(false); }}>
            <X className="h-3.5 w-3.5" />
          </Button>
          <div className="whitespace-nowrap text-sm">
            <span className="font-semibold tabular-nums">{selected.size.toLocaleString('ja-JP')}</span>
            <span className="text-muted-foreground">{t.selectedSuffix}</span>
          </div>
          <div className="h-5 w-px bg-border max-sm:hidden" />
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
              <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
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

/** 残りが少ない（0個も含む）。在庫を数えない設定の台は入れない */
function needsRefill(s?: { remaining_balls: number; is_low: boolean; free_mode?: boolean }): boolean {
  return !!s && !s.free_mode && (s.is_low || s.remaining_balls <= 0);
}
