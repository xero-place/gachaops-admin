'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useLivePlayback } from '@/hooks/use-live-playback';
import { useLivePlaybackStore } from '@/stores/live-playback-store';
import { PlaybackStatus } from '@/components/domain/playback-status';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/layout/app-shell';
import { LoadFailed } from '@/components/domain/load-failed';
import { Flow } from '@/components/ui/flow';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { useCan } from '@/lib/use-can';
import { tokenStore } from '@/lib/token-store';
import { useT } from '@/i18n/useT';
import { usePageT } from '@/i18n/usePageT';
import { deviceDetailDict } from '@/i18n/ns/deviceDetail';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PriceBodyGuide, StockBodyGuide } from '@/components/domain/MachineBodyGuide';
import { PriceProblemNote } from '@/components/domain/price-problem';
import { cashProblem, priceFits, priceProblem } from '@/lib/price-rule';
import { DrawOrderMappingEditor } from '@/components/domain/draw-order-mapping-editor';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { DeviceStatusBadge, TaskStatusBadge } from '@/components/domain/status-badges';
import { useUsCustomers, fmtUsdCents, usdInputToCents, centsToUsdInput } from '@/lib/market';
import { LiveControlSheet } from '@/components/domain/live-control-sheet';
import { useLiveStore, applyOverridesToDevice } from '@/stores/live-control-store';
import { fmtDate, fmtRelative, fmtYen } from '@/lib/format';
import { PowerScheduleEditor } from './PowerScheduleEditor';
import { MachineScreen } from './MachineScreen';
import { PayDoneEditor } from './PayDoneEditor';
import { CardEditor, RemainEditor } from './ScreenExtras';
import { latestShot } from './latest-shot';
import { payDoneDict } from '@/i18n/ns/payDone';
import { api, ApiError } from '@/lib/api';
import type { GachaMachine, GachaPool, GachaEffectPack } from '@/types/domain';
import {
  // S201: force-refresh & power-off buttons removed
  ArrowLeftRight,
  TabletSmartphone,
  Trash2,
  RefreshCcw,
  Volume2,
  Sun,
  // Sun, // S141: 輝度UI非表示につき未使用化
  PlayCircle,
  Loader2,
  X,
  ChevronDown,
  ChevronRight,
  ArrowUpDown,
} from 'lucide-react';

import type { TaskStatus as _TS } from '@/types/domain';
import { tr } from '@/i18n/tr';

type RecentTaskRun = {
  task_id: string;
  task_name: string;
  status: _TS;
  started_at: string;
};

type DeviceDetail = {
  id: string;
  customer_id: string;
  store_id: string;
  store_name?: string;
  name: string;
  serial: string;
  play_mode: 'plan' | 'manual' | 'idle';
  status: 'online' | 'offline' | 'maintenance';
  last_heartbeat_at: string | null;
  current_program_id: string | null;
  current_program_name?: string | null;
  current_program_has_media?: boolean | null;  // ★S272
  current_program_size_bytes?: number | null;
  customer_name?: string;
  group_names?: string[];
  current_program_thumbnail_url?: string | null;  // S231: 現在の番組の先頭素材サムネ
  current_program_video_url?: string | null;  // S232: 先頭素材の再生URL
  storage_used_percent?: number | null;
  app_version?: string | null;
  android_version?: string | null;
  ip_address?: string | null;
  volume: number;
  brightness: number;
  display_mode?: string;  // S197
  group_ids: string[];
  qr_enabled?: boolean;
  qr_locale?: string;
  pulse_unit_yen?: number;
  effect_enabled?: boolean | null;
  manual_override_expires_at?: string | null;
  recent_task_runs?: RecentTaskRun[];
  recent_screenshots?: Array<{ url: string; taken_at?: string; captured_at?: string; thumbnail_url?: string }>;
  power_schedule?: Array<{ weekday: number; on_at: string; off_at: string }>;
  power_schedules?: Array<{ id?: string; weekday: number; on_at?: string; off_at?: string; on_time?: string; off_time?: string; power_on_time?: string; power_off_time?: string; enabled?: boolean }>;
  manual_override_program_id?: string | null;
  manual_override_program_name?: string | null;
  cpu_usage_percent?: number | null;
  memory_usage_percent?: number | null;
  uptime_seconds?: number | null;
  signal_strength?: number | null;
  network_type?: string | null;
  device_model?: string | null;
  resolution?: string | null;
  orientation?: string | null;
  brand?: string | null;
  created_at?: string;
  updated_at?: string;
};

// S420: 輝度のつまみは出さない（値と送る処理は残す）
const SHOW_BRIGHTNESS = false;

export default function DeviceDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { t, locale, formatPrice } = useT();
  const tp = usePageT(deviceDetailDict);
  const tpd = usePageT(payDoneDict);  // S425
  // S144: 端末削除(危険ゾーン)
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [baseDetail, setBaseDetail] = useState<DeviceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchFailed, setFetchFailed] = useState<'missing' | 'error' | null>(null);
  const overrides = useLiveStore((s) => s.overrides);
  const [tab, setTab] = useState('overview');
  // S262r: 見出しの横に出す料金・支払いの短い表示（表示のみ・取れなければ出さない）
  const usc = useUsCustomers();  // S409c: 米国の顧客の台は料金をドルで出す（中身はセント）
  const usIds = usc.ids;
  const priceLocked = !usc.ready || usc.failed;  // 円かドルか決まるまで料金は入れさせない
  useEffect(() => { void latestShot(params.id); }, [params.id]);  // 見本に敷く画面の画像を先に読んでおく
  // S262: ?tab=settings / ?tab=stock で開いたときは、そのタブを最初に表示する（ホームの「1回の価格を変える」など）
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('tab');
    // S411: マシンの画面は顧客も見られる
    const allowed = ['overview', 'settings', 'effects', 'links', 'screenshots', 'schedules', 'history', 'stock', 'sales'];
    if (q && allowed.includes(q)) setTab(q);
  }, []);

  // S231: この端末の売上・回転数（本日/累計）。売上タブで表示。既存API(summary/by-device)を device_id で絞込。
  type SalesBucket = { cash_yen: number; qr_yen: number; total_yen: number; medal_count: number; qr_usd_minor?: number };
  type SalesRow = { yen100_count: number; yen100_sum: number; yen500_count: number; yen500_sum: number; cash_total: number; qr_total: number; total_sales: number; credit_balance: number; qr_usd_minor?: number };
  const [salesSummary, setSalesSummary] = useState<{ today: SalesBucket; cumulative: SalesBucket } | null>(null);
  const [salesRow, setSalesRow] = useState<SalesRow | null>(null);
  const [salesLoading, setSalesLoading] = useState(false);
  const loadSales = useCallback(async () => {
    setSalesLoading(true);
    try {
      const [sum, rows] = await Promise.all([
        api.get<{ today: SalesBucket; cumulative: SalesBucket }>(`/sales-events/summary?device_id=${params.id}`),
        api.get<SalesRow[]>(`/sales-events/by-device?device_id=${params.id}`).catch(() => [] as SalesRow[]),
      ]);
      setSalesSummary(sum);
      setSalesRow(Array.isArray(rows) && rows.length > 0 ? rows[0] : null);
    } catch (e) {
      console.error('[device] sales fetch failed:', e);
    } finally {
      setSalesLoading(false);
    }
  }, [params.id]);
  useEffect(() => { void loadSales(); }, [loadSales]);
  // Tier 1-I: Force-refresh state
  // リモート設定: 音量・輝度の送信中フラグ
  const [savingVolume, setSavingVolume] = useState(false);
  // S143: プロビジョニングコード発行
  const [provCode, setProvCode] = useState<string | null>(null);
  const [provIssuing, setProvIssuing] = useState(false);
  const [provCopied, setProvCopied] = useState(false);
  const [savingBrightness, setSavingBrightness] = useState(false); // S303: 輝度UI復活（root制御）

  const issueProvCode = async () => {
    if (provIssuing) return;
    setProvIssuing(true);
    setProvCopied(false);
    try {
      const res = await api.post<{ device_id: string; provisioning_code: string }>(
        `/devices/${params.id}/provisioning-code`, {}
      );
      setProvCode(res.provisioning_code);
    } catch (e) {
      window.alert(tp.provIssueFailed(e instanceof Error ? e.message : String(e)));
    } finally {
      setProvIssuing(false);
    }
  };
  const copyProvCode = () => {
    if (!provCode) return;
    navigator.clipboard?.writeText(provCode).then(() => {
      setProvCopied(true);
      setTimeout(() => setProvCopied(false), 2000);
    });
  };

  // S144: 端末削除。orders は RESTRICT のため売上のある端末は失敗する(その旨を表示)。
  // 削除すると什器・コイン設定・抽選/コイン履歴も CASCADE で消える。
  const handleDeleteDevice = async () => {
    if (deleting) return;
    if (!deleteConfirmText.trim() || deleteConfirmText.trim() !== detail.name.trim()) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.delete(`/devices/${params.id}`);
      router.push('/devices');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // orders RESTRICT 等で失敗した場合
      setDeleteError(tp.deleteFailed(msg));
      setDeleting(false);
    }
  };

  const sendDeviceCommand = async (type: 'set_volume' | 'set_brightness', value: number) => {
    const payload = type === 'set_volume' ? { volume: value } : { brightness: value };
    const setSaving = type === 'set_brightness' ? setSavingBrightness : setSavingVolume; // S303
    setSaving(true);
    try {
      await api.post(`/devices/${params.id}/commands`, { type, payload });
      setBaseDetail((prev) =>
        prev ? { ...prev, ...(type === 'set_volume' ? { volume: value } : { brightness: value }) } : prev
      );
    } catch (e) {
      alert(e instanceof ApiError ? (e.problem.detail || e.problem.title) : tp.sendFailed);
    } finally {
      setSaving(false);
    }
  };

  // S147c: 表示モード（通常/白黒/高コントラスト）。屋外視認性対策。アプリ内カラーマトリクス。
  const [savingDisplayMode, setSavingDisplayMode] = useState(false);
  const [displayMode, setDisplayMode] = useState<string>('normal');
  const sendDisplayMode = async (mode: 'normal' | 'grayscale' | 'hc1' | 'hc2' | 'hc3' | 'hc4') => {
    setSavingDisplayMode(true);
    try {
      await api.post(`/devices/${params.id}/commands`, { type: 'set_display_mode', payload: { mode } });
      setDisplayMode(mode);
    } catch (e) {
      alert(e instanceof ApiError ? (e.problem.detail || e.problem.title) : tp.sendFailed);
    } finally {
      setSavingDisplayMode(false);
    }
  };
  useLivePlayback();
  const playbackStates = useLivePlaybackStore((s) => s.states);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const d = await api.get<DeviceDetail>(`/devices/${params.id}`);
        if (cancelled) return;
        setBaseDetail(d);
        setDisplayMode(d.display_mode ?? 'normal');  // S197: 保存済み表示モードでボタン復元
      } catch (e) {
        console.error('[devices/[id]] fetch failed:', e);
        if (!cancelled) setFetchFailed(e instanceof ApiError && e.status === 404 ? 'missing' : 'error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [params.id]);

  // Tier 1-I: Force-refresh handler (remote power-cycle equivalent)
  const can = useCan();
  const isSuperAdmin = tokenStore.getUser()?.role === 'lv1_super';

  /* === S161 reassign UI (state) === */
  const [reCustList, setReCustList] = useState<{ id: string; name: string }[]>([]);
  const [reStoreList, setReStoreList] = useState<{ id: string; customer_id: string; name: string }[]>([]);
  const [reCustomerId, setReCustomerId] = useState('');
  const [reStoreId, setReStoreId] = useState('');
  const [rePreview, setRePreview] = useState<{
    current_customer_name?: string | null;
    coin_insertion_event_count: number;
    gacha_draw_count: number;
    coin_setting_count: number;
    group_membership_count: number;
    has_dedicated_pool: boolean;
  } | null>(null);
  const [reBusy, setReBusy] = useState(false);
  const [reErr, setReErr] = useState<string | null>(null);
  const [reDone, setReDone] = useState(false);

  useEffect(() => {
    if (!isSuperAdmin) return;
    void (async () => {
      try {
        const cs = await api.get<{ items?: { id: string; name: string }[] } | { id: string; name: string }[]>('/customers?limit=200');
        const cList = Array.isArray(cs) ? cs : (cs.items ?? []);
        setReCustList(cList);
        const ss = await api.get<{ items?: { id: string; customer_id: string; name: string }[] } | { id: string; customer_id: string; name: string }[]>('/stores?limit=200');
        const sList = Array.isArray(ss) ? ss : (ss.items ?? []);
        setReStoreList(sList);
      } catch {
        /* 一覧取得失敗時は付け替えUIを黙って無効化（致命ではない） */
      }
    })();
  }, [isSuperAdmin]);

  const reLoadPreview = useCallback(async () => {
    setReErr(null); setRePreview(null);
    try {
      const pv = await api.get<{
        current_customer_name?: string | null;
        coin_insertion_event_count: number;
        gacha_draw_count: number;
        coin_setting_count: number;
        group_membership_count: number;
        has_dedicated_pool: boolean;
      }>(`/devices/${params.id}/reassign-preview`);
      setRePreview(pv);
    } catch (e) {
      setReErr(e instanceof ApiError ? e.message : tp.fetchFailed);
    }
  }, [params.id]);

  const reExecute = useCallback(async () => {
    if (!reStoreId) return;
    setReBusy(true); setReErr(null);
    try {
      await api.post(`/devices/${params.id}/reassign`, { target_store_id: reStoreId });
      setReDone(true);
      setTimeout(() => window.location.reload(), 800);
    } catch (e) {
      setReErr(e instanceof ApiError ? (e.problem.detail?.includes('支払い') ? e.problem.detail : e.message) : tp.reassignFailed);
    } finally {
      setReBusy(false);
    }
  }, [params.id, reStoreId]);
  /* === /S161 reassign UI (state) === */

  const [savingQr, setSavingQr] = useState(false);
  const [savingLocale, setSavingLocale] = useState(false);
  const [savingPulseUnit, setSavingPulseUnit] = useState(false);
  const [pulseUnitInput, setPulseUnitInput] = useState<string>('');
  const [pulseUsd, setPulseUsd] = useState<string | null>(null);  // S409c: ドルで入れている途中の文字

  const [qrRefused, setQrRefused] = useState(false);  // 今の料金のままでは受け付けを始められない

  // 1パルス単価の欄を離れた時の保存。ほかのボタンは、これが終わるのを待ってから送る（後から着いて上書きしないように）
  const pulseJob = useRef<Promise<number | null>>(Promise.resolve(null));
  const pulseFailedAt = useRef(0);
  // 1パルスの保存に失敗した直後（同じ操作で押されたボタン）だけ、続きを止める
  const pulseJustFailed = () => {
    const just = Date.now() - pulseFailedAt.current < 800;
    pulseFailedAt.current = 0;
    return just;
  };
  const waitPulseSave = async () => {
    const saved = await pulseJob.current;
    pulseJob.current = Promise.resolve(null);
    return saved;
  };

  const handleQrToggle = async (next: boolean, unit?: number) => {
    setSavingQr(true);
    const justSaved = await waitPulseSave();
    if (pulseJustFailed()) {  // 保存できなかった金額のまま受け付けを変えない
      setSavingQr(false);
      return;
    }
    // 払っても回せない料金の台は、受け付けを始めない（サーバーでも断る）
    if (next && !priceFits(curPool?.price_per_draw ?? 0, unit ?? justSaved ?? baseDetail?.pulse_unit_yen ?? 100)) {
      setQrRefused(true);
      setSavingQr(false);
      return;
    }
    setQrRefused(false);
    try {
      await api.patch(`/devices/${params.id}/qr_enabled`, { qr_enabled: next, ...(unit ? { pulse_unit_yen: unit } : {}) });
      setBaseDetail((prev) => (prev ? { ...prev, qr_enabled: next, ...(unit ? { pulse_unit_yen: unit } : {}) } : prev));
      if (unit) setPulseUnitInput(String(unit));
    } catch (e) {
      alert(e instanceof ApiError ? (e.problem.detail || e.problem.title) : tp.saveFailed);
    } finally {
      setSavingQr(false);
    }
  };

  const handleLocaleToggle = async (checked: boolean) => {
    const next = checked ? 'en' : 'ja';
    setSavingLocale(true);
    try {
      await api.patch(`/devices/${params.id}/qr_locale`, { qr_locale: next });
      setBaseDetail((prev) => (prev ? { ...prev, qr_locale: next } : prev));
    } catch (e) {
      alert(e instanceof ApiError ? (e.problem.detail || e.problem.title) : tp.saveFailed);
    } finally {
      setSavingLocale(false);
    }
  };

  const handlePulseUnitSave = async (): Promise<number | null> => {
    const raw = (pulseUnitInput ?? '').trim();
    if (raw === '') return null;
    const unit = parseInt(raw, 10);
    if (!Number.isFinite(unit) || unit < 1) {
      setPulseUnitInput('');
      alert(tp.pulseUnitInvalid);
      pulseFailedAt.current = Date.now();
      return null;
    }
    if (unit === (baseDetail?.pulse_unit_yen ?? 100)) return null; // 変化なしは保存しない
    setSavingPulseUnit(true);
    try {
      await api.patch(`/devices/${params.id}/pulse_unit_yen`, { pulse_unit_yen: unit });
      setBaseDetail((prev) => (prev ? { ...prev, pulse_unit_yen: unit } : prev));
      return unit;
    } catch (e) {
      setPulseUnitInput('');
      alert(e instanceof ApiError ? (e.problem.detail || e.problem.title) : tp.saveFailed);
      pulseFailedAt.current = Date.now();
      return null;
    } finally {
      setSavingPulseUnit(false);
    }
  };


  // S141: 営業時間外モード手動操作
  const [offhoursBusy, setOffhoursBusy] = useState(false);
  const enterOffHours = async (mode: 'message' | 'blackout') => {
    if (offhoursBusy) return;
    setOffhoursBusy(true);
    try {
      await api.post(`/devices/${detail.id}/commands`, { type: 'enter_offhours', payload: { off_mode: mode } });
      window.alert(mode === 'blackout' ? tp.blackoutDone : tp.offhoursMsgDone);
    } catch (e) {
      window.alert(tp.failPrefix(e instanceof Error ? e.message : tp.unknown));
    } finally {
      setOffhoursBusy(false);
    }
  };
  const exitOffHoursManual = async () => {
    if (offhoursBusy) return;
    setOffhoursBusy(true);
    try {
      await api.post(`/devices/${detail.id}/commands`, { type: 'exit_offhours', payload: {} });
      window.alert(tp.backToBusiness);
    } catch (e) {
      window.alert(tp.failPrefix(e instanceof Error ? e.message : tp.unknown));
    } finally {
      setOffhoursBusy(false);
    }
  };


  const [restarting, setRestarting] = useState(false);
  const handleRestartApp = async () => {
    if (restarting) return;
    const ok = window.confirm(tp.restartConfirm(detail.name));
    if (!ok) return;
    setRestarting(true);
    try {
      const res = await api.post<{ accepted?: boolean; command_id?: string }>(
        `/devices/${detail.id}/restart_app`,
        {}
      );
      if (res.accepted) {
        window.alert(tp.restartSent);
      } else {
        window.alert(tp.sendComplete);
      }
    } catch (e) {
      window.alert(tp.failPrefix(e instanceof Error ? e.message : tp.unknownError));
    } finally {
      setRestarting(false);
    }
  };

  // ── Session 51: 所属プール (gacha_machine.pool_id) ──
  const [machine, setMachine] = useState<GachaMachine | null>(null);
  const [machineMissing, setMachineMissing] = useState(false);
  // ── S124: 在庫（GachaMachine 在庫A）──
  const [stockTotal, setStockTotal] = useState('');
  const [stockRemaining, setStockRemaining] = useState('');
  const [stockThreshold, setStockThreshold] = useState('');
  const [stockSaving, setStockSaving] = useState(false);
  const [stockMsg, setStockMsg] = useState<string | null>(null);

  // 在庫変動履歴（この端末・折りたたみ／日付・決済手段・金額でソート可）
  type StockMove = { ts: string; kind: string; delta: number; payment_method: string | null; amount: number | null; note: string | null; currency?: 'jpy' | 'usd'; amount_minor?: number | null };
  const [stockHistOpen, setStockHistOpen] = useState(false);
  const [stockHist, setStockHist] = useState<StockMove[]>([]);
  const [stockHistLoading, setStockHistLoading] = useState(false);
  const [stockHistLoaded, setStockHistLoaded] = useState(false);
  const [stockHistSort, setStockHistSort] = useState<'ts' | 'payment_method' | 'amount'>('ts');
  const [stockHistDir, setStockHistDir] = useState<'asc' | 'desc'>('desc');
  // ★S344: 旧実装は最新500件だけ取得していたため、1台で500回を超えると古い販売が出なかった。
  //   全件をサーバーで並べ替え、200件ずつページで表示する（件数はサーバーが数えた正確な値）。
  const STOCK_PAGE = 200;
  const [stockHistPage, setStockHistPage] = useState(0);
  const [stockHistTotal, setStockHistTotal] = useState(0);
  const loadStockHist = async (pg = stockHistPage, sortKey = stockHistSort, dir = stockHistDir) => {
    setStockHistLoading(true);
    try {
      const res = await api.get<{ items?: StockMove[]; total?: number }>(
        `/inventories/movements/page?device_id=${params.id}&offset=${pg * STOCK_PAGE}&limit=${STOCK_PAGE}&sort=${sortKey}&dir=${dir}`,
      );
      setStockHist(res?.items ?? []);
      setStockHistTotal(res?.total ?? 0);
      setStockHistLoaded(true);
    } catch (e) { console.error('[stock-history] fetch failed', e); }
    finally { setStockHistLoading(false); }
  };
  const toggleStockHist = () => { const n = !stockHistOpen; setStockHistOpen(n); if (n && !stockHistLoaded) loadStockHist(0); };
  const sortStockHist = (k: 'ts' | 'payment_method' | 'amount') => {
    const dir: 'asc' | 'desc' = stockHistSort === k ? (stockHistDir === 'asc' ? 'desc' : 'asc') : 'desc';
    setStockHistSort(k); setStockHistDir(dir); setStockHistPage(0);
    loadStockHist(0, k, dir);
  };
  const gotoStockHistPage = (pg: number) => { setStockHistPage(pg); loadStockHist(pg); };
  const stockHistPageCount = Math.max(1, Math.ceil(stockHistTotal / STOCK_PAGE));
  const sortedStockHist = stockHist;  // 並べ替えはサーバー側で全件に対して行う
  // ── S124 フェーズ2: 演出・価格（専用プール設定）──
  const [effectPacks, setEffectPacks] = useState<GachaEffectPack[]>([]);
  const [curPool, setCurPool] = useState<GachaPool | null>(null);
  const [setPrice, setSetPrice] = useState('');
  const [priceUsd, setPriceUsd] = useState<string | null>(null);  // S409c: ドルで入れている途中の文字
  useEffect(() => { setPriceUsd(null); }, [curPool]);
  const [setPayQr, setSetPayQr] = useState(true);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);
  // 投入受付モード（現金=円計上 / メダル=枚数記録）。支払い方法の現金と連動。
  const [acceptMode, setAcceptMode] = useState<'cash' | 'token' | 'none'>('cash');
  const [savedAccept, setSavedAccept] = useState<'cash' | 'token' | 'none'>('cash');
  // 読めないまま保存すると、受け付けない台が現金の台に変わってしまう
  const [acceptRead, setAcceptRead] = useState<'wait' | 'ok' | 'ng'>('wait');

  const reloadMachine = useCallback(async () => {
    try {
      const m = await api.get<GachaMachine>(
        `/gacha/devices/${params.id}/machine`,
      );
      setMachine(m);
      setStockTotal(String(m.total_balls ?? ''));
      setStockRemaining(String(m.remaining_balls ?? ''));
      setStockThreshold(String(m.low_stock_threshold ?? ''));
      // 専用プール（演出・価格）を読み、フォーム初期値に反映
      if (m.pool_id) {
        try {
          const pl = await api.get<GachaPool>(`/gacha/pools/${m.pool_id}`);
          setCurPool(pl);
          setSetPrice(String(pl.price_per_draw ?? ''));
          const pm = pl.accepted_payment_methods ?? [];
          setSetPayQr(pm.includes('qr'));
        } catch {
          // pool 取得失敗時は無視（フォームは空のまま）
        }
      }
      // 投入受付モードを coin-settings から初期化（type_no=1 が token ならメダル）
      try {
        const cs = await api.get<{ type_no: number; kind: string; is_active?: boolean }[]>(
          `/devices/${params.id}/coin-settings`,
        );
        const active = cs.filter((r) => r.is_active !== false);
        const t1 = active.find((r) => r.type_no === 1);
        const mode = active.length === 0 ? 'none' : t1 && t1.kind === 'token' ? 'token' : 'cash';
        setAcceptMode(mode);
        setSavedAccept(mode);
        setAcceptRead('ok');
      } catch {
        setAcceptRead('ng');
      }
      setMachineMissing(false);
    } catch (e) {
      // 什器 (gacha_machine) 未登録の端末は 404。その旨を表示する。
      if (e instanceof ApiError && e.status === 404) {
        setMachineMissing(true);
      }
    }
  }, [params.id]);

  // ほかの人が変えた1パルス単価を、保存のあとに読み直す
  const reloadPulse = async () => {
    try {
      const d = await api.get<{ pulse_unit_yen?: number | null; qr_enabled?: boolean }>(`/devices/${params.id}`);
      setBaseDetail((prev) => (prev ? { ...prev, pulse_unit_yen: d.pulse_unit_yen ?? undefined, qr_enabled: d.qr_enabled ?? prev.qr_enabled } : prev));
      setPulseUnitInput('');
    } catch { /* 読めない時は今の表示のまま */ }
  };

  useEffect(() => {
    void reloadMachine();
  }, [reloadMachine]);

  useEffect(() => {
    void (async () => {
      try {
        const eps = await api.post<GachaEffectPack[]>('/gacha/program-effect-packs/ensure', {});
        setEffectPacks(eps.filter((e) => e.is_active));
      } catch { /* 演出パック取得失敗は無視 */ }
    })();
  }, []);

  const saveStock = async (override?: { remaining?: number }) => {
    setStockSaving(true);
    setStockMsg(null);
    try {
      const body: Record<string, number> = {};
      const t = parseInt(stockTotal, 10);
      const r = override?.remaining ?? parseInt(stockRemaining, 10);
      const th = parseInt(stockThreshold, 10);
      if ((!Number.isNaN(t) && t > 100) || (!Number.isNaN(r) && r > 100)) {
        setStockMsg(tp.stockMax100);
        setStockSaving(false);
        return;
      }
      if (!Number.isNaN(t)) body.total_balls = t;
      if (!Number.isNaN(r)) body.remaining_balls = r;
      if (!Number.isNaN(th)) body.low_stock_threshold = th;
      await api.put<GachaMachine>(
        `/gacha/devices/${params.id}/machine/stock`,
        body,
      );
      await reloadMachine();
      setStockMsg(tp.stockUpdated);
    } catch (e) {
      const msg =
        e instanceof ApiError
          ? e.problem.detail || e.problem.title
          : (e as Error).message;
      setStockMsg(tp.stockUpdateFailed(msg));
    } finally {
      setStockSaving(false);
    }
  };

  // ── S235 フリーモード: 在庫0でも演出動画を流し続ける ──
  const [freeModeSaving, setFreeModeSaving] = useState(false);
  const toggleFreeMode = async () => {
    if (!machine || freeModeSaving) return;
    const next = !machine.free_mode;
    setFreeModeSaving(true);
    setStockMsg(null);
    try {
      await api.post<GachaMachine>(
        `/gacha/devices/${params.id}/machine/free-mode`,
        { enabled: next },
      );
      await reloadMachine();
      setStockMsg(next ? tp.freeModeEnabled : tp.freeModeDisabled);
    } catch (e) {
      const msg =
        e instanceof ApiError
          ? e.problem.detail || e.problem.title
          : (e as Error).message;
      setStockMsg(tp.freeModeFailed(msg));
    } finally {
      setFreeModeSaving(false);
    }
  };

  // 専用設定を作成（ensure）: pool未割当/共有を専用プールに
  const ensureSettings = async () => {
    setSettingsSaving(true);
    setSettingsMsg(null);
    try {
      await api.post<GachaMachine>(`/gacha/devices/${params.id}/machine/ensure`, {});
      await reloadMachine();
      setSettingsMsg(tp.settingsReady);
    } catch (e) {
      const msg = e instanceof ApiError ? (e.problem.detail || e.problem.title) : (e as Error).message;
      setSettingsMsg(tp.settingsReadyFailed(msg));
    } finally {
      setSettingsSaving(false);
    }
  };

  const priceTooLow = locale === 'en' ? 'Enter a price greater than zero. Nothing was saved.' : tr('1回の料金は1円以上で入力してください。保存していません。');
  // 演出・価格の保存（専用プールを settings API で更新）
  const saveSettings = async (unit?: number) => {
    setSettingsSaving(true);
    setSettingsMsg(null);
    try {
      await waitPulseSave();
      if (pulseJustFailed()) {
        setSettingsMsg(locale === 'en' ? 'The price per pulse could not be saved, so nothing else was saved. Please try again.' : tr('1パルス単価を保存できなかったため、ほかの設定も保存していません。もう一度お試しください。'));
        return;
      }
      const pay: string[] = [];
      if (acceptMode === 'cash') pay.push('coin');
      if (setPayQr) pay.push('qr');
      const body: Record<string, unknown> = {
        accepted_payment_methods: pay,
      };
      // 料金は「現金」受付時のみ反映（メダル/受け付けないは料金不要）
      if (acceptMode === 'cash') {
        const pr = parseInt(setPrice, 10);
        if ((Number.isNaN(pr) ? curPool?.price_per_draw ?? 0 : pr) < 1) {  // 0円のままだと、硬貨1枚で何回も回る
          setSettingsMsg(priceTooLow);
          setSettingsSaving(false);
          return;
        }
        if (!Number.isNaN(pr)) body.price_per_draw = pr;
      } else {
        // S262i: 現金を受け付けない（キャッシュレスのみ）マシンでも 1回の料金（=QRの金額）を変えられるようにする。
        //   変えたときだけ送る（変えていなければ従来どおり料金には触らない）。1円未満は保存しない。
        const pr = parseInt(setPrice, 10);
        const cur = curPool?.price_per_draw;
        if (!Number.isNaN(pr) && pr !== cur) {
          if (pr < 1) {
            setSettingsMsg(priceTooLow);
            setSettingsSaving(false);
            return;
          }
          body.price_per_draw = pr;
        }
      }
      if (unit) {  // 料金と1パルスの金額を一緒に直す
        const pr = parseInt(setPrice, 10);
        if (!(pr >= 1)) {
          setSettingsMsg(priceTooLow);
          setSettingsSaving(false);
          return;
        }
        body.price_per_draw = pr;
        body.pulse_unit_yen = unit;
      }
      // L1デフォルト演出は「演出」タブの DrawOrderMappingEditor (default-effect API) で保存する。
      // ここ（価格タブの保存）では触らない（取りこぼしによる誤クリア防止）。
      await api.put<GachaPool>(`/gacha/devices/${params.id}/machine/settings`, body);
      if (unit) {
        setBaseDetail((prev) => (prev ? { ...prev, pulse_unit_yen: unit } : prev));
        setPulseUnitInput(String(unit));
      }
      // 投入受付モードを coin-settings に保存（現金 / メダル / 受け付けない）。
      const items =
        acceptMode === 'cash'
          ? [
              { type_no: 1, kind: 'cash', amount_yen: 100, label: '100円', is_active: true },
              { type_no: 5, kind: 'cash', amount_yen: 500, label: '500円', is_active: true },
            ]
          : acceptMode === 'token'
          ? [
              { type_no: 1, kind: 'token', amount_yen: null, label: 'メダル', is_active: true },
            ]
          : []; // 受け付けない（無料ガチャ / QR専用）
      await api.put(`/devices/${params.id}/coin-settings`, { items });
      await Promise.all([reloadMachine(), reloadPulse()]);
      setSettingsMsg(tp.settingsSaved);
    } catch (e) {
      const msg = e instanceof ApiError ? (e.problem.detail || e.problem.title) : (e as Error).message;
      setSettingsMsg(tp.settingsSaveFailed(msg));
    } finally {
      setSettingsSaving(false);
    }
  };

  const [sheetOpen, setSheetOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);  // S232: 現在の再生の映像モーダル

  if (loading) {
    return (
      <AppShell title={tp.detailTitle} breadcrumb={[tp.home, tp.devices, params.id]}>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </AppShell>
    );
  }
  if (fetchFailed || !baseDetail) {
    return (
      <AppShell title={tp.detailTitle} back={{ href: '/devices', label: tp.devices }}>
        {fetchFailed === 'missing'
          ? <p className="rounded-card border bg-card px-6 py-12 text-center text-sm">{tr('このマシンは見つかりませんでした')}</p>
          : <LoadFailed />}
      </AppShell>
    );
  }
  // Augment with defaults required by Device type
  const detailBase = { ...baseDetail, store_name: baseDetail.store_name ?? '', current_program_name: baseDetail.current_program_name ?? null, current_program_size_bytes: baseDetail.current_program_size_bytes ?? null, storage_used_percent: baseDetail.storage_used_percent ?? null, app_version: baseDetail.app_version ?? null, android_version: baseDetail.android_version ?? null, ip_address: baseDetail.ip_address ?? null, group_ids: baseDetail.group_ids ?? [] };
  const detail = applyOverridesToDevice(detailBase as unknown as Parameters<typeof applyOverridesToDevice>[0], overrides) as unknown as DeviceDetail;
  // 1回の料金と1パルスの金額が合っているか（QRを受け付けている台だけ見る）
  const usdPrice = usIds.has(detail.customer_id);
  const shownUnit = parseInt(pulseUnitInput === '' ? String(detail.pulse_unit_yen ?? 100) : pulseUnitInput, 10) || 100;
  const priceRuleOpts = { staff: isSuperAdmin, usd: usdPrice, en: locale === 'en' };
  const priceDirty = setPrice !== '' && String(curPool?.price_per_draw ?? '') !== setPrice;
  const cashNew = acceptMode === 'cash' && savedAccept !== 'cash';
  const priceBad = !detail.qr_enabled || acceptRead !== 'ok' ? null
    : (cashNew ? cashProblem(parseInt(setPrice, 10), shownUnit, priceRuleOpts) : null)
      ?? priceProblem(parseInt(setPrice, 10), shownUnit, { ...priceRuleOpts, cash: acceptMode === 'cash' });
  const savedPrice = curPool?.price_per_draw ?? 0;
  const qrBad = qrRefused && !detail.qr_enabled ? priceProblem(savedPrice, detail.pulse_unit_yen ?? 100, { ...priceRuleOpts, cash: savedAccept === 'cash' }) : null;
  const priceText = (v: number) => (usdPrice ? fmtUsdCents(v) : locale === 'en' ? `¥${v.toLocaleString('ja-JP')}` : tr('{0}円', v.toLocaleString('ja-JP')));

  const actions = can.operate && (
    <>
      <Button variant="outline" disabled={detail.status !== 'online' || restarting} onClick={handleRestartApp}>
        <RefreshCcw />{tp.restart}
      </Button>
      <Button className="max-[319px]:gap-1 max-[319px]:px-1 max-[319px]:text-[13px]" disabled={detail.status !== 'online'} onClick={() => setSheetOpen(true)}>
        <PlayCircle />{tp.switchPlayback}
      </Button>
    </>
  );

  return (
    <AppShell
      title={detail.name}
      back={{ href: '/devices', label: tp.devices }}
      meta={(
        <>
          <span className="font-bold"><DeviceStatusBadge status={detail.status} /></span>
          <span className="block text-muted-foreground lg:truncate">
            {[isSuperAdmin ? detail.customer_name : null, ...(detail.group_names ?? [])].filter(Boolean).join(' ・ ')}
          </span>
        </>
      )}
      actions={<div className="hidden gap-2 sm:flex">{actions}</div>}
    >
      <div className="mb-4 grid grid-cols-[auto_minmax(0,1fr)] gap-2 sm:hidden">{actions}</div>
      <div>
        <div className="space-y-4">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="overview">{t.device.tabs.overview}</TabsTrigger>
              <TabsTrigger value="settings">{t.device.tabs.pricing}</TabsTrigger>
              <TabsTrigger value="stock">{t.device.tabs.inventory}</TabsTrigger>
              <TabsTrigger value="sales">{tp.tabSales}</TabsTrigger>
              <TabsTrigger value="effects">{t.device.tabs.effects}</TabsTrigger>
              <TabsTrigger value="links">{tpd.tab}</TabsTrigger>
              <TabsTrigger value="screenshots">{t.device.tabs.screenshots}</TabsTrigger>
              <TabsTrigger value="schedules">{t.device.tabs.powerSchedule}</TabsTrigger>
              <TabsTrigger value="history">{t.device.tabs.apkHistory}</TabsTrigger>
            </TabsList>

            <TabsContent value="overview">
              <dl className="mb-4 grid grid-cols-2 overflow-hidden rounded-card border bg-card lg:grid-cols-4 [&>div]:p-4 sm:[&>div]:px-6 sm:[&>div]:py-5 [&>div:nth-child(even)]:border-l [&>div:nth-child(n+3)]:border-t lg:[&>div:nth-child(n+3)]:border-t-0 lg:[&>div:nth-child(3)]:border-l">
                <Stat label={tp.statPrice} value={curPool?.price_per_draw == null || (acceptRead === 'ok' && savedAccept === 'token' && !detail.qr_enabled) ? '—' : usdPrice ? fmtUsdCents(curPool.price_per_draw) : fmtYen(curPool.price_per_draw)}
                  sub={acceptRead !== 'ok' ? null : [savedAccept === 'cash' && tp.cash, savedAccept === 'token' && tp.medal, detail.qr_enabled && 'QR'].filter(Boolean).join('・') || tp.acceptsNone} />
                <Stat label={tp.stockTitle}
                  value={!machine ? '—' : machine.free_mode ? tp.freeModeBadge : <><Flow text={machine.remaining_balls.toLocaleString('ja-JP')} /><span className="ml-1 text-sm font-normal text-muted-foreground">/ {machine.total_balls.toLocaleString('ja-JP')}</span></>}
                  tone={machine && !machine.free_mode && machine.remaining_balls <= machine.low_stock_threshold ? 'text-destructive' : undefined}
                  sub={machine && !machine.free_mode ? (
                    <span className="mt-2 block h-[5px] max-w-[130px] overflow-hidden rounded-full bg-foreground/10">
                      <span className={`block h-full rounded-full ${machine.remaining_balls <= machine.low_stock_threshold ? 'bg-destructive' : 'bg-foreground/70'}`} style={{ width: `${machine.total_balls > 0 ? Math.min(100, (machine.remaining_balls / machine.total_balls) * 100) : 0}%` }} />
                    </span>
                  ) : null} />
                {(['today', 'cumulative'] as const).map((k) => (
                  <SalesStat key={k} label={k === 'today' ? tp.statToday : tp.statTotal} b={salesSummary?.[k]} usd={usdPrice} medal={savedAccept === 'token'} />
                ))}
              </dl>

              <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader><CardTitle>{tp.currentPlayback}</CardTitle></CardHeader>
                <CardContent>
                  {detail.current_program_name ? (
                    <div className="flex items-stretch gap-5">
                      {detail.current_program_video_url ? (
                        <button
                          type="button"
                          onClick={() => setVideoOpen(true)}
                          title={tp.clickToPlay}
                          className="relative shrink-0 rounded-lg overflow-hidden group focus:outline-none focus:ring-2 focus:ring-primary"
                        >
                          <CurrentThumb src={detail.current_program_thumbnail_url} />
                          <span className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/35 transition-colors">
                            <PlayCircle className="h-8 w-8 text-white/95 drop-shadow" />
                          </span>
                        </button>
                      ) : (
                        <CurrentThumb src={detail.current_program_thumbnail_url} />
                      )}
                      <div className="flex min-w-0 flex-1 flex-col">
                        <div className="text-[15px] font-bold [overflow-wrap:anywhere]">{detail.current_program_name}</div>
                        {detail.current_program_has_media === false && (
                          <div className="mt-0.5 text-sm font-bold text-destructive">
                            {tr('この映像には動画が入っていないため、画面は「待機中」になります。別の映像を流してください。')}
                          </div>
                        )}
                        <div className="text-xs text-muted-foreground mt-1">
                          {tp.contentSize}<span className="tabular-nums">{formatBytes(detail.current_program_size_bytes)}</span>
                        </div>
                        {playbackStates[detail.id] && (
                          <div className="mt-auto pt-4">
                            <PlaybackStatus playback={playbackStates[detail.id]} />
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">{tp.noProgram}</p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader><CardTitle>{tp.remoteSettings}</CardTitle></CardHeader>
                <CardContent>
                  <fieldset disabled={!can.operate} className="space-y-6">
                  <RemoteSliderRow
                    icon={<Volume2 className="h-4 w-4" />}
                    label={tp.volume}
                    value={detail.volume}
                    saving={savingVolume}
                    onCommit={(v) => void sendDeviceCommand('set_volume', v)}
                  />
                  {/* S303: 輝度リモート制御（root で /sys/class/backlight を直接制御）。
                      S420: 効かない台があるため画面には出さない。戻すときは SHOW_BRIGHTNESS を true に。 */}
                  {SHOW_BRIGHTNESS && (
                    <RemoteSliderRow
                      icon={<Sun className="h-4 w-4" />}
                      label={tr('輝度（屋外で見えにくい時は最大へ）')}
                      value={detail.brightness}
                      saving={savingBrightness}
                      onCommit={(v) => void sendDeviceCommand('set_brightness', v)}
                    />
                  )}

                  {/* S147c: 表示モード（屋外視認性対策・自分の什器のみ操作可。backendがcustomer_id絞り込みで保証）*/}
                  {detail && (
                    <div>
                      <div className="mb-2.5 text-xs font-bold text-muted-foreground">{tp.displayModeLabel}</div>
                      <div className="grid grid-cols-3 gap-2">
                        {([
                          { key: 'normal', label: tp.dmNormal },
                          { key: 'grayscale', label: tp.dmGrayscale },
                          { key: 'hc1', label: tp.dmHc1 },
                          { key: 'hc2', label: tp.dmHc2 },
                          { key: 'hc3', label: tp.dmHc3 },
                          { key: 'hc4', label: tp.dmHc4 },
                        ] as const).map((m) => (
                          <button
                            key={m.key}
                            onClick={() => void sendDisplayMode(m.key)}
                            disabled={savingDisplayMode}
                            aria-pressed={displayMode === m.key}
                            className={`min-h-11 rounded-[10px] px-2 py-1.5 text-[13px] leading-tight transition-colors disabled:opacity-60 sm:min-h-10 ${
                              displayMode === m.key
                                ? 'border-2 border-foreground font-bold'
                                : 'border text-muted-foreground hover:bg-accent'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  </fieldset>
                </CardContent>
              </Card>

              </div>

              {/* S202: 運営(lv1_super)のみ表示 */}
              {isSuperAdmin && (
              <div className="mt-4 divide-y overflow-hidden rounded-card border bg-card">
              <Fold icon={<TabletSmartphone />} title={tp.provTitle}>
                  {provCode ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-3">
                        <span className="text-2xl font-bold tracking-widest tabular-nums select-all">{provCode}</span>
                        <Button size="sm" variant="outline" onClick={copyProvCode}>
                          {provCopied ? tp.copied : tp.copy}
                        </Button>
                      </div>
                      <p className="text-xs text-warn">{tp.provReissueWarn}</p>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">{tp.provNotIssued}</p>
                  )}
                  <Button size="sm" onClick={issueProvCode} disabled={provIssuing}>
                    {provIssuing ? tp.provIssuing : (provCode ? tp.provReissue : tp.provIssue)}
                  </Button>
              </Fold>

              {/* === S161 reassign UI === */}
              <Fold icon={<ArrowLeftRight />} title={tp.reassignTitle}>
                    <p className="text-xs text-muted-foreground">
                      {tp.reassignDescPre}<b className="text-foreground">{tp.reassignDescStrong}</b>{tp.reassignDescPost}
                    </p>

                    {reDone ? (
                      <p className="text-sm text-ok">{tp.reassignDone}</p>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 [&>*]:min-w-0">
                          <div>
                            <label className="text-xs text-muted-foreground">{tp.targetCustomer}</label>
                            <Select
                              value={reCustomerId}
                              onValueChange={(v) => { setReCustomerId(v); setReStoreId(''); setRePreview(null); }}
                            >
                              <SelectTrigger><SelectValue placeholder={tp.selectCustomer} /></SelectTrigger>
                              <SelectContent>
                                {reCustList
                                  .filter((c) => c.id !== detail.customer_id)
                                  .map((c) => (
                                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                                  ))}
                              </SelectContent>
                            </Select>
                          </div>

                          <div>
                            <label className="text-xs text-muted-foreground">{tp.targetStore}</label>
                            <Select
                              value={reStoreId}
                              onValueChange={(v) => setReStoreId(v)}
                              disabled={!reCustomerId}
                            >
                              <SelectTrigger><SelectValue placeholder={reCustomerId ? tp.selectStore : tp.selectCustomerFirst} /></SelectTrigger>
                              <SelectContent>
                                {reStoreList
                                  .filter((st) => st.customer_id === reCustomerId)
                                  .map((st) => (
                                    <SelectItem key={st.id} value={st.id}>{st.name}</SelectItem>
                                  ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <Button size="sm" variant="outline" onClick={() => void reLoadPreview()} disabled={!reStoreId}>
                            {tp.checkImpact}
                          </Button>
                        </div>

                        {rePreview && (
                          <div className="rounded-md border bg-secondary p-3 text-xs space-y-1">
                            <div className="font-bold">{tp.whatHappens}</div>
                            <div>{tp.currentCustomer}<span className="font-mono">{rePreview.current_customer_name ?? detail.customer_id}</span></div>
                            <div>{tp.deletedDraws}<span className="tabular-nums">{rePreview.gacha_draw_count}</span>{tp.countUnit}</div>
                            <div>{tp.deletedCoins}<span className="tabular-nums">{rePreview.coin_insertion_event_count}</span>{tp.countUnit}</div>
                            <div>{tp.removedGroups}<span className="tabular-nums">{rePreview.group_membership_count}</span>{tp.countUnit}</div>
                            {reCustomerId !== tokenStore.getUser()?.customer_id && <div>{tp.inheritedPricing}<span className="tabular-nums">{rePreview.coin_setting_count}</span>{tp.countUnit}{rePreview.has_dedicated_pool ? tp.hasDedicatedPool : ''}</div>}
                          </div>
                        )}

                        {reErr && <p className="text-xs text-destructive">{reErr}</p>}

                        <Button
                          size="sm"
                          variant="destructive"
                          className="h-auto min-h-[36px] whitespace-normal py-2"
                          onClick={() => void reExecute()}
                          disabled={reBusy || !reStoreId || !rePreview}
                        >
                          {reBusy ? tp.reassigning : tp.reassignButton}
                        </Button>
                        {!rePreview && reStoreId && (
                          <p className="text-xs text-muted-foreground">{tp.checkImpactFirst}</p>
                        )}
                      </>
                    )}
              </Fold>
              {/* S144: 危険ゾーン（端末削除）/ S202: 運営(lv1_super)のみ表示 */}
              <Fold icon={<Trash2 />} title={tp.dangerZone} danger>
                  <p className="text-xs text-muted-foreground">
                    {tp.deleteDesc}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {tp.deleteConfirmPre}<b className="select-all text-foreground">{detail.name}</b>{tp.deleteConfirmPost}
                  </p>
                  <input
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder={detail.name}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                  {deleteError && (
                    <p className="text-xs text-destructive">{deleteError}</p>
                  )}
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={handleDeleteDevice}
                    disabled={deleting || !deleteConfirmText.trim() || deleteConfirmText.trim() !== detail.name.trim()}
                  >
                    {deleting ? tp.deleting : tp.deleteButton}
                  </Button>
              </Fold>

              </div>
              )}
            </TabsContent>

            <TabsContent value="screenshots">
              <MachineScreen key={detail.id} deviceId={detail.id} online={detail.status === 'online'} active={tab === 'screenshots'} />
            </TabsContent>

            <TabsContent value="schedules">
              <fieldset disabled={!can.operate} className={can.operate ? 'contents' : 'contents [&_[data-save]]:hidden'}>
              <Card data-save className="mb-4">
                <CardHeader>
                  <CardTitle>{tp.offhoursTitle}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xs text-muted-foreground mb-3">
                    {tp.offhoursDesc}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button data-save size="sm" variant="outline" onClick={() => enterOffHours('message')} disabled={detail.status !== 'online' || offhoursBusy}>
                      {tp.offhoursMessage}
                    </Button>
                    <Button data-save size="sm" variant="outline" onClick={() => enterOffHours('blackout')} disabled={detail.status !== 'online' || offhoursBusy}>
                      {tp.offhoursBlackout}
                    </Button>
                    <Button data-save size="sm" variant="default" onClick={exitOffHoursManual} disabled={detail.status !== 'online' || offhoursBusy}>
                      {tp.backToBusinessBtn}
                    </Button>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>{tp.powerScheduleTitle}</CardTitle>
                </CardHeader>
                <CardContent>
                  <PowerScheduleEditor deviceId={detail.id} />
                </CardContent>
              </Card>
              </fieldset>
            </TabsContent>

            <TabsContent value="history">
              <Card>
                <CardHeader><CardTitle>{tp.apkHistoryTitle}</CardTitle></CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{tp.colTask}</TableHead>
                        <TableHead>{tp.colStatus}</TableHead>
                        <TableHead>{tp.colStarted}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(detail.recent_task_runs ?? []).map((r) => (
                        <TableRow key={r.task_id}>
                          <TableCell>
                            <Link href={`/tasks/${r.task_id}`} className="text-sm hover:underline">{r.task_name}</Link>
                            <div className="text-xs text-muted-foreground">{r.task_id}</div>
                          </TableCell>
                          <TableCell><TaskStatusBadge status={r.status} /></TableCell>
                          <TableCell className="text-xs text-muted-foreground">{fmtRelative(r.started_at)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </TabsContent>
            <TabsContent value="settings">
              <fieldset disabled={!can.operate} className={can.operate ? 'contents' : 'contents [&_[data-save]]:hidden'}>
              <Card>
                <CardHeader>
                  <CardTitle>{t.pricing.title}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-6">
                  {/* S262: マシン本体の価格設定の案内（表示のみ。保存処理とは無関係） */}
                  <PriceBodyGuide />
                  {machineMissing ? (
                    <p className="text-sm text-muted-foreground">
                      {t.pricing.machineMissing}
                    </p>
                  ) : !curPool ? (
                    <div className="space-y-3">
                      <p className="text-sm text-muted-foreground">
                        {t.pricing.noPool}
                      </p>
                      <Button data-save size="sm" disabled={settingsSaving} onClick={ensureSettings}>
                        {settingsSaving ? t.common.preparing : t.pricing.ensureButton}
                      </Button>
                      {settingsMsg && <p className="text-xs text-muted-foreground">{settingsMsg}</p>}
                    </div>
                  ) : (
                    <>
                      {/* S262i/k: 1回の料金。受付方法とQRの状態に合わせて、何に使われる金額かをはっきり出す（表示のみ。保存処理は別） */}
                      {(() => {
                        const qrOn = !!detail.qr_enabled;
                        const priceUsed = acceptMode === 'cash' || qrOn;
                        const n = parseInt(setPrice, 10);
                        const usd = usIds.has(detail.customer_id);
                        const yen = Number.isFinite(n) && n > 0 ? (usd ? fmtUsdCents(n) : tr('{0}円', n.toLocaleString('ja-JP'))) : '—';
                        const head =
                          acceptMode === 'cash' && qrOn ? tr('現金 ＋ キャッシュレス決済（QR）')
                          : acceptMode === 'cash' ? tr('現金のみ（キャッシュレス決済は受け付けていません）')
                          : acceptMode === 'none' && qrOn ? tr('現金なし（キャッシュレス決済のみ）')
                          : acceptMode === 'token' && qrOn ? tr('メダル ＋ キャッシュレス決済（QR）')
                          : acceptMode === 'token' ? tr('メダルのみ（料金は使われません）')
                          : tr('現金もキャッシュレス決済も受け付けていません（料金は使われません）');
                        const sub =
                          acceptMode === 'cash' && qrOn ? tr('現金でもキャッシュレス決済でも、1回 {0} です。', yen)
                          : acceptMode === 'cash' ? tr('現金で1回 {0} です。', yen)
                          : acceptMode === 'none' && qrOn ? tr('QRで1回 {0} を支払います。マシンの現金投入口は使いません。', yen)
                          : acceptMode === 'token' && qrOn ? tr('キャッシュレス決済（QR）は1回 {0} です。メダルは枚数で記録します。', yen)
                          : tr('キャッシュレス決済をONにしたときは、この金額がQRに表示されます。');
                        return (
                          <div className={`space-y-2 rounded-[14px] border p-4 ${priceUsed ? '' : 'bg-muted/40'}`}>
                            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                              <label htmlFor="set-price" className="text-base font-bold">{tr('1回の料金')}</label>
                              <span className={`text-sm font-bold ${priceUsed ? 'text-foreground' : 'text-muted-foreground'}`}>{acceptRead === 'ok' ? head : ''}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              {usd ? (
                                <div className={`flex w-40 items-center rounded-md border ${priceBad && priceDirty ? 'border-destructive ring-1 ring-destructive' : 'border-input'} px-3 py-2 ${priceUsed ? '' : 'opacity-60'}`}>
                                  <span className="text-lg font-bold text-muted-foreground">$</span>
                                  <input id="set-price" type="text" inputMode="decimal" disabled={settingsSaving}
                                    className={`ml-1 w-full min-w-0 bg-transparent text-lg font-bold outline-none ${priceUsed ? '' : 'text-muted-foreground'}`}
                                    value={priceUsd ?? centsToUsdInput(setPrice)}
                                    onChange={(e) => { setPriceUsd(e.target.value); setSetPrice(usdInputToCents(e.target.value)); }} />
                                </div>
                              ) : (
                              <input id="set-price" type="number" inputMode="numeric" min={1} disabled={priceLocked || settingsSaving}
                                className={`w-40 rounded-md border ${priceBad && priceDirty ? 'border-destructive ring-1 ring-destructive' : 'border-input'} bg-transparent px-3 py-2 text-lg font-bold ${priceUsed ? '' : 'text-muted-foreground opacity-60'}`}
                                value={setPrice} onChange={(e) => setSetPrice(e.target.value)} />
                              )}
                              <span className="text-sm text-muted-foreground">{usd ? (locale === 'en' ? 'USD (per play)' : tr('ドル（ハンドル1回ぶん）')) : t.pricing.pricePerPlay.suffix}</span>
                            </div>
                            {usc.failed && (
                              <p className="text-xs font-bold text-warn">{locale === 'en' ? 'Could not load the country setting. Please reload the page.' : tr('国の設定を読めませんでした。ページを開き直してください。')}</p>
                            )}
                            {locale === 'en' && !usd && (
                              <div className="text-xs text-muted-foreground">≈ {formatPrice(parseInt(setPrice, 10) || 0)}</div>
                            )}
                            {priceBad && (priceDirty || cashNew || isSuperAdmin) ? (
                              <PriceProblemNote problem={priceBad} busy={settingsSaving || acceptRead !== 'ok'}
                                action={priceBad.unit ? (locale === 'en' ? `Set ${priceText(priceBad.unit)} per pulse and save` : tr('1パルス単価を{0}にして保存', priceText(priceBad.unit))) : undefined}
                                onFix={() => void saveSettings(priceBad.unit)} />
                            ) : (
                            <p className={`text-sm ${priceUsed ? 'text-foreground' : 'text-muted-foreground'}`}>{acceptRead === 'ok' ? sub : ''}</p>
                            )}
                            {curPool && priceDirty && !priceBad && (
                              <p className="text-xs font-bold text-warn">
                                {tr('まだ保存していません（いまの料金：{0}）。下の「保存する」を押すと変わります。マシン本体の設定も同じ金額にしてください。', curPool.price_per_draw == null ? '—' : usd ? fmtUsdCents(curPool.price_per_draw) : tr('{0}円', curPool.price_per_draw.toLocaleString('ja-JP')))}
                              </p>
                            )}
                          </div>
                        );
                      })()}

                      {/* 投入の受付方法（現金 / メダル / 受け付けない） */}
                      <div className="space-y-2">
                        <div className="text-sm font-medium">{t.pricing.acceptMethod.title}</div>
                        <p className="text-xs text-muted-foreground">
                          {t.pricing.acceptMethod.description}
                        </p>
                        <label className={`flex items-start gap-2 rounded-md border p-3 text-sm cursor-pointer transition-colors ${acceptRead === 'ok' && acceptMode === 'cash' ? 'border-primary bg-primary/5' : 'border-input'}`}>
                          <input type="radio" name="accept-mode" className="mt-0.5"
                            checked={acceptRead === 'ok' && acceptMode === 'cash'} disabled={acceptRead !== 'ok'}
                            onChange={() => setAcceptMode('cash')} />
                          <span>
                            <span className="block font-medium">{t.pricing.acceptMethod.cash.label}</span>
                            {t.pricing.acceptMethod.cash.description ? (
                            <span className="block text-xs text-muted-foreground">
                              {t.pricing.acceptMethod.cash.description}
                            </span>
                            ) : null}
                          </span>
                        </label>

                        <label className={`flex items-start gap-2 rounded-md border p-3 text-sm cursor-pointer transition-colors ${acceptRead === 'ok' && acceptMode === 'token' ? 'border-primary bg-primary/5' : 'border-input'}`}>
                          <input type="radio" name="accept-mode" className="mt-0.5"
                            checked={acceptRead === 'ok' && acceptMode === 'token'} disabled={acceptRead !== 'ok'}
                            onChange={() => setAcceptMode('token')} />
                          <span>
                            <span className="block font-medium">{t.pricing.acceptMethod.token.label}</span>
                            <span className="block text-xs text-muted-foreground">
                              {t.pricing.acceptMethod.token.description}
                            </span>
                          </span>
                        </label>
                        <label className={`flex items-start gap-2 rounded-md border p-3 text-sm cursor-pointer transition-colors ${acceptRead === 'ok' && acceptMode === 'none' ? 'border-primary bg-primary/5' : 'border-input'}`}>
                          <input type="radio" name="accept-mode" className="mt-0.5"
                            checked={acceptRead === 'ok' && acceptMode === 'none'} disabled={acceptRead !== 'ok'}
                            onChange={() => setAcceptMode('none')} />
                          <span>
                            <span className="block font-medium">{t.pricing.acceptMethod.none.label}</span>
                            <span className="block text-xs text-muted-foreground">
                              {t.pricing.acceptMethod.none.description}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {t.pricing.acceptMethod.none.note}
                            </span>
                          </span>
                        </label>
                      </div>

                      {/* QRコード決済（運営専用・即時反映。投入とは独立） */}
                      {isSuperAdmin && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <div className="text-sm font-medium">{t.pricing.qr.title}</div>
                          {savingQr && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                        </div>
                        <label className="flex items-center gap-2 text-sm cursor-pointer">
                          <input type="checkbox" checked={detail.qr_enabled ?? false} disabled={savingQr || settingsSaving}
                            onChange={(e) => void handleQrToggle(e.target.checked)} />
                          {t.pricing.qr.checkbox}
                        </label>
                        {qrBad && (
                          <PriceProblemNote problem={qrBad} busy={savingQr}
                            action={qrBad.unit ? (locale === 'en' ? `Set ${priceText(qrBad.unit)} per pulse and accept` : tr('1パルス単価を{0}にして受け付ける', priceText(qrBad.unit))) : undefined}
                            onFix={() => void handleQrToggle(true, qrBad.unit)} />
                        )}
                        <p className="text-xs text-muted-foreground">{t.pricing.qr.note}</p>
                        <label className="flex items-center gap-2 text-sm cursor-pointer pt-1">
                          <input type="checkbox" checked={(detail.qr_locale ?? 'ja') === 'en'} disabled={savingLocale}
                            onChange={(e) => void handleLocaleToggle(e.target.checked)} />
                          {t.pricing.qr.localeLabel}
                        </label>
                        {/* S183: 1パルス単価（円）— 運営専用。什器コインアクセプタ物理設定と一致必須。 */}
                        <div className="pt-2 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium">{usIds.has(detail.customer_id) ? (locale === 'en' ? 'USD per pulse' : tr('1パルス単価（ドル）')) : t.pricing.pulseUnit.label}</span>
                            {savingPulseUnit && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                          </div>
                          <div className="flex items-center gap-2">
                            {usIds.has(detail.customer_id) ? (
                              <div className="flex w-32 items-center rounded-md border border-input px-3 py-2 text-sm">
                                <span className="text-muted-foreground">$</span>
                                <input type="text" inputMode="decimal" className="ml-1 w-full min-w-0 bg-transparent outline-none"
                                  value={pulseUsd ?? centsToUsdInput(pulseUnitInput === '' ? (detail.pulse_unit_yen ?? 100) : pulseUnitInput)}
                                  disabled={savingPulseUnit || settingsSaving}
                                  onChange={(e) => { setPulseUsd(e.target.value); setPulseUnitInput(usdInputToCents(e.target.value)); }}
                                  onBlur={() => { pulseJob.current = handlePulseUnitSave(); setPulseUsd(null); }} />
                              </div>
                            ) : (
                            <input type="number" inputMode="numeric" min={1}
                              className="w-32 rounded-md border border-input bg-transparent px-3 py-2 text-sm"
                              value={pulseUnitInput === '' ? String(detail.pulse_unit_yen ?? 100) : pulseUnitInput}
                              disabled={savingPulseUnit || settingsSaving || priceLocked}
                              onChange={(e) => setPulseUnitInput(e.target.value)}
                              onBlur={() => { pulseJob.current = handlePulseUnitSave(); }} />
                            )}
                            <span className="text-sm text-muted-foreground">{usIds.has(detail.customer_id) ? (locale === 'en' ? 'USD per pulse (staff only)' : tr('ドル ／ 1パルス（運営専用）')) : t.pricing.pulseUnit.suffix}</span>
                          </div>
                          {(() => {
                            const unit = parseInt(pulseUnitInput === '' ? String(detail.pulse_unit_yen ?? 100) : pulseUnitInput, 10);
                            const price = parseInt(setPrice, 10);
                            if (!Number.isFinite(unit) || unit < 1) return null;
                            if (!Number.isFinite(price) || price < 1) return (
                              <p className="text-xs text-muted-foreground">{t.pricing.pulseUnit.note}</p>
                            );
                            const pulses = Math.floor(price / unit);
                            const indivisible = price % unit !== 0;
                            const over9 = pulses > 9;
                            return (
                              <div className="text-xs space-y-0.5">
                                <p className="text-muted-foreground">{usIds.has(detail.customer_id)
                                  ? `${fmtUsdCents(price)} ÷ ${fmtUsdCents(unit)} = ${pulses}${t.pricing.pulseUnit.pulseWord}`
                                  : <>{price.toLocaleString('ja-JP')}{t.pricing.pulseUnit.exampleMid}{unit.toLocaleString('ja-JP')}{t.pricing.pulseUnit.exampleTail}{pulses}{t.pricing.pulseUnit.pulseWord}</>}</p>
                                {over9 && !priceBad && !qrBad && <p className="text-destructive">{t.pricing.pulseUnit.warnOver9}</p>}
                                {indivisible && !priceBad && !qrBad && <p className="text-warn">{t.pricing.pulseUnit.warnIndivisible}</p>}
                              </div>
                            );
                          })()}
                          <p className="text-xs text-muted-foreground">{t.pricing.pulseUnit.note}</p>
                        </div>
                      </div>
                      )}

                      {acceptRead === 'ng' && (
                        <div role="alert" className="border-l-4 border-destructive py-0.5 pl-3.5 text-sm">
                          <p className="font-bold text-destructive">{locale === 'en' ? 'Could not load the current settings' : tr('今の受付方法を読み込めませんでした')}</p>
                          <Button size="sm" variant="outline" className="mt-3 h-auto min-h-9 py-2" onClick={() => void reloadMachine()}>{locale === 'en' ? 'Try again' : tr('もう一度読み込む')}</Button>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <Button data-save size="sm" disabled={acceptRead !== 'ok' || settingsSaving || (!!priceBad && (priceDirty || cashNew))} onClick={() => void saveSettings()}>
                          {settingsSaving ? t.common.saving : t.common.save}
                        </Button>
                        {settingsMsg && <p className="text-xs text-muted-foreground">{settingsMsg}</p>}
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
              </fieldset>
            </TabsContent>

            <TabsContent value="effects">
              <fieldset disabled={!can.operate} className={can.operate ? 'contents' : 'contents [&_[data-save]]:hidden'}>
              <Card className="border-0 shadow-none bg-transparent">
                <CardContent className="p-0 space-y-4">
                  {machineMissing ? (
                    <p className="text-sm text-muted-foreground">
                      {tp.effectsMachineMissing}
                    </p>
                  ) : !machine?.pool_id ? (
                    <div className="space-y-3">
                      <p className="text-sm text-muted-foreground">
                        {t.pricing.noPool}
                      </p>
                      <Button data-save size="sm" disabled={settingsSaving} onClick={ensureSettings}>
                        {settingsSaving ? t.common.preparing : t.pricing.ensureButton}
                      </Button>
                      {settingsMsg && <p className="text-xs text-muted-foreground">{settingsMsg}</p>}
                    </div>
                  ) : (
                    <DrawOrderMappingEditor
                      poolId={machine.pool_id}
                      deviceId={machine.device_id}
                      packs={effectPacks}
                      defaultEffectPackId={curPool?.default_effect_pack_id ?? null}
                      onDefaultEffectChange={(pl) => setCurPool(pl)}
                    />
                  )}
                </CardContent>
              </Card>
              </fieldset>
            </TabsContent>

            {/* S426: 台の画面に出す QR ／ S425: 決済が終わった画面（スマホ）に出す画像とボタン */}
            <TabsContent value="links" className="space-y-4">
              <CardEditor
                deviceId={params.id}
                readOnly={tokenStore.getUser()?.role === 'lv4_viewer'}
                remaining={machine?.remaining_balls}
                lowThreshold={machine?.low_stock_threshold}
              />
              <PayDoneEditor
                deviceId={params.id}
                qrEnabled={!!detail.qr_enabled}
                readOnly={tokenStore.getUser()?.role === 'lv4_viewer'}
              />
            </TabsContent>

            <TabsContent value="stock" className={can.operate ? undefined : '[&_[data-save]]:hidden'}>
              <Card>
                <CardHeader>
                  <CardTitle>{tp.stockTitle}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-6">
                  {/* S262: マシン本体の在庫設定の案内（表示のみ） */}
                  <StockBodyGuide />
                  {machineMissing ? (
                    <p className="text-sm text-muted-foreground">
                      {tp.stockMachineMissing}
                    </p>
                  ) : !machine ? (
                    <p className="text-sm text-muted-foreground">{tp.loading}</p>
                  ) : (
                    <>
                      {/* 現在の在庫 */}
                      <div className="text-center py-2">
                        <div className="text-4xl font-bold tabular-nums">
                          {machine.free_mode ? (
                            /* S235: フリーモード中は個数のかわりに Free と表示 */
                            <span className="text-primary">{tp.freeModeBadge}</span>
                          ) : (
                            <>
                              <span className={
                                machine.remaining_balls <= 0
                                  ? 'text-destructive'
                                  : machine.remaining_balls <= machine.low_stock_threshold
                                  ? 'text-warn'
                                  : 'text-foreground'
                              }><Flow text={machine.remaining_balls.toLocaleString('ja-JP')} /></span>
                              <span className="text-xl text-muted-foreground"> / {machine.total_balls.toLocaleString('ja-JP')}{tp.pcsSuffix}</span>
                            </>
                          )}
                        </div>
                        <div className="mt-3 h-3 w-full max-w-md mx-auto rounded-full bg-muted overflow-hidden">
                          <div
                            className={
                              machine.free_mode
                                ? 'h-full bg-primary-grad'
                                : machine.remaining_balls <= machine.low_stock_threshold
                                ? 'h-full bg-destructive'
                                : 'h-full bg-foreground/70'
                            }
                            style={{
                              width: machine.free_mode
                                ? '100%'
                                : `${machine.total_balls > 0
                                  ? Math.min(100, Math.round((machine.remaining_balls / machine.total_balls) * 100))
                                  : 0}%`,
                            }}
                          />
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">
                          {machine.free_mode ? tp.freeModeActive : tp.autoDecrement}
                        </p>
                        {!machine.free_mode && machine.remaining_balls <= 0 && (
                          <Badge variant="destructive" className="mt-2">{tp.soldOut}</Badge>
                        )}
                      </div>

                      {/* S235 フリーモード */}
                      <div data-save className="border-t pt-4 space-y-2">
                        <div className="text-sm font-medium">{tp.freeModeTitle}</div>
                        <p className="text-xs text-muted-foreground">{tp.freeModeDesc}</p>
                        <Button
                          data-save
                          size="sm"
                          variant={machine.free_mode ? 'outline' : 'default'}
                          disabled={freeModeSaving}
                          onClick={toggleFreeMode}
                        >
                          {freeModeSaving
                            ? tp.freeModeSwitching
                            : machine.free_mode
                            ? tp.freeModeOff
                            : tp.freeModeOn}
                        </Button>
                      </div>

                      {/* 在庫を設定・補充（S235: フリーモード中はグレーアウトして操作不可） */}
                      <div data-save className="border-t pt-4 space-y-3">
                        <div className={machine.free_mode ? 'text-sm font-medium text-muted-foreground' : 'text-sm font-medium'}>{tp.setRefill}</div>
                        <div className={machine.free_mode ? 'grid gap-3 sm:grid-cols-3 opacity-60' : 'grid gap-3 sm:grid-cols-3'}>
                          <div className="space-y-1">
                            <label htmlFor="st-total" className="text-xs text-muted-foreground">{tp.fullCount}</label>
                            <input id="st-total" type="number" inputMode="numeric" min={0} max={100}
                              disabled={!!machine.free_mode}
                              className={'w-full rounded-md border border-input px-3 py-2 text-sm ' + (machine.free_mode ? 'bg-muted text-muted-foreground cursor-not-allowed' : 'bg-transparent')}
                              value={stockTotal} onChange={(e) => setStockTotal(e.target.value)} />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="st-remain" className="text-xs text-muted-foreground">{tp.currentCount}</label>
                            <input id="st-remain" type="number" inputMode="numeric" min={0} max={100}
                              disabled={!!machine.free_mode}
                              className={'w-full rounded-md border border-input px-3 py-2 text-sm ' + (machine.free_mode ? 'bg-muted text-muted-foreground cursor-not-allowed' : 'bg-transparent')}
                              value={stockRemaining} onChange={(e) => setStockRemaining(e.target.value)} />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="st-thr" className="text-xs text-muted-foreground">{tp.lowStockLine}</label>
                            <input id="st-thr" type="number" inputMode="numeric"
                              disabled={!!machine.free_mode}
                              className={'w-full rounded-md border border-input px-3 py-2 text-sm ' + (machine.free_mode ? 'bg-muted text-muted-foreground cursor-not-allowed' : 'bg-transparent')}
                              value={stockThreshold} onChange={(e) => setStockThreshold(e.target.value)} />
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button data-save variant="outline" size="sm" disabled={stockSaving || !!machine.free_mode}
                            onClick={() => {
                              const t = parseInt(stockTotal, 10);
                              if (!Number.isNaN(t)) {
                                setStockRemaining(String(t));
                                saveStock({ remaining: t });
                              }
                            }}>
                            {tp.fillUp}
                          </Button>
                          <Button data-save size="sm" disabled={stockSaving || !!machine.free_mode} onClick={() => saveStock()}>
                            {stockSaving ? tp.saving : tp.saveButton}
                          </Button>
                        </div>
                        {machine.free_mode && (
                          <p className="text-xs text-muted-foreground">{tp.freeModeLocked}</p>
                        )}
                        {stockMsg && (
                          <p className="text-xs text-muted-foreground">{stockMsg}</p>
                        )}
                        {machine.last_refilled_at && (
                          <p className="text-xs text-muted-foreground">
                            {tp.lastRefill}{fmtDate(machine.last_refilled_at)}
                          </p>
                        )}
                      </div>

                      {/* 在庫変動履歴（この端末・折りたたみ） */}
                      <div className="border-t pt-4">
                        <button
                          onClick={toggleStockHist}
                          className="flex items-center gap-2 text-sm font-medium hover:opacity-80"
                        >
                          {stockHistOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          {tp.stockHistTitle}
                          <span className="text-xs text-muted-foreground font-normal">
                            {stockHistLoaded ? tp.countUnit2(stockHistTotal) : tp.clickToShow}
                          </span>
                        </button>
                        {stockHistOpen && (
                          <div className="mt-3 overflow-x-auto">
                            {stockHistLoading ? (
                              <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
                            ) : sortedStockHist.length === 0 ? (
                              <p className="text-xs text-muted-foreground py-4">{tp.noHistory}</p>
                            ) : (
                              <table className="w-full text-xs">
                                <thead className="text-muted-foreground border-b">
                                  <tr>
                                    <th className="text-left py-2.5 cursor-pointer select-none" onClick={() => sortStockHist('ts')}>
                                      {tp.colDatetime} <ArrowUpDown className="inline h-3 w-3" />{stockHistSort === 'ts' ? (stockHistDir === 'asc' ? '▲' : '▼') : ''}
                                    </th>
                                    <th className="text-left py-2.5">{tp.colKind}</th>
                                    <th className="text-right py-2.5">{tp.colDelta}</th>
                                    <th className="text-left py-2.5 cursor-pointer select-none" onClick={() => sortStockHist('payment_method')}>
                                      {tp.colPayment} <ArrowUpDown className="inline h-3 w-3" />{stockHistSort === 'payment_method' ? (stockHistDir === 'asc' ? '▲' : '▼') : ''}
                                    </th>
                                    <th className="text-right py-2.5 cursor-pointer select-none" onClick={() => sortStockHist('amount')}>
                                      {tp.colAmount} <ArrowUpDown className="inline h-3 w-3" />{stockHistSort === 'amount' ? (stockHistDir === 'asc' ? '▲' : '▼') : ''}
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {sortedStockHist.map((m, i) => (
                                    <tr key={`${m.ts}-${i}`} className="border-b border-muted/40">
                                      <td className="py-2.5 whitespace-nowrap">{fmtDate(m.ts)}</td>
                                      <td className="py-2.5">{m.kind === 'sale' ? tp.kindSale : m.kind === 'replenish' ? tp.kindReplenish : tp.kindAdjust}</td>
                                      <td className={`py-2.5 text-right tabular-nums ${m.delta < 0 ? 'text-destructive' : 'text-ok'}`}>{m.delta > 0 ? `+${m.delta}` : m.delta}</td>
                                      <td className="py-2.5">{m.payment_method === 'cash' ? tp.payCash : m.payment_method === 'qr' ? tp.payQr : m.payment_method === 'token' ? tp.payToken : m.payment_method === 'mission' ? tp.payMission : (m.payment_method ?? '—')}</td>
                                      <td className="py-2.5 text-right tabular-nums">{m.amount != null ? (m.currency === 'usd' ? fmtUsdCents(m.amount_minor ?? 0) : fmtYen(m.amount)) : '—'}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                            {stockHistLoaded && stockHistTotal > STOCK_PAGE && (
                              <div className="flex items-center justify-between gap-3 pt-3 text-xs text-muted-foreground">
                                <span className="tabular-nums">
                                  {(stockHistPage * STOCK_PAGE + 1).toLocaleString('ja-JP')}–{Math.min((stockHistPage + 1) * STOCK_PAGE, stockHistTotal).toLocaleString('ja-JP')} / {stockHistTotal.toLocaleString('ja-JP')}
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    className="rounded-md border px-3 py-1.5 hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent"
                                    disabled={stockHistLoading || stockHistPage === 0}
                                    onClick={() => gotoStockHistPage(stockHistPage - 1)}
                                  >‹</button>
                                  <span className="tabular-nums">{stockHistPage + 1} / {stockHistPageCount}</span>
                                  <button
                                    type="button"
                                    className="rounded-md border px-3 py-1.5 hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent"
                                    disabled={stockHistLoading || stockHistPage + 1 >= stockHistPageCount}
                                    onClick={() => gotoStockHistPage(stockHistPage + 1)}
                                  >›</button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
              {/* S426: 台の画面に残りの数を出す */}
              {machine && !machineMissing && (
                <div className="mt-4">
                  <RemainEditor
                    deviceId={params.id}
                    readOnly={tokenStore.getUser()?.role === 'lv4_viewer'}
                    remaining={machine.remaining_balls}
                    lowThreshold={machine.low_stock_threshold}
                    freeMode={!!machine.free_mode}
                  />
                </div>
              )}
            </TabsContent>

            <TabsContent value="sales">
              <Card>
                <CardHeader>
                  <CardTitle>{tp.salesTitle}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {salesLoading && !salesSummary ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground py-6"><Loader2 className="h-4 w-4 animate-spin" />{tp.loadingDots}</div>
                  ) : !salesSummary ? (
                    <div className="text-sm text-muted-foreground py-6">{tp.noSalesData}</div>
                  ) : (
                    <>
                      {/* 本日 */}
                      <div>
                        <div className="text-xs font-medium text-muted-foreground mb-2">{tp.today}</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="rounded-[10px] border p-4">
                            <div className="text-xs text-muted-foreground mb-1 inline-flex items-center gap-1">{tp.playsMedal}</div>
                            <div className="text-xl font-bold tabular-nums"><Flow text={salesSummary.today.medal_count.toLocaleString('ja-JP')} /><span className="text-base font-medium ml-1">{tp.timesUnit}</span></div>
                          </div>
                          <div className="rounded-[10px] border p-4">
                            <div className="text-xs text-muted-foreground mb-1">{tp.sales}</div>
                            {usIds.has(detail.customer_id) ? (
                              <>
                                {/* S409d: 米国の台はドルで（現金は無い）。前の顧客の円の売上があるときだけ小さく円 */}
                                <div className="text-xl font-bold tabular-nums"><Flow text={fmtUsdCents(salesSummary.today.qr_usd_minor ?? 0)} /></div>
                                <div className="mt-1 space-y-0.5 text-xs">
                                  <div className="flex justify-between"><span className="text-muted-foreground">{tp.cashless}</span><span className="tabular-nums">{fmtUsdCents(salesSummary.today.qr_usd_minor ?? 0)}</span></div>
                                  {salesSummary.today.total_yen > 0 && (
                                    <div className="flex justify-between"><span className="text-muted-foreground">{tp.yenLine}</span><span className="tabular-nums">{fmtYen(salesSummary.today.total_yen)}</span></div>
                                  )}
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="text-xl font-bold tabular-nums"><Flow text={fmtYen(salesSummary.today.total_yen)} /></div>
                                <div className="mt-1 space-y-0.5 text-xs">
                                  <div className="flex justify-between"><span className="text-muted-foreground">{tp.cash}</span><span className="tabular-nums">{fmtYen(salesSummary.today.cash_yen)}</span></div>
                                  <div className="flex justify-between"><span className="text-muted-foreground">{tp.cashless}</span><span className="tabular-nums">{fmtYen(salesSummary.today.qr_yen)}</span></div>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      {/* 累計 */}
                      <div>
                        <div className="text-xs font-medium text-muted-foreground mb-2">{tp.cumulative}</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="rounded-[10px] border p-4">
                            <div className="text-xs text-muted-foreground mb-1 inline-flex items-center gap-1">{tp.cumulativePlays}</div>
                            <div className="text-xl font-bold tabular-nums"><Flow text={salesSummary.cumulative.medal_count.toLocaleString('ja-JP')} /><span className="text-base font-medium ml-1">{tp.timesUnit}</span></div>
                          </div>
                          <div className="rounded-[10px] border p-4">
                            <div className="text-xs text-muted-foreground mb-1">{tp.cumulativeSales}</div>
                            {usIds.has(detail.customer_id) ? (
                              <>
                                {/* S409d: 米国の台はドルで（現金は無い）。前の顧客の円の売上があるときだけ小さく円 */}
                                <div className="text-xl font-bold tabular-nums"><Flow text={fmtUsdCents(salesSummary.cumulative.qr_usd_minor ?? 0)} /></div>
                                <div className="mt-1 space-y-0.5 text-xs">
                                  <div className="flex justify-between"><span className="text-muted-foreground">{tp.cashless}</span><span className="tabular-nums">{fmtUsdCents(salesSummary.cumulative.qr_usd_minor ?? 0)}</span></div>
                                  {salesSummary.cumulative.total_yen > 0 && (
                                    <div className="flex justify-between"><span className="text-muted-foreground">{tp.yenLine}</span><span className="tabular-nums">{fmtYen(salesSummary.cumulative.total_yen)}</span></div>
                                  )}
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="text-xl font-bold tabular-nums"><Flow text={fmtYen(salesSummary.cumulative.total_yen)} /></div>
                                <div className="mt-1 space-y-0.5 text-xs">
                                  <div className="flex justify-between"><span className="text-muted-foreground">{tp.cash}</span><span className="tabular-nums">{fmtYen(salesSummary.cumulative.cash_yen)}</span></div>
                                  <div className="flex justify-between"><span className="text-muted-foreground">{tp.cashless}</span><span className="tabular-nums">{fmtYen(salesSummary.cumulative.qr_yen)}</span></div>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      {/* 現金投入内訳 */}
                      {salesRow && !(usIds.has(detail.customer_id) && !salesRow.cash_total) && (
                        <div className="rounded-[10px] border p-4">
                          <div className="text-xs text-muted-foreground mb-2">{tp.cashBreakdown}</div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                            <div><div className="text-xs text-muted-foreground">{tp.yen100In}</div><div className="tabular-nums font-medium">{salesRow.yen100_count.toLocaleString()}{tp.coinsUnit} <span className="text-xs text-muted-foreground">/ {fmtYen(salesRow.yen100_sum)}</span></div></div>
                            <div><div className="text-xs text-muted-foreground">{tp.yen500In}</div><div className="tabular-nums font-medium">{salesRow.yen500_count.toLocaleString()}{tp.coinsUnit} <span className="text-xs text-muted-foreground">/ {fmtYen(salesRow.yen500_sum)}</span></div></div>
                            <div><div className="text-xs text-muted-foreground">{tp.cashTotal}</div><div className="tabular-nums font-medium">{fmtYen(salesRow.cash_total)}</div></div>
                            <div><div className="text-xs text-muted-foreground">{tp.creditBalance}</div><div className="tabular-nums font-medium">{fmtYen(salesRow.credit_balance)}</div></div>
                          </div>
                        </div>
                      )}
                      <div className="flex justify-end">
                        <button onClick={() => void loadSales()} className="shrink-0 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground rounded px-2 py-1 hover:bg-accent border"><RefreshCcw className="h-3.5 w-3.5" />{tp.refresh}</button>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            </TabsContent>


          </Tabs>
        </div>
      </div>

      {videoOpen && detail.current_program_video_url && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setVideoOpen(false)}
        >
          <button
            type="button"
            onClick={() => setVideoOpen(false)}
            aria-label={tp.close}
            className="absolute top-4 right-4 text-white/90 hover:text-white"
          >
            <X className="h-7 w-7" />
          </button>
          <video
            src={detail.current_program_video_url}
            controls
            autoPlay
            playsInline
            className="object-contain rounded bg-black"
            style={{ maxWidth: '95vw', maxHeight: '85vh' }}
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      <LiveControlSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        scope={{ device_ids: [detail.id], label: detail.name }}
      />
    </AppShell>
  );
}



/** 現在の再生サムネ: 現在の番組の先頭素材サムネ(動画の先頭フレーム)。無ければ(USB等/取得失敗)再生アイコン。 */
function CurrentThumb({ src }: { src?: string | null }) {
  const tp = usePageT(deviceDetailDict);
  const [err, setErr] = useState(false);
  if (!src || err) return <PlayCircle className="h-10 w-10 text-primary shrink-0" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={tp.thumbAlt}
      onError={() => setErr(true)}
      className="aspect-[4/5] w-20 shrink-0 min-[360px]:w-24 rounded-lg border border-border/50 bg-black object-cover sm:w-32"
    />
  );
}

function formatBytes(bytes?: number | null): string {
  if (bytes == null || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function RemoteSliderRow({
  icon,
  label,
  value,
  saving,
  onCommit,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  saving: boolean;
  onCommit: (value: number) => void;
}) {
  const [local, setLocal] = useState(value);
  const [dragging, setDragging] = useState(false);

  // 親の値が更新されたら（送信成功後など）、ドラッグ中でなければ追従
  useEffect(() => {
    if (!dragging) setLocal(value);
  }, [value, dragging]);

  const commit = () => {
    setDragging(false);
    if (local !== value) onCommit(local);
  };

  return (
    <label className="flex items-center gap-4">
      <span className="text-muted-foreground" title={label}>{icon}</span>
      <span className="sr-only">{label}</span>
        <input
          type="range"
          min={0}
          max={100}
          value={local}
          disabled={saving}
          onChange={(e) => { setDragging(true); setLocal(Number(e.target.value)); }}
          onPointerUp={commit}
          onTouchEnd={commit}
          onMouseUp={commit}
          onKeyUp={commit}
          className="min-w-0 flex-1 cursor-pointer accent-foreground disabled:opacity-50"
        />
      <span className="w-12 shrink-0 text-right text-[15px] font-bold tabular-nums">{saving ? <Loader2 className="ml-auto h-4 w-4 animate-spin" /> : local}</span>
    </label>
  );
}


function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0">
        <span className={`mt-1 block whitespace-nowrap text-[clamp(17px,5vw,22px)] font-bold leading-tight tabular-nums ${tone ?? ''}`}>{value}</span>
        {sub && <span className="mt-1 block text-xs text-muted-foreground">{sub}</span>}
      </dd>
    </div>
  );
}

/** メダルの台は枚数、米国の台はドル、ほかは円を大きく出す */
function SalesStat({ label, b, usd, medal }: {
  label: string;
  b?: { cash_yen: number; qr_yen: number; total_yen: number; medal_count: number; qr_usd_minor?: number };
  usd: boolean; medal: boolean;
}) {
  const tp = usePageT(deviceDetailDict);
  if (!b) return <Stat label={label} value="—" />;
  const medals = tp.medalCount(b.medal_count.toLocaleString('ja-JP'));
  if (usd) {
    return <Stat label={label} value={<Flow text={fmtUsdCents(b.qr_usd_minor ?? 0)} />} sub={b.total_yen > 0 ? `${tp.yenLine} ${fmtYen(b.total_yen)}` : null} />;
  }
  if (medal) return <Stat label={label} value={<Flow text={medals} />} sub={b.total_yen > 0 ? fmtYen(b.total_yen) : null} />;
  return (
    <Stat
      label={label}
      value={<Flow text={fmtYen(b.total_yen)} />}
      sub={(
        <span className="flex flex-wrap gap-x-3">
          <span>{tp.cash} {fmtYen(b.cash_yen)}</span>
          <span>{tp.cashless} {fmtYen(b.qr_yen)}</span>
          {b.medal_count > 0 && <span>{tp.medal} {medals}</span>}
        </span>
      )}
    />
  );
}

function Fold({ icon, title, danger = false, children }: { icon: React.ReactNode; title: string; danger?: boolean; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary className={`flex min-h-[54px] cursor-pointer list-none items-center gap-3 px-5 text-sm font-bold hover:bg-accent sm:px-6 [&::-webkit-details-marker]:hidden [&>svg]:h-[18px] [&>svg]:w-[18px] [&>svg]:shrink-0 ${danger ? 'text-destructive' : ''}`}>
        {icon}
        <span className="flex-1">{title}</span>
        <ChevronDown className="text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-3 px-5 pb-6 pt-1 sm:px-6">{children}</div>
    </details>
  );
}
