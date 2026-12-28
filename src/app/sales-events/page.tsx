'use client';

import { Fragment, useState, useMemo, useEffect, useCallback } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { LoadFailed } from '@/components/domain/load-failed';
import { PayoutNotice } from '@/components/domain/payout-notice';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DayBars } from '@/app/_components/day-bars';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { tokenStore } from '@/lib/token-store';
import { AlertTriangle, ChevronLeft, ChevronRight, Ellipsis, FileChartColumn, FileText, Loader2, Search, SlidersHorizontal, Trash2 } from 'lucide-react';
import { fmtYen, fmtDate } from '@/lib/format';
import { fmtUsdCents, useUsCustomers } from '@/lib/market';
import type { SalesEvent, SalesStat } from '@/types/domain';
import { usePageT } from '@/i18n/usePageT';
import { salesEventsDict } from '@/i18n/ns/salesEvents';
import { tr } from '@/i18n/tr';

interface CustomerLite { id: string; name: string }
interface DeviceLite { id: string; name: string; customer_id?: string }
interface StoreLite { id: string; name: string; customer_id?: string }
interface GroupLite { id: string; name: string; customer_id?: string }

// 明細書・レポートの日付（2027-01-31 → 2027年1月31日 ／ Jan 31, 2027）
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function dayLabel(v: string, lang: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || '');
  if (!m) return v;
  const y = +m[1], mo = +m[2], d = +m[3];
  return lang === 'ja' ? tr('{0}年{1}月{2}日', y, mo, d) : `${MONTHS_EN[mo - 1]} ${d}, ${y}`;
}

interface SummaryBucket {
  cash_yen: number;
  qr_yen: number;
  total_yen: number;
  medal_count: number;
  qr_usd_minor?: number;  // S409d: ドル（米国の台・セント）
}
interface SummaryResp {
  today: SummaryBucket;
  cumulative: SummaryBucket;
}
interface DeviceCashRow {
  device_id: string;
  device_name: string;
  customer_name: string;
  yen100_count: number;
  yen100_sum: number;
  yen500_count: number;
  yen500_sum: number;
  other_sum: number;
  cash_total: number;
  drawn_total: number;
  credit_balance: number;
  qr_total?: number;      // S224: キャッシュレス(QR)売上
  total_sales?: number;   // S224: 累計売上(現金+キャッシュレス)
  medal_count?: number;   // 端末別 メダル(token)投入数
  qr_usd_minor?: number;  // S409d: ドル（米国の台・セント）
}
interface ListResp {
  items: SalesEvent[];
  total: number;
  offset: number;
  limit: number;
  undispensed_count?: number;   // ★P1: 未排出(課金済み・排出なし)の総件数(ページング非依存)
  undispensed_yen?: number;     // ★P1: 未排出の総額
  undispensed_usd_minor?: number;  // S409d: 未排出のドル（セント）
}

const PAGE_SIZE = 200;

const KIND_VALUES = ['all', 'qr', 'cash', 'token'] as const;
// storegroup2: QRのPSP絞り込み候補。'all'=全PSP。
const PROVIDER_VALUES = ['all', 'veritrans', 'paypay', 'stripe', 'paypal', 'square'] as const;

type SalesT = (typeof salesEventsDict)['ja'] | (typeof salesEventsDict)['en'];

// storegroup2: QRのPSP種別ラベル。QR以外(cash/token)や未設定は空文字を返す。
function providerLabelOf(p: string | null | undefined, t: SalesT): string {
  switch ((p || '').toLowerCase()) {
    case 'veritrans': return t.provVeritrans;
    case 'paypay': return t.provPaypay;
    case 'paypal': return t.provPaypal;
    case 'stripe': return t.provStripe;
    case 'square': return t.provSquare;
    default: return '';
  }
}

const EMPTY_BUCKET: SummaryBucket = { cash_yen: 0, qr_yen: 0, total_yen: 0, medal_count: 0, qr_usd_minor: 0 };

/** S409d: 1行の金額。ドルの行はセントから $ で出す。 */
function eventAmount(e: SalesEvent): string {
  return e.currency === 'usd' ? fmtUsdCents(e.amount_minor ?? 0) : fmtYen(e.amount_yen ?? 0);
}

function KindBadge({ e }: { e: SalesEvent }) {
  const t = usePageT(salesEventsDict);
  if (e.is_undispensed) {
    return <span className="font-bold text-destructive">{t.undispensed}</span>;
  }
  if (e.kind === 'qr') {
    const prov = providerLabelOf(e.payment_provider, t);  // storegroup2: 「QR決済 (PayPal)」等
    return <span>{prov || t.kindQr}</span>;
  }
  if (e.kind === 'cash') return <span>{t.kindCash}</span>;
  return <span>{t.kindToken}</span>;
}

/** JSTの暦日(YYYY-MM-DD)を、その日の0:00 JST = UTC ISO文字列に変換 */
function jstDateToUtcStart(dateStr: string): string | null {
  if (!dateStr) return null;
  // dateStr は "2026-06-21" 形式。JST 0:00 = 前日15:00 UTC
  const d = new Date(`${dateStr}T00:00:00+09:00`);
  if (isNaN(d.getTime())) return null;
  return d.toISOString();
}
/** JSTの暦日を、その日の終わり(翌日0:00 JST)のUTC ISO文字列に変換（<= 境界用） */
function jstDateToUtcEnd(dateStr: string): string | null {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T00:00:00+09:00`);
  if (isNaN(d.getTime())) return null;
  d.setDate(d.getDate() + 1); // 翌日0:00 JST
  return d.toISOString();
}

/** 日本の今日（2027-01-15） */
const todayJst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

function DayInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Input type="date" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="w-[168px] max-sm:w-auto max-sm:min-w-0 max-sm:flex-1 max-sm:px-2" />
  );
}

function Big({ label, value, on, onClick }: { label: string; value: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`min-w-0 border-b-[2.5px] pb-2.5 text-left transition-colors sm:shrink-0 ${on ? 'border-primary' : 'border-transparent hover:border-foreground/20'}`}>
      <span className="block text-xs text-muted-foreground">{label}</span>
      <span className="mt-1 block whitespace-nowrap text-[clamp(18px,5.4vw,28px)] font-bold leading-tight tabular-nums">{value}</span>
    </button>
  );
}

function Small({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-[15px] font-bold tabular-nums">{value}</dd>
    </div>
  );
}

function PaymentId({ e, link }: { e: SalesEvent; link: boolean }) {
  if (!link || !e.order_id) return <>{e.payment_id}</>;
  return <a href={`/orders?q=${encodeURIComponent(e.order_id)}`} className="underline underline-offset-2 hover:text-foreground">{e.payment_id}</a>;
}

export default function SalesEventsPage() {
  const t = usePageT(salesEventsDict);
  const kindLabelOf = (v: string) => (v === 'all' ? t.kindAll : v === 'qr' ? t.kindQr : v === 'cash' ? t.kindCash : v === 'token' ? t.kindToken : v);
  const [events, setEvents] = useState<SalesEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [customers, setCustomers] = useState<CustomerLite[]>([]);
  const [devices, setDevices] = useState<DeviceLite[]>([]);
  const [stores, setStores] = useState<StoreLite[]>([]);
  const [groups, setGroups] = useState<GroupLite[]>([]);
  const [summary, setSummary] = useState<SummaryResp>({ today: EMPTY_BUCKET, cumulative: EMPTY_BUCKET });
  const [byDevice, setByDevice] = useState<DeviceCashRow[]>([]);  // S213: 端末別現金内訳
  const [view, setView] = useState<'list' | 'machines'>('list');
  const [sumFailed, setSumFailed] = useState(false);
  const [devFailed, setDevFailed] = useState(false);
  const [listFailed, setListFailed] = useState(false);
  const [metric, setMetric] = useState<'yen' | 'medal'>('yen');
  const [filterOpen, setFilterOpen] = useState(false);  // スマホの絞り込み
  const [undispensed, setUndispensed] = useState<{ count: number; yen: number; usd?: number }>({ count: 0, yen: 0 });  // ★P1: 未排出アラート
  const [onlyUndispensed, setOnlyUndispensed] = useState(false);  // ★rankSR1: 未排出のみ表示(バナークリック)
  // S262f: ホームの「排出を確認してほしい注文」から ?undispensed=1 で来たら、未排出だけを表示
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get('undispensed') === '1') setOnlyUndispensed(true);
      // S400: 通知の「注文を確認する」から来たら、その顧客の分だけに絞る
      const cid = q.get('customer_id');
      if (cid) setCustomerFilter(cid);
    } catch { /* noop */ }
  }, []);
  const [refreshTick, setRefreshTick] = useState(0);              // ★rankSR1: 対応済み後の再取得トリガ
  const [resolving, setResolving] = useState<string | null>(null); // ★rankSR1: 対応中の注文ID

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [providerFilter, setProviderFilter] = useState('all');  // storegroup2: QRのPSP絞り込み
  const [customerFilter, setCustomerFilter] = useState('all');
  const [deviceFilter, setDeviceFilter] = useState('all');
  const [storeFilter, setStoreFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(0);
  const isSuper = tokenStore.getUser()?.role === 'lv1_super';  // 顧客ロールでは顧客プルダウン非表示

  // S230: 検索ボックスにマシン番号/端末名を入れたら、それをサーバー側の端末フィルタに解決する。
  // これで「一覧・上部の4カード・端末別内訳」がすべて同じ端末で集計され、件数の食い違いが消える。
  const searchedDevice = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return null;
    const exact = devices.find((d) => (d.name ?? '').toLowerCase() === s);
    if (exact) return exact;
    const hits = devices.filter(
      (d) => (d.name ?? '').toLowerCase().includes(s) || (d.id ?? '').toLowerCase().includes(s),
    );
    return hits.length === 1 ? hits[0] : null;  // 一意に決まる時だけ端末スコープにする
  }, [search, devices]);
  // ドロップダウンが優先。未指定なら検索で解決した端末を使う。
  const effectiveDeviceId = deviceFilter !== 'all' ? deviceFilter : (searchedDevice?.id ?? null);
  const deviceScoped = !!effectiveDeviceId;
  const scopedDeviceName =
    deviceFilter !== 'all'
      ? (devices.find((d) => d.id === deviceFilter)?.name ?? deviceFilter)
      : (searchedDevice?.name ?? '');
  // 検索が端末に解決しなかった語（顧客名・決済ID等）だけ、クライアント側で現ページを絞り込む。
  const clientFilterActive = !!search && !searchedDevice;
  // S409d: 米国の顧客（または米国の顧客の台）だけを見ているときは、売上をドルで出す。混ざるときは円の下に小さくドル。
  const usc = useUsCustomers();
  const usOnly = useMemo(() => {
    if (!usc.ready || usc.failed) return false;
    if (!isSuper) return usc.ids.size > 0;
    if (customerFilter !== 'all') return usc.ids.has(customerFilter);
    if (effectiveDeviceId) {
      const cid = devices.find((d) => d.id === effectiveDeviceId)?.customer_id;
      return !!cid && usc.ids.has(cid);
    }
    if (storeFilter !== 'all') {
      const cid = stores.find((s) => s.id === storeFilter)?.customer_id;
      return !!cid && usc.ids.has(cid);
    }
    if (groupFilter !== 'all') {
      const cid = groups.find((g) => g.id === groupFilter)?.customer_id;
      return !!cid && usc.ids.has(cid);
    }
    return false;
  }, [usc, isSuper, customerFilter, effectiveDeviceId, devices, storeFilter, stores, groupFilter, groups]);

  // ── 売上リセット（運営 lv1_super 専用・破壊的）──
  type ResetResult = { deleted_draws: number; deleted_orders: number; deleted_coin_events: number; machines_reset: number };
  const [resetOpen, setResetOpen] = useState(false);
  const [resetCustomer, setResetCustomer] = useState('');
  const [resetDevice, setResetDevice] = useState('all');
  const [resetConfirm, setResetConfirm] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetResult, setResetResult] = useState<ResetResult | null>(null);

  const resetCustomerName = customers.find((c) => c.id === resetCustomer)?.name ?? '';
  const resetConfirmOk = !!resetCustomer && (resetConfirm === resetCustomerName || resetConfirm === 'RESET');

  const doReset = async () => {
    if (!resetConfirmOk) return;
    setResetting(true);
    setResetError(null);
    try {
      const res = await api.post<ResetResult>('/sales/reset', {
        customer_id: resetCustomer,
        device_id: resetDevice === 'all' ? null : resetDevice,
        confirm: resetConfirm,
      });
      setResetResult(res);
    } catch (e) {
      setResetError(e instanceof Error ? e.message : String(e));
    } finally {
      setResetting(false);
    }
  };

  const openReset = () => {
    setResetCustomer(customerFilter !== 'all' ? customerFilter : '');
    setResetDevice('all');
    setResetConfirm('');
    setResetError(null);
    setResetResult(null);
    setResetOpen(true);
  };

  // フィルタ → クエリ文字列（summary と list で共通）
  const buildParams = useCallback((includePaging: boolean): string => {
    const p = new URLSearchParams();
    if (kindFilter !== 'all') p.set('payment_method', kindFilter);
    if (providerFilter !== 'all') p.set('provider', providerFilter);  // storegroup2
    if (customerFilter !== 'all') p.set('customer_id', customerFilter);
    if (effectiveDeviceId) p.set('device_id', effectiveDeviceId);
    if (storeFilter !== 'all') p.set('store_id', storeFilter);
    if (groupFilter !== 'all') p.set('group_id', groupFilter);
    const fromUtc = jstDateToUtcStart(dateFrom);
    const toUtc = jstDateToUtcEnd(dateTo);
    if (fromUtc) p.set('date_from', fromUtc);
    if (toUtc) p.set('date_to', toUtc);
    // ★rankUD1: 未排出バナーON時はサーバー側で未排出だけに絞る。
    //   これで該当行が常に先頭ページに来る（従来は全イベントの時系列に埋もれ3〜4ページ目に出ていた）。
    if (onlyUndispensed) p.set('undispensed_only', '1');
    if (includePaging) {
      p.set('limit', String(PAGE_SIZE));
      p.set('offset', String(page * PAGE_SIZE));
    }
    return p.toString();
  }, [kindFilter, providerFilter, customerFilter, storeFilter, groupFilter, deviceFilter, effectiveDeviceId, dateFrom, dateTo, page, onlyUndispensed]);

  // 初回：顧客・端末リスト
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [cu, dv, st, gr] = await Promise.all([
          api.get<{ items?: CustomerLite[] } | CustomerLite[]>('/customers?limit=200').catch(() => []),
          api.get<{ items?: DeviceLite[] } | DeviceLite[]>('/devices?limit=200').catch(() => []),
          api.get<{ items?: StoreLite[] } | StoreLite[]>('/stores?limit=200').catch(() => []),
          api.get<{ items?: GroupLite[] } | GroupLite[]>('/device-groups?limit=200').catch(() => []),
        ]);
        if (cancelled) return;
        setCustomers(Array.isArray(cu) ? cu : (cu.items ?? []));
        setDevices(Array.isArray(dv) ? dv : (dv.items ?? []));
        setStores(Array.isArray(st) ? st : (st.items ?? []));
        setGroups(Array.isArray(gr) ? gr : (gr.items ?? []));
      } catch (e) {
        console.error('[sales-events] meta fetch failed:', e);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // summary（カード用）：フィルタ変更で再フェッチ。ページングは無関係
  const summaryParams = useMemo(() => {
    const p = new URLSearchParams();
    if (kindFilter !== 'all') p.set('payment_method', kindFilter);
    if (customerFilter !== 'all') p.set('customer_id', customerFilter);
    if (effectiveDeviceId) p.set('device_id', effectiveDeviceId);
    if (storeFilter !== 'all') p.set('store_id', storeFilter);
    if (groupFilter !== 'all') p.set('group_id', groupFilter);
    const fromUtc = jstDateToUtcStart(dateFrom);
    const toUtc = jstDateToUtcEnd(dateTo);
    if (fromUtc) p.set('date_from', fromUtc);
    if (toUtc) p.set('date_to', toUtc);
    return p.toString();
  }, [kindFilter, customerFilter, storeFilter, groupFilter, deviceFilter, effectiveDeviceId, dateFrom, dateTo]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // payment_method は summary が受け取らない設計のため除外して送る
        const sp = new URLSearchParams(summaryParams);
        sp.delete('payment_method');
        const sumQs = sp.toString() ? `?${sp.toString()}` : '';
        const sum = await api.get<SummaryResp>(`/sales-events/summary${sumQs}`);
        if (!cancelled) { setSummary(sum); setSumFailed(false); }
      } catch (e) {
        console.error('[sales-events] summary fetch failed:', e);
        if (!cancelled) setSumFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [summaryParams]);

  // 日ごとの棒。期間を決めていないときは直近30日
  const [days, setDays] = useState<SalesStat[] | null>(null);
  useEffect(() => {
    let alive = true;
    const sp = new URLSearchParams(summaryParams);
    sp.delete('payment_method'); sp.delete('date_from'); sp.delete('date_to');
    if (dateFrom || dateTo) {
      if (dateFrom) sp.set('from_date', dateFrom);
      if (dateTo) sp.set('to_date', dateTo);
      if (!dateFrom) sp.set('days', '30');
    } else sp.set('days', '30');
    api.get<SalesStat[]>(`/stats/sales?${sp.toString()}`)
      .then((r) => { if (alive) setDays(Array.isArray(r) ? r : null); })
      .catch(() => { if (alive) setDays(null); });
    return () => { alive = false; };
  }, [summaryParams, dateFrom, dateTo]);

  // S213: 端末別 現金内訳。summary と同じフィルタで再フェッチ。
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const sp = new URLSearchParams(summaryParams);
        sp.delete('payment_method');
        const qs = sp.toString() ? `?${sp.toString()}` : '';
        const rows = await api.get<DeviceCashRow[]>(`/sales-events/by-device${qs}`);
        if (!cancelled) { setByDevice(Array.isArray(rows) ? rows : []); setDevFailed(false); }
      } catch (e) {
        console.error('[sales-events] by-device fetch failed:', e);
        if (!cancelled) { setByDevice([]); setDevFailed(true); }
      }
    })();
    return () => { cancelled = true; };
  }, [summaryParams]);

  // list（テーブル用）：フィルタ or ページ変更で再フェッチ
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setRefreshing(true);
      try {
        const qs = buildParams(true);
        const resp = await api.get<ListResp | SalesEvent[]>(`/sales-events?${qs}`);
        if (cancelled) return;
        setListFailed(false);
        // ★rankUD1: 未排出(課金済み・排出なし)は運営(lv1_super)のみに表示。
        //   顧客(lv1_super以外)には is_undispensed を落とし、バナー/バッジ/対応ボタンを一切出さない(通常売上として表示)。
        const _hideUndisp = (list: SalesEvent[]) => isSuper ? list : list.map((e) => ({ ...e, is_undispensed: false }));
        if (Array.isArray(resp)) {
          setEvents(_hideUndisp(resp));
          setTotal(resp.length);
          setUndispensed({ count: 0, yen: 0 });
        } else {
          setEvents(_hideUndisp(resp.items ?? []));
          setTotal(resp.total ?? (resp.items?.length ?? 0));
          setUndispensed(isSuper ? { count: resp.undispensed_count ?? 0, yen: resp.undispensed_yen ?? 0, usd: resp.undispensed_usd_minor ?? 0 } : { count: 0, yen: 0 });
        }
      } catch (e) {
        console.error('[sales-events] list fetch failed:', e);
        if (!cancelled) setListFailed(true);
      } finally {
        if (!cancelled) { setLoading(false); setRefreshing(false); }
      }
    })();
    return () => { cancelled = true; };
  }, [buildParams, refreshTick, isSuper]);

  // ★rankSR1: 未排出(課金済み・排出なし)を「対応済み」にする(会計影響なし・アラートから消すだけ)。
  async function handleResolve(orderId: string) {
    setResolving(orderId);
    try {
      await api.post(`/orders/${orderId}/resolve-dispense`);
      setRefreshTick((t) => t + 1);  // 一覧＋バナー件数を再取得
    } catch (e) {
      const msg = e instanceof ApiError ? (e.problem?.detail || e.problem?.title || e.message) : String(e);
      window.alert(t.resolveFailed(msg));
    } finally {
      setResolving(null);
    }
  }

  // フィルタを変えたら1ページ目へ戻す（★rankUD1: 未排出バナーのON/OFFでも先頭ページへ）
  useEffect(() => { setPage(0); }, [kindFilter, providerFilter, customerFilter, storeFilter, groupFilter, deviceFilter, effectiveDeviceId, dateFrom, dateTo, onlyUndispensed]);

  // 検索が端末に解決した場合はサーバー側で既に絞り込み済み。それ以外の語だけクライアント絞り込み。
  const visible = useMemo(() => {
    let list = events;
    if (clientFilterActive) {
      const s = search.toLowerCase();
      list = list.filter((e) =>
        e.device_name.toLowerCase().includes(s) ||
        e.customer_name.toLowerCase().includes(s) ||
        (e.group_names ?? []).some((g) => g.toLowerCase().includes(s)) ||
        (e.payment_id ?? '').toLowerCase().includes(s)
      );
    }
    if (onlyUndispensed) list = list.filter((e) => e.is_undispensed);  // ★rankSR1: 未排出のみ
    return list;
  }, [events, search, clientFilterActive, onlyUndispensed]);

  // S229: 検索ボックスは端末別 売上内訳も同じ語で絞り込む（端末名 / 端末ID / 顧客名）。
  const visibleByDevice = useMemo(() => {
    if (!clientFilterActive) return byDevice;
    const s = search.toLowerCase();
    return byDevice.filter((r) =>
      (r.device_name ?? '').toLowerCase().includes(s) ||
      (r.device_id ?? '').toLowerCase().includes(s) ||
      (r.customer_name ?? '').toLowerCase().includes(s)
    );
  }, [byDevice, search, clientFilterActive]);

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = Math.min((page + 1) * PAGE_SIZE, total);

  const generateReport = useCallback(async () => {
    let daily: Array<{ date: string; qr_revenue_yen: number; cash_revenue_yen: number; revenue_yen: number; medal_count: number; qr_revenue_usd_minor?: number }> = [];
    let days = 365;
    if (dateFrom && dateTo) {
      const d1 = new Date(dateFrom).getTime();
      const d2 = new Date(dateTo).getTime();
      if (!isNaN(d1) && !isNaN(d2) && d2 >= d1) days = Math.min(365, Math.max(1, Math.round((d2 - d1) / 86400000) + 1));
    }
    try {
      const sp = new URLSearchParams();
      if (customerFilter !== 'all') sp.set('customer_id', customerFilter);
      sp.set('days', String(days));
      if (dateFrom) sp.set('from_date', dateFrom);  // S312: 日別を指定期間どおりに（JST暦日）
      if (dateTo) sp.set('to_date', dateTo);
      const r = await api.get<typeof daily>(`/stats/sales?${sp.toString()}`);
      daily = Array.isArray(r) ? r : [];
    } catch (e) {
      console.error('[report] stats/sales failed:', e);
    }

    // S311: 絞り込み（店舗／グループ／マシン／決済種別／PSP）があるときだけ、その合成条件1つ分の日別を追加取得。
    //   顧客全体の日別（上）はそのまま。期間(days)も同じにして上下を比較できるようにする。
    const hasNarrow = storeFilter !== 'all' || groupFilter !== 'all' || !!effectiveDeviceId || kindFilter !== 'all' || providerFilter !== 'all';
    let dailyNarrow: typeof daily = [];
    if (hasNarrow) {
      try {
        const sp = new URLSearchParams();
        if (customerFilter !== 'all') sp.set('customer_id', customerFilter);
        sp.set('days', String(days));
        if (dateFrom) sp.set('from_date', dateFrom);  // S312: 日別を指定期間どおりに（JST暦日）
        if (dateTo) sp.set('to_date', dateTo);
        if (storeFilter !== 'all') sp.set('store_id', storeFilter);
        if (groupFilter !== 'all') sp.set('group_id', groupFilter);
        if (effectiveDeviceId) sp.set('device_id', effectiveDeviceId);
        if (kindFilter !== 'all') sp.set('payment_method', kindFilter);
        if (providerFilter !== 'all') sp.set('provider', providerFilter);
        const r = await api.get<typeof daily>(`/stats/sales?${sp.toString()}`);
        dailyNarrow = Array.isArray(r) ? r : [];
      } catch (e) {
        console.error('[report] stats/sales (narrow) failed:', e);
      }
    }

    // S409d: 日別は売上のあった日だけ（円・ドル・メダルのどれかがある日）
    const hasSale = (d: (typeof daily)[number]) => (d.revenue_yen || 0) > 0 || (d.qr_revenue_usd_minor || 0) > 0 || (d.medal_count || 0) > 0;
    daily = daily.filter(hasSale);
    dailyNarrow = dailyNarrow.filter(hasSale);
    const esc = (s: string) => (s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    const custName = customerFilter === 'all' ? t.allCustomersReport : (customers.find((c) => c.id === customerFilter)?.name ?? customerFilter);
    const groupName = groupFilter === 'all' ? '' : (groups.find((g) => g.id === groupFilter)?.name ?? groupFilter);
    const storeName = storeFilter === 'all' ? '' : (stores.find((s) => s.id === storeFilter)?.name ?? storeFilter);
    const machineName = effectiveDeviceId ? (devices.find((d) => d.id === effectiveDeviceId)?.name ?? effectiveDeviceId) : '';
    const kindLabel = kindFilter === 'all' ? '' : (kindFilter === 'qr' ? t.kindQr : kindFilter === 'cash' ? t.kindCash : kindFilter === 'token' ? t.kindMedal : kindFilter);
    const periodLabel = (dateFrom || dateTo) ? t.periodRange(dateFrom ? dayLabel(dateFrom, t.htmlLang) : t.dash, dateTo ? dayLabel(dateTo, t.htmlLang) : t.dash) : t.allPeriod;
    const issued = new Date().toLocaleString(t.dateLocale, { timeZone: 'Asia/Tokyo' });
    const yen = (n: number) => '¥' + (n ?? 0).toLocaleString('ja-JP');
    const usd = (n: number) => fmtUsdCents(n ?? 0);
    const dash = '—';

    const condParts: string[] = [t.condCustomer(esc(custName))];
    if (groupName) condParts.push(t.condGroup(esc(groupName)));
    if (storeName) condParts.push(t.condStore(esc(storeName)));
    if (machineName) condParts.push(t.condMachine(esc(machineName)));
    if (kindLabel) condParts.push(t.condKind(kindLabel));
    const providerName = providerFilter === 'all' ? '' : providerLabelOf(providerFilter, t);
    if (providerName) condParts.push(t.condProvider(esc(providerName)));
    condParts.push(t.condPeriod(periodLabel));
    condParts.push(t.condIssued(issued));
    const condHtml = condParts.join('<br>');

    // S409d: ドルだけの台（米国の台）は $ で、円とドルの両方がある台は円の下にドル
    const both = (y: number, u: number) => (u > 0 ? (y > 0 ? `${yen(y)}<br>${usd(u)}` : usd(u)) : yen(y));
    const mrows = byDevice.map((r) => {
      const u = r.qr_usd_minor ?? 0;
      const tot = r.total_sales ?? (r.cash_total + (r.qr_total ?? 0));
      return `
      <tr>
        <td>${esc(r.device_name || r.device_id)}</td>
        <td class="num">${(usOnly || u > 0) && !r.cash_total ? dash : yen(r.cash_total)}</td>
        <td class="num">${usOnly ? usd(u) : both(r.qr_total ?? 0, u)}</td>
        <td class="num strong">${usOnly ? usd(u) : both(tot, u)}</td>
        <td class="num">${(r.medal_count ?? 0).toLocaleString('ja-JP')}</td>
      </tr>`;
    }).join('');
    const mtot = byDevice.reduce((a, r) => ({
      cash: a.cash + (r.cash_total || 0),
      qr: a.qr + (r.qr_total || 0),
      total: a.total + (r.total_sales ?? ((r.cash_total || 0) + (r.qr_total || 0))),
      medal: a.medal + (r.medal_count || 0),
      usd: a.usd + (r.qr_usd_minor || 0),
    }), { cash: 0, qr: 0, total: 0, medal: 0, usd: 0 });

    // S409d: サマリーの表。米国の顧客・台だけならドル、混ざるときはドルの行を足す
    const sumTable = (head: string, b: SummaryBucket, medalLabel: string) => {
      const u = b.qr_usd_minor ?? 0;
      if (usOnly) {
        return `<table>
      <tr><th colspan="2">${head}</th></tr>
      <tr><td>${t.qrSales}</td><td class="num">${usd(u)}</td></tr>
      <tr><td>${t.totalSales}</td><td class="num strong">${usd(u)}</td></tr>
    </table>`;
      }
      return `<table>
      <tr><th colspan="2">${head}</th></tr>
      <tr><td>${t.cashSales}</td><td class="num">${yen(b.cash_yen)}</td></tr>
      <tr><td>${t.qrSales}</td><td class="num">${yen(b.qr_yen)}</td></tr>
      <tr><td>${t.totalSales}</td><td class="num strong">${yen(b.total_yen)}</td></tr>
      <tr><td>${medalLabel}</td><td class="num">${(b.medal_count ?? 0).toLocaleString('ja-JP')}</td></tr>${u > 0 ? `
      <tr><td>${t.usdLine}</td><td class="num strong">${usd(u)}</td></tr>` : ''}
    </table>`;
    };
    const narrowName = [storeName, groupName, machineName, kindLabel, providerName].filter(Boolean).map((x) => esc(x)).join(' ＋ ');
    const dailyTable = (rowsSrc: typeof daily, usdOnly: boolean) => {
      const tot = rowsSrc.reduce((a, d) => ({
        qr: a.qr + (d.qr_revenue_yen || 0),
        cash: a.cash + (d.cash_revenue_yen || 0),
        rev: a.rev + (d.revenue_yen || 0),
        medal: a.medal + (d.medal_count || 0),
        usd: a.usd + (d.qr_revenue_usd_minor || 0),
      }), { qr: 0, cash: 0, rev: 0, medal: 0, usd: 0 });
      if (usdOnly) {
        // S409d: 米国の顧客・台だけ → ドルで（現金は無い）
        const rowsU = rowsSrc.filter((d) => (d.qr_revenue_usd_minor || 0) > 0).map((d) => `
      <tr>
        <td>${dayLabel(d.date, t.htmlLang)}</td>
        <td class="num">${usd(d.qr_revenue_usd_minor || 0)}</td>
        <td class="num strong">${usd(d.qr_revenue_usd_minor || 0)}</td>
      </tr>`).join('');
        return `<table>
    <thead><tr><th>${t.colDate}</th><th class="num">${t.colQrSales}</th><th class="num">${t.colTotal}</th></tr></thead>
    <tbody>
      ${rowsU || `<tr><td colspan="3" style="text-align:center;color:#999;">${t.noData}</td></tr>`}
      <tr class="total"><td>${t.totalLabel}</td><td class="num">${usd(tot.usd)}</td><td class="num">${usd(tot.usd)}</td></tr>
    </tbody>
  </table>`;
      }
      const withUsd = tot.usd > 0;  // S409d: ドルがある期間だけ「ドル売上」の列を足す
      const rows = rowsSrc.map((d) => `
      <tr>
        <td>${dayLabel(d.date, t.htmlLang)}</td>
        <td class="num">${yen(d.qr_revenue_yen)}</td>
        <td class="num">${yen(d.cash_revenue_yen)}</td>
        <td class="num strong">${yen(d.revenue_yen)}</td>
        <td class="num">${(d.medal_count ?? 0).toLocaleString('ja-JP')}</td>${withUsd ? `
        <td class="num">${(d.qr_revenue_usd_minor || 0) > 0 ? usd(d.qr_revenue_usd_minor || 0) : dash}</td>` : ''}
      </tr>`).join('');
      const cols = withUsd ? 6 : 5;
      return `<table>
    <thead><tr><th>${t.colDate}</th><th class="num">${t.colQrSales}</th><th class="num">${t.cashSales}</th><th class="num">${t.colTotal}</th><th class="num">${t.colMedalCount}</th>${withUsd ? `<th class="num">${t.colUsdSales}</th>` : ''}</tr></thead>
    <tbody>
      ${rows || `<tr><td colspan="${cols}" style="text-align:center;color:#999;">${t.noData}</td></tr>`}
      <tr class="total"><td>${t.totalLabel}</td><td class="num">${yen(tot.qr)}</td><td class="num">${yen(tot.cash)}</td><td class="num">${yen(tot.rev)}</td><td class="num">${tot.medal.toLocaleString('ja-JP')}</td>${withUsd ? `<td class="num">${usd(tot.usd)}</td>` : ''}</tr>
    </tbody>
  </table>`;
    };
    const narrowBlock = hasNarrow ? `
  <h2>${t.dailyTrendNarrow(narrowName)}</h2>
  <div class="cap">${t.dailyCaptionNarrow}</div>
  ${dailyTable(dailyNarrow, usOnly)}` : '';

    const html = `<!DOCTYPE html>
<html lang="${t.htmlLang}"><head><meta charset="utf-8"><title>${t.reportTitle}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;600;700&display=swap" rel="stylesheet">
<style>
  * { font-family: "Noto Sans JP", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif; box-sizing: border-box; }
  body { margin: 0; padding: 32px 36px; color: #1a1a1a; font-size: 12px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #c0392b; padding-bottom: 12px; margin-bottom: 20px; }
  .head .title { font-size: 20px; font-weight: 700; }
  .head .sub { font-size: 11px; color: #666; margin-top: 4px; line-height: 1.6; }
  .head .corp { text-align: right; font-size: 11px; color: #444; line-height: 1.6; }
  h2 { font-size: 13px; margin: 22px 0 8px; padding-left: 8px; border-left: 4px solid #c0392b; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
  th, td { border: 1px solid #ddd; padding: 6px 10px; text-align: left; }
  th { background: #f5f5f5; font-weight: 600; font-size: 11px; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  td.strong { font-weight: 700; }
  tr.total td { background: #fafafa; font-weight: 700; border-top: 2px solid #c0392b; }
  .sum-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .cap { font-size: 10px; color: #888; margin: 2px 0 10px; }
  .foot { margin-top: 28px; font-size: 10px; color: #999; text-align: center; border-top: 1px solid #eee; padding-top: 10px; }
  @media print { body { padding: 0; } @page { margin: 16mm; } }
</style></head>
<body>
  <div class="head">
    <div>
      <div class="title">${t.reportTitle}</div>
      <div class="sub">${condHtml}</div>
    </div>
    <div class="corp">${t.companyName}<br>${t.reportSub}</div>
  </div>

  <h2>${t.summary}</h2>
  <div class="sum-grid">
    ${sumTable(t.todayCol, summary.today, t.medalInserted)}
    ${sumTable(t.cumulativeCol, summary.cumulative, t.medalInsertedTotal)}
  </div>

  <h2>${t.machineBreakdown}</h2>
  <table>
    <thead><tr><th>${t.colMachine}</th><th class="num">${t.cashSales}</th><th class="num">${t.colQrSales}</th><th class="num">${t.colTotal}</th><th class="num">${t.colMedalCount}</th></tr></thead>
    <tbody>
      ${mrows || `<tr><td colspan="5" style="text-align:center;color:#999;">${t.noMachineData}</td></tr>`}
      <tr class="total"><td>${t.totalMachines(byDevice.length)}</td><td class="num">${usOnly ? dash : yen(mtot.cash)}</td><td class="num">${usOnly ? usd(mtot.usd) : both(mtot.qr, mtot.usd)}</td><td class="num">${usOnly ? usd(mtot.usd) : both(mtot.total, mtot.usd)}</td><td class="num">${mtot.medal.toLocaleString('ja-JP')}</td></tr>
    </tbody>
  </table>

  <h2>${hasNarrow ? t.dailyTrendAll : t.dailyTrend}</h2>
  <div class="cap">${hasNarrow ? t.dailyCaptionAll : t.dailyCaption}</div>
  ${dailyTable(daily, usOnly && (!isSuper || customerFilter !== 'all'))}
${narrowBlock}

  <div class="foot">${t.reportFoot}</div>
  <script>window.onload = function() { var r = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve(); r.then(function(){ setTimeout(function(){ window.print(); }, 300); }); };</script>
</body></html>`;

    const w = window.open('', '_blank');
    if (!w) { window.alert(t.popupBlocked); return; }
    w.document.write(html);
    w.document.close();
  }, [summary, customerFilter, customers, dateFrom, dateTo, byDevice, deviceFilter, groupFilter, storeFilter, groups, stores, devices, effectiveDeviceId, kindFilter, providerFilter, t, usOnly, isSuper]);

  type _LedgerRow = { month: string; order_count: number; gross_yen: number; after_fee_yen: number; carried_in_yen: number; running_total_yen: number; is_transfer: boolean; transfer_done: boolean; transfer_fee_yen: number; transfer_yen: number; carried_out_yen: number; pay_date: string; is_provisional: boolean; is_partial?: boolean;
    currency?: 'jpy' | 'usd'; gross_minor?: number; stripe_fee_minor?: number; our_fee_minor?: number; after_fee_minor?: number;
    carried_in_minor?: number; running_total_minor?: number; transfer_minor?: number; carried_out_minor?: number };
  type _Ledger = { customer_id: string; customer_name: string; rows: _LedgerRow[]; total_transferred_yen: number; total_scheduled_yen: number; outstanding_carry_yen: number; machines?: { device_id: string; device_name: string; qr_yen: number; qr_minor?: number }[]; is_partial?: boolean;
    currency?: 'jpy' | 'usd'; total_transferred_minor?: number; total_scheduled_minor?: number; outstanding_carry_minor?: number };

  const generatePayoutStatement = useCallback(async () => {
    let ledgers: _Ledger[] = [];
    try {
      const sp = new URLSearchParams();
      if (customerFilter !== 'all') sp.set('customer_id', customerFilter);
      if (groupFilter !== 'all') sp.set('group_id', groupFilter);
      if (storeFilter !== 'all') sp.set('store_id', storeFilter);
      if (effectiveDeviceId) sp.set('device_id', effectiveDeviceId);
      const fromUtc = jstDateToUtcStart(dateFrom);
      const toUtc = jstDateToUtcEnd(dateTo);
      if (fromUtc) sp.set('date_from', fromUtc);
      if (toUtc) sp.set('date_to', toUtc);
      const qs = sp.toString() ? `?${sp.toString()}` : '';
      ledgers = await api.get<_Ledger[]>(`/sales-events/payout-ledger${qs}`);
    } catch {
      window.alert(t.ledgerFetchFailed);
      return;
    }
    if (!ledgers || ledgers.length === 0) { window.alert(t.noSalesData); return; }
    const esc = (s: string) => (s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    const issued = new Date().toLocaleString(t.dateLocale, { timeZone: 'Asia/Tokyo' });
    const yen = (n: number) => '¥' + (n ?? 0).toLocaleString('ja-JP');
    const ymL = (v: string) => v ? t.ymLabel(v.slice(0, 4), v.slice(5, 7)) : t.dash;
    const groupName = groupFilter === 'all' ? '' : (groups.find((g) => g.id === groupFilter)?.name ?? groupFilter);
    const storeName = storeFilter === 'all' ? '' : (stores.find((s) => s.id === storeFilter)?.name ?? storeFilter);
    const machineName = effectiveDeviceId ? (devices.find((d) => d.id === effectiveDeviceId)?.name ?? effectiveDeviceId) : '';
    const periodLabel = (dateFrom || dateTo) ? t.periodRange(dateFrom ? dayLabel(dateFrom, t.htmlLang) : t.dash, dateTo ? dayLabel(dateTo, t.htmlLang) : t.dash) : t.allPeriod;
    const condParts: string[] = [];
    void groupName; // グループは振込明細に記載しない（顧客/店舗/マシンのみ）
    if (storeName) condParts.push(t.condStore(esc(storeName)));
    if (machineName) condParts.push(t.condMachine(esc(machineName)));
    condParts.push(t.condPeriod(periodLabel));
    const condLine = condParts.length ? `<div class="cond">${t.filterPrefix}${condParts.join(' ／ ')}</div>` : '';
    const _nextMonthEnd = (ym: string) => {
      if (!ym || ym.length < 7) return '';
      const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
      const py = m === 12 ? y + 1 : y, pm = m === 12 ? 1 : m + 1;
      const last = new Date(py, pm, 0).getDate();
      return `${py}-${String(pm).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
    };
    // 振込済み合計/繰越残高は「顧客スコープ」時のみ表示（グループ/店舗/マシン絞込や顧客未指定では過去別顧客ぶん累積を出さない）
    const isCustomerScope = (!isSuper || customerFilter !== 'all') && groupFilter === 'all' && storeFilter === 'all' && !effectiveDeviceId;
    // S409d: 米国の顧客はドル建ての明細（Stripe 手数料・弊社手数料を分けて出す。$500 未満は繰越。送金手数料は実費を先方負担）
    const usdSection = (L: _Ledger) => {
      const _part = !!L.is_partial;
      const u = (n?: number) => fmtUsdCents(n ?? 0);
      const rows = (L.rows || []).map((r) => {
        if (r.is_partial) {
          const d = t.dash;
          return `<tr><td>${periodLabel}</td><td class="num">${(r.order_count ?? 0).toLocaleString('ja-JP')}</td><td class="num">${u(r.gross_minor)}</td><td class="num">−${u(r.stripe_fee_minor)}</td><td class="num">−${u(r.our_fee_minor)}</td><td class="num">${u(r.after_fee_minor)}</td><td class="num">${d}</td><td class="num">${d}</td><td>${d}</td><td>${d}</td><td class="num">${d}</td><td>${d}</td></tr>`;
        }
        const state = r.is_provisional ? t.stateProvisional : (r.is_transfer ? (r.transfer_done ? t.statePaidUsd : t.stateScheduledUsd) : t.stateCarried);
        const willPay = r.is_transfer || (r.is_provisional && (r.running_total_minor ?? 0) >= 50000);
        const amtCell = willPay ? u(r.is_transfer ? r.transfer_minor : r.running_total_minor) : '—';
        const feeCell = willPay ? t.remitFeeActual : '—';
        const dateCell = `<span style="white-space:nowrap">${dayLabel(r.pay_date || (willPay ? _nextMonthEnd(r.month) : '—'), t.htmlLang)}</span>`;
        return `<tr><td>${ymL(r.month)}</td><td class="num">${(r.order_count ?? 0).toLocaleString('ja-JP')}</td><td class="num">${u(r.gross_minor)}</td><td class="num">−${u(r.stripe_fee_minor)}</td><td class="num">−${u(r.our_fee_minor)}</td><td class="num">${u(r.after_fee_minor)}</td><td class="num">${u(r.carried_in_minor)}</td><td class="num">${u(r.running_total_minor)}</td><td>${state}</td><td>${feeCell}</td><td class="num strong">${amtCell}</td><td>${dateCell}</td></tr>`;
      }).join('');
      const machines = L.machines || [];
      const mrows = machines.map((m) => `<tr><td>${esc(m.device_name || m.device_id)}</td><td class="num strong">${u(m.qr_minor)}</td></tr>`).join('');
      const mtotal = machines.reduce((a, m) => a + (m.qr_minor || 0), 0);
      const machineTable = machines.length
        ? `<div class="mtitle">${t.machineQrBreakdown}</div><table class="mtbl"><thead><tr><th>${t.colMachine}</th><th class="num">${t.colQrSales}</th></tr></thead><tbody>${mrows}<tr class="mtot"><td>${t.totalMachines(machines.length)}</td><td class="num strong">${u(mtotal)}</td></tr></tbody></table>`
        : '';
      const nameHtml = isSuper
        ? `<span class="rcpt" contenteditable="true" spellcheck="false">${esc(L.customer_name || L.customer_id)}</span>${t.honorific}`
        : `${esc(L.customer_name || L.customer_id)}${t.honorific}`;
      const sumHtml = (isCustomerScope && !_part)
        ? `<div class="sum"><div>${t.transferredTotalUsd}<strong>${u(L.total_transferred_minor)}</strong></div>${(L.total_scheduled_minor ?? 0) > 0 ? `<div>${t.scheduledTotalUsd}<strong>${u(L.total_scheduled_minor)}</strong></div>` : ''}<div>${t.outstandingCarryUsd}<strong>${u(L.outstanding_carry_minor)}</strong></div></div>`
        : '';
      return `<div class="stmt"><div class="head"><div><div class="title">${t.statementTitleUsd}</div><div class="sub">${nameHtml}<br>${t.issuedAt(issued)}</div>${condLine}</div><div class="corp">${t.companyName}<br>${t.payoutSubUsd}<br>${t.invoiceNo}</div></div><div class="note">${t.payoutNoteUsd}</div><table><thead><tr><th>${_part ? t.colTargetPeriod : t.colTargetMonth}</th><th class="num">${t.colOrderCount}</th><th class="num">${t.colTargetSales}</th><th class="num">${t.colStripeFee}</th><th class="num">${t.colOurFee}</th><th class="num">${t.colAfterFee}</th><th class="num">${t.colCarried}</th><th class="num">${t.colRunning}</th><th>${t.colStatus}</th><th>${t.colRemitFee}</th><th class="num">${t.colPayoutUsd}</th><th>${t.colPayDateUsd}</th></tr></thead><tbody>${rows || `<tr><td colspan="12" style="text-align:center;color:#999;">${t.noTargetData}</td></tr>`}</tbody></table>${_part ? `<div class="pnote">${t.partialNoteUsd}</div>` : ''}${sumHtml}${machineTable}</div>`;
    };
    const sections = ledgers.map((L) => {
      if (L.currency === 'usd') return usdSection(L);
      const _part = !!L.is_partial;
      const rows = (L.rows || []).map((r) => {
        // ★S244: 日単位絞込の行は、繰越・累計・状態・振込関連を算出していないため「—」表示
        if (r.is_partial) {
          const d = t.dash;
          return `<tr><td>${periodLabel}</td><td class="num">${(r.order_count ?? 0).toLocaleString('ja-JP')}</td><td class="num">${yen(r.gross_yen)}</td><td class="num">${yen(r.after_fee_yen)}</td><td class="num">${d}</td><td class="num">${d}</td><td>${d}</td><td class="num">${d}</td><td class="num">${d}</td><td>${d}</td></tr>`;
        }
        const state = r.is_provisional ? t.stateProvisional : (r.is_transfer ? (r.transfer_done ? t.stateTransferred : t.stateScheduled) : t.stateCarried);
        // 当月（暫定）でも累計が振込下限(¥10,000)以上なら翌月末の振込予定を表示
        const willPay = r.is_transfer || (r.is_provisional && (r.running_total_yen ?? 0) >= 10000);
        const feeCell = willPay ? yen(r.is_transfer ? r.transfer_fee_yen : 200) : '—';
        const amtCell = willPay ? yen(r.is_transfer ? r.transfer_yen : ((r.running_total_yen ?? 0) - 200)) : '—';
        const dateCell = `<span style="white-space:nowrap">${dayLabel(r.pay_date || (willPay ? _nextMonthEnd(r.month) : '—'), t.htmlLang)}</span>`;
        return `<tr><td>${ymL(r.month)}</td><td class="num">${(r.order_count ?? 0).toLocaleString('ja-JP')}</td><td class="num">${yen(r.gross_yen)}</td><td class="num">${yen(r.after_fee_yen)}</td><td class="num">${yen(r.carried_in_yen)}</td><td class="num">${yen(r.running_total_yen)}</td><td>${state}</td><td class="num">${feeCell}</td><td class="num strong">${amtCell}</td><td>${dateCell}</td></tr>`;
      }).join('');
      const machines = L.machines || [];
      const mrows = machines.map((m) => `<tr><td>${esc(m.device_name || m.device_id)}</td><td class="num strong">${yen(m.qr_yen)}</td></tr>`).join('');
      const mtotal = machines.reduce((a, m) => a + (m.qr_yen || 0), 0);
      const machineTable = machines.length
        ? `<div class="mtitle">${t.machineQrBreakdown}</div><table class="mtbl"><thead><tr><th>${t.colMachine}</th><th class="num">${t.colQrSales}</th></tr></thead><tbody>${mrows}<tr class="mtot"><td>${t.totalMachines(machines.length)}</td><td class="num strong">${yen(mtotal)}</td></tr></tbody></table>`
        : '';
      const nameHtml = isSuper
        ? `<span class="rcpt" contenteditable="true" spellcheck="false">${esc(L.customer_name || L.customer_id)}</span>${t.honorific}`
        : `${esc(L.customer_name || L.customer_id)}${t.honorific}`;
      const sumHtml = (isCustomerScope && !_part)
        ? `<div class="sum"><div>${t.transferredTotal}<strong>${yen(L.total_transferred_yen)}</strong></div>${(L.total_scheduled_yen ?? 0) > 0 ? `<div>${t.scheduledTotal}<strong>${yen(L.total_scheduled_yen)}</strong></div>` : ''}<div>${t.outstandingCarry}<strong>${yen(L.outstanding_carry_yen)}</strong></div></div>`
        : '';
      return `<div class="stmt"><div class="head"><div><div class="title">${t.statementTitle}</div><div class="sub">${nameHtml}<br>${t.issuedAt(issued)}</div>${condLine}</div><div class="corp">${t.companyName}<br>${t.payoutSub}<br>${t.invoiceNo}</div></div><div class="note">${t.payoutNote}</div><table><thead><tr><th>${_part ? t.colTargetPeriod : t.colTargetMonth}</th><th class="num">${t.colOrderCount}</th><th class="num">${t.colTargetSales}</th><th class="num">${t.colAfterFee}</th><th class="num">${t.colCarried}</th><th class="num">${t.colRunning}</th><th>${t.colStatus}</th><th class="num">${t.colTransferFee}</th><th class="num">${t.colPayout}</th><th>${t.colPayDate}</th></tr></thead><tbody>${rows || `<tr><td colspan="10" style="text-align:center;color:#999;">${t.noTargetData}</td></tr>`}</tbody></table>${_part ? `<div class="pnote">${t.partialNote}</div>` : ''}${sumHtml}${machineTable}</div>`;
    }).join('');
    const toolbar = isSuper ? `<div class="toolbar no-print"><span>${t.toolbarNote}</span><button onclick="window.print()">${t.printSave}</button></div>` : '';
    const autoPrint = isSuper ? '' : '<script>window.onload=function(){var r=document.fonts&&document.fonts.ready?document.fonts.ready:Promise.resolve();r.then(function(){setTimeout(function(){window.print();},300);});};</script>';
    const html = `<!DOCTYPE html><html lang="${t.htmlLang}"><head><meta charset="utf-8"><title>${ledgers.every((L) => L.currency === 'usd') ? t.statementTitleUsd : t.statementTitle}</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;600;700&display=swap" rel="stylesheet"><style>* { font-family: "Noto Sans JP", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif; box-sizing: border-box; } body { margin:0; padding:28px 32px; color:#1a1a1a; font-size:12px; } .toolbar{position:sticky;top:0;background:#fff3cd;border:1px solid #ffe08a;padding:8px 12px;font-size:12px;margin-bottom:14px;border-radius:6px;display:flex;justify-content:space-between;align-items:center;gap:12px;} .toolbar button{font:inherit;padding:6px 14px;border:none;border-radius:6px;background:#c0392b;color:#fff;cursor:pointer;white-space:nowrap;} .rcpt{outline:none;border-bottom:1px dashed #c0392b;padding:0 3px;min-width:140px;display:inline-block;} .rcpt:focus{background:#fff7f5;} .stmt{page-break-after:always;} .stmt:last-of-type{page-break-after:auto;} .head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #c0392b;padding-bottom:12px;margin-bottom:14px;} .head .title{font-size:20px;font-weight:700;} .head .sub{font-size:12px;color:#333;margin-top:6px;line-height:1.7;} .head .cond{font-size:11px;color:#c0392b;margin-top:4px;} .head .corp{text-align:right;font-size:11px;color:#444;line-height:1.6;} .note{font-size:10.5px;color:#555;line-height:1.7;margin-bottom:12px;} .pnote{font-size:10.5px;color:#c0392b;line-height:1.7;margin:-2px 0 12px;padding:6px 8px;background:#fdf3f2;border-left:3px solid #c0392b;} table{width:100%;border-collapse:collapse;margin-bottom:10px;} th,td{border:1px solid #ddd;padding:5px 8px;text-align:left;} th{background:#f5f5f5;font-weight:600;font-size:10.5px;} td.num,th.num{text-align:right;font-variant-numeric:tabular-nums;} td.strong{font-weight:700;} .sum{display:flex;gap:28px;justify-content:flex-end;font-size:12px;margin-top:6px;} .mtitle{font-size:12px;font-weight:700;margin:14px 0 6px;padding-left:8px;border-left:4px solid #c0392b;} .mtbl{width:60%;} tr.mtot td{background:#fafafa;font-weight:700;border-top:2px solid #c0392b;} .foot{margin-top:20px;font-size:10px;color:#999;text-align:center;border-top:1px solid #eee;padding-top:8px;} @media print{body{padding:0;} .no-print{display:none!important;} .rcpt{border-bottom:none;} @page{margin:12mm;size:A4 landscape;}}</style></head><body>${toolbar}${sections}<div class="foot">${t.payoutFoot}</div>${autoPrint}</body></html>`;
    const w = window.open('', '_blank');
    if (!w) { window.alert(t.popupBlocked); return; }
    w.document.write(html); w.document.close();
  }, [customerFilter, groupFilter, storeFilter, effectiveDeviceId, dateFrom, dateTo, groups, stores, devices, isSuper, t]);

  if (loading) {
    return (
      <AppShell title={t.title} breadcrumb={[t.home, t.title]}>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </AppShell>
    );
  }

  const period = summary.cumulative;
  const ranged = !!(dateFrom || dateTo);
  const jd = (v: string) => (v ? dayLabel(v, t.htmlLang) : '');
  const periodText = !ranged ? t.allPeriod : `${jd(dateFrom) || t.rangeFirst} 〜 ${jd(dateTo) || t.rangeNow}`;
  const money = (b: SummaryBucket) => (usOnly ? fmtUsdCents(b.qr_usd_minor ?? 0) : fmtYen(b.total_yen));
  const medals = (n: number) => `${n.toLocaleString('ja-JP')}${t.coinsUnit}`;
  const narrowed = [kindFilter, customerFilter, storeFilter, groupFilter, deviceFilter].filter((v) => v !== 'all').length;
  const barValue = (d: SalesStat) => (metric === 'medal' && !usOnly ? (d.medal_count ?? 0) : usOnly ? (d.qr_revenue_usd_minor ?? 0) : d.revenue_yen);
  // 2か月を超える期間は月ごとにまとめる
  const byMonth = (days?.length ?? 0) > 62;
  const bars = (days ?? []).reduce<{ date: string; value: number }[]>((acc, d) => {
    const key = byMonth ? d.date.slice(0, 7) : d.date;
    const last = acc[acc.length - 1];
    if (last?.date === key) last.value += barValue(d);
    else acc.push({ date: key, value: barValue(d) });
    return acc;
  }, []);
  const fmtBar = (v: number) => (metric === 'medal' && !usOnly ? medals(v) : usOnly ? fmtUsdCents(v) : fmtYen(v));

  const pdfs = (
    <>
      <Button variant="outline" onClick={() => void generatePayoutStatement()}><FileText />{t.payoutBtn}</Button>
      <Button variant="outline" onClick={() => void generateReport()}><FileChartColumn />{t.reportBtn}</Button>
    </>
  );

  return (
    <AppShell
      title={t.title}
      breadcrumb={[t.home, t.title]}
      actions={(
        <>
          <div className="hidden gap-2 sm:flex">{pdfs}</div>
          {isSuper && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="w-10 px-0 max-sm:h-10" aria-label={t.more}><Ellipsis /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem className="text-destructive" onClick={openReset}><Trash2 className="mr-2 h-4 w-4" />{t.salesReset}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </>
      )}
    >
      {!isSuper && <PayoutNotice />}
      {undispensed.count > 0 && (
        <button
          type="button"
          onClick={() => {
            setOnlyUndispensed(true);
            setView('list');
            setTimeout(() => document.getElementById('sales-events-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
          }}
          className="mb-4 flex w-full items-start gap-3 rounded-card border bg-card px-5 py-4 text-left transition-colors hover:border-foreground/25"
        >
          <AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-destructive" />
          <div className="text-sm leading-relaxed">
            <span className="font-medium text-destructive">
              {t.undispensedBanner(undispensed.count.toLocaleString(),
                (undispensed.usd ?? 0) > 0
                  ? (undispensed.yen > 0 ? `${fmtYen(undispensed.yen)}${t.amountSep}${fmtUsdCents(undispensed.usd ?? 0)}` : fmtUsdCents(undispensed.usd ?? 0))
                  : fmtYen(undispensed.yen))}
            </span>
          </div>
        </button>
      )}
      {onlyUndispensed && (
        <div className="mb-3 flex items-center gap-2 text-xs">
          <b className="text-destructive">{t.onlyUndispensed}</b>
          <button type="button" onClick={() => setOnlyUndispensed(false)} className="text-muted-foreground underline hover:text-foreground">{t.backToAll}</button>
        </div>
      )}
      <div className="mb-3 grid grid-cols-2 gap-2 sm:hidden [&>button]:whitespace-normal [&>button]:px-3 [&>button]:leading-tight">{pdfs}</div>
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-0 flex-1 xl:w-[210px] xl:flex-none">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder={t.searchPlaceholder} aria-label={t.searchPlaceholder} value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Button variant="outline" className="px-3.5 xl:hidden" aria-expanded={filterOpen} aria-label={t.filter} onClick={() => setFilterOpen((v) => !v)}>
          <SlidersHorizontal />{narrowed > 0 && <span className="text-primary">{narrowed}</span>}
        </Button>
        <div className={`${filterOpen ? 'grid' : 'hidden'} w-full grid-cols-1 gap-2.5 sm:grid-cols-3 xl:flex xl:w-auto xl:flex-1 xl:[&>*]:min-w-0 xl:[&>*]:max-w-[190px] xl:[&>*]:flex-1 xl:[&>*]:px-3`}>
          {isSuper && (
            <Select value={customerFilter} onValueChange={setCustomerFilter}>
              <SelectTrigger aria-label={t.allCustomers}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t.allCustomers}</SelectItem>
                {customers.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Select value={storeFilter} onValueChange={setStoreFilter}>
            <SelectTrigger aria-label={t.allStores}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allStores}</SelectItem>
              {stores.map((st) => <SelectItem key={st.id} value={st.id}>{st.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={groupFilter} onValueChange={setGroupFilter}>
            <SelectTrigger aria-label={t.allGroups}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allGroups}</SelectItem>
              {groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={deviceFilter} onValueChange={setDeviceFilter}>
            <SelectTrigger aria-label={t.allDevices}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allDevices}</SelectItem>
              {devices.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select
            value={providerFilter !== 'all' ? `qr:${providerFilter}` : kindFilter}
            onValueChange={(v) => {
              const [k, pv] = v.split(':');
              setKindFilter(k);
              setProviderFilter(pv ?? 'all');
            }}
          >
            <SelectTrigger aria-label={t.kindAll}><SelectValue /></SelectTrigger>
            <SelectContent>
              {KIND_VALUES.map((k) => (
                <Fragment key={k}>
                  <SelectItem value={k}>{kindLabelOf(k)}</SelectItem>
                  {k === 'qr' && PROVIDER_VALUES.filter((pv) => pv !== 'all').map((pv) => (
                    <SelectItem key={pv} value={`qr:${pv}`}>　{providerLabelOf(pv, t)}</SelectItem>
                  ))}
                </Fragment>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <section className="mb-7 rounded-card border bg-card p-4 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2">
          <b className="mr-auto text-sm max-sm:w-full">{periodText}</b>
          <DayInput label={t.rangeFrom} value={dateFrom} onChange={setDateFrom} />
          <span className="text-muted-foreground">〜</span>
          <DayInput label={t.rangeTo} value={dateTo} onChange={setDateTo} />
          {ranged && (
            <button type="button" onClick={() => { setDateFrom(''); setDateTo(''); }} className="min-h-[36px] text-[13px] text-muted-foreground underline underline-offset-4 hover:text-foreground">{t.clear}</button>
          )}
        </div>
        {sumFailed ? <LoadFailed plain /> : (
        <>
        <div className="grid grid-cols-2 gap-3 max-[359px]:grid-cols-1 sm:flex sm:flex-wrap sm:gap-6">
          <Big label={t.cardPeriodSales} value={money(period)} on={metric === 'yen' || usOnly} onClick={() => setMetric('yen')} />
          {!usOnly && <Big label={t.cardMedalTotal} value={medals(period.medal_count)} on={metric === 'medal'} onClick={() => setMetric('medal')} />}
          <dl className="col-span-2 flex flex-wrap items-end gap-x-6 gap-y-2 pb-2.5 text-[13px] sm:ml-auto sm:justify-end">
            {!usOnly && <Small label={t.cashSalesLabel} value={fmtYen(period.cash_yen)} />}
            {!usOnly && <Small label={t.cashlessLabel} value={fmtYen(period.qr_yen)} />}
            {!usOnly && (period.qr_usd_minor ?? 0) > 0 && <Small label={t.usdLine} value={fmtUsdCents(period.qr_usd_minor ?? 0)} />}
            <Small label={t.cardToday} value={[money(summary.today), !usOnly && (summary.today.qr_usd_minor ?? 0) > 0 && fmtUsdCents(summary.today.qr_usd_minor ?? 0), summary.today.medal_count > 0 && medals(summary.today.medal_count)].filter(Boolean).join(' ／ ')} />
          </dl>
        </div>
        {days && days.length > 1 && (
          <div className="mt-6">
            {!ranged && <div className="mb-1 text-xs text-muted-foreground"><span className="sm:hidden">{t.last7}</span><span className="max-sm:hidden">{t.last30}</span></div>}
            <DayBars data={bars} monthly={byMonth} format={fmtBar} today={todayJst()} />
          </div>
        )}
        </>
        )}
      </section>

      <div className="mb-3 flex flex-wrap items-center gap-x-7 gap-y-1">
        {([['list', t.viewList, listFailed ? null : total], ['machines', t.byDeviceTitle, devFailed ? null : visibleByDevice.length]] as const).map(([k, label, n]) => (
          <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}
            className={`min-h-[44px] border-b-[2.5px] px-0.5 text-sm ${view === k ? 'border-primary font-bold' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {label}<b className="ml-1.5 tabular-nums">{n?.toLocaleString('ja-JP')}</b>
          </button>
        ))}
        {refreshing && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        {deviceScoped && <span className="text-[13px] text-muted-foreground">{t.scopedNote(scopedDeviceName)}</span>}
      </div>

      {view === 'machines' && devFailed && <LoadFailed />}
      {view === 'machines' && !devFailed && (
        <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm [&_td:first-child]:pl-6 [&_td:last-child]:pr-6 [&_td]:py-3.5 [&_th:first-child]:pl-6 [&_th:last-child]:pr-6">
                <thead>
                  <tr className="border-b text-xs text-muted-foreground">
                    <th className="text-left h-11 font-bold pr-3">{t.colDevice}</th>
                    <th className="text-right h-11 font-bold px-3">{t.col100}</th>
                    <th className="text-right h-11 font-bold px-3">{t.col500}</th>
                    <th className="text-right h-11 font-bold px-3">{t.colCashTotal}</th>
                    <th className="text-right h-11 font-bold px-3">{t.colCashless}</th>
                    <th className="px-3 text-right font-bold">{t.kindToken}</th>
                    <th className="text-right h-11 font-bold pl-3">{t.colCumSales}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleByDevice.length === 0 && (
                    <tr><td colSpan={7} className="py-3 text-center text-muted-foreground">{t.noMatchDevice(search)}</td></tr>
                  )}
                  {visibleByDevice.map((r) => (
                    <tr key={r.device_id} className="border-b last:border-0">
                      <td className="pr-3 font-bold">{r.device_name || r.device_id}</td>
                      <td className="text-right tabular-nums px-3">
                        {r.yen100_count > 0
                          ? <><span className="font-bold">{r.yen100_count.toLocaleString('ja-JP')}{t.coinUnit}</span> <span className="text-muted-foreground">/ {fmtYen(r.yen100_sum)}</span></>
                          : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="text-right tabular-nums px-3">
                        {r.yen500_count > 0
                          ? <>{r.yen500_count.toLocaleString('ja-JP')}{t.coinUnit} <span className="text-muted-foreground">/ {fmtYen(r.yen500_sum)}</span></>
                          : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="text-right tabular-nums px-3">{r.cash_total > 0 ? fmtYen(r.cash_total) : '—'}</td>
                      <td className="text-right tabular-nums px-3">
                        {usOnly ? ((r.qr_usd_minor ?? 0) > 0 ? fmtUsdCents(r.qr_usd_minor ?? 0) : '—') : <>
                        {(r.qr_total ?? 0) > 0 || !(r.qr_usd_minor ?? 0) ? ((r.qr_total ?? 0) > 0 ? fmtYen(r.qr_total ?? 0) : '—') : null}
                        {(r.qr_usd_minor ?? 0) > 0 && <div>{fmtUsdCents(r.qr_usd_minor ?? 0)}</div>}</>}
                      </td>
                      <td className="px-3 text-right tabular-nums">{(r.medal_count ?? 0) > 0 ? medals(r.medal_count ?? 0) : '—'}</td>
                      <td className="text-right tabular-nums pl-3 font-semibold">
                        {usOnly || ((r.qr_usd_minor ?? 0) > 0 && !(r.total_sales ?? (r.cash_total + (r.qr_total ?? 0))))
                          ? fmtUsdCents(r.qr_usd_minor ?? 0)
                          : <>{fmtYen(r.total_sales ?? (r.cash_total + (r.qr_total ?? 0)))}{(r.qr_usd_minor ?? 0) > 0 && <div>{fmtUsdCents(r.qr_usd_minor ?? 0)}</div>}</>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
        </Card>
      )}

      {view === 'list' && listFailed && <LoadFailed />}
      {view === 'list' && !listFailed && (
      <Card id="sales-events-list" className="overflow-hidden">
        <div className="md:hidden divide-y divide-border">
          {visible.map((e) => (
            <div key={e.event_id} className={`space-y-1.5 px-5 py-4 ${e.is_undispensed ? 'bg-destructive/5' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold">{e.device_name}</div>
                  <div className="text-xs text-muted-foreground">{[e.customer_name, ...(e.group_names ?? [])].filter(Boolean).join(' ・ ')}</div>
                  <div className="mt-1 text-[13px]"><KindBadge e={e} /></div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="tabular-nums text-sm font-bold">
                    {e.kind === 'token'
                      ? <span className="inline-flex items-center gap-1">{(e.token_count ?? 0).toLocaleString('ja-JP')}{t.tokenUnit}</span>
                      : <span className={e.is_undispensed ? 'text-destructive' : undefined}>{eventAmount(e)}</span>}
                  </div>
                  <div className="mt-1 text-xs">
                    {e.is_undispensed
                      ? <span className="whitespace-nowrap font-medium text-destructive">{t.undispensed}</span>
                      : e.kind === 'token'
                        ? <span className="text-muted-foreground">—</span>
                        : <span className="whitespace-nowrap text-muted-foreground">{t.dispensed}</span>}
                  </div>
                  {e.is_undispensed && (
                    <div className="mt-1">
                      <Button
                        size="sm" variant="outline"
                        className="h-9 px-3 text-xs"
                        disabled={resolving === e.event_id}
                        onClick={() => handleResolve(e.event_id)}
                      >
                        {resolving === e.event_id ? <Loader2 className="h-3 w-3 animate-spin" /> : t.markResolved}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="truncate"><PaymentId e={e} link={isSuper} /></span>
                <span className="shrink-0">{fmtDate(e.occurred_at)}</span>
              </div>
            </div>
          ))}
          {visible.length === 0 && (
            <div className="text-center text-sm text-muted-foreground py-12">{t.noEvents}</div>
          )}
        </div>
        <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.colDatetime}</TableHead>
              <TableHead>{t.colDevice}</TableHead>
              <TableHead>{t.colCustomerGroup}</TableHead>
              <TableHead>{t.colKind}</TableHead>
              <TableHead className="text-right">{t.colAmount}</TableHead>
              <TableHead>{t.colStatus}</TableHead>
              <TableHead>{t.colPaymentId}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((e) => (
              <TableRow key={e.event_id} className={e.is_undispensed ? 'bg-destructive/5' : undefined}>
                <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">
                  {fmtDate(e.occurred_at)}
                </TableCell>
                <TableCell className="font-bold">{e.device_name}</TableCell>
                <TableCell>
                  {e.customer_name}
                  {e.group_names && e.group_names.length > 0 && (
                    <span className="block text-xs text-muted-foreground">
                      {e.group_names.join(' / ')}
                    </span>
                  )}
                </TableCell>
                <TableCell><KindBadge e={e} /></TableCell>
                <TableCell className="text-right tabular-nums text-sm font-medium">
                  {e.kind === 'token'
                    ? <span className="inline-flex items-center gap-1">{(e.token_count ?? 0).toLocaleString('ja-JP')}{t.tokenUnit}</span>
                    : <span className={e.is_undispensed ? 'text-destructive' : undefined}>{eventAmount(e)}</span>}
                </TableCell>
                <TableCell className="text-xs">
                  {e.is_undispensed
                    ? (
                      <div className="flex items-center gap-2">
                        <span className="whitespace-nowrap font-medium text-destructive">{t.undispensed}</span>
                        <Button
                          size="sm" variant="outline"
                          className="h-9 px-3 text-xs"
                          disabled={resolving === e.event_id}
                          onClick={() => handleResolve(e.event_id)}
                        >
                          {resolving === e.event_id ? <Loader2 className="h-3 w-3 animate-spin" /> : t.markResolved}
                        </Button>
                      </div>
                    )
                    : e.kind === 'token'
                      ? <span className="text-muted-foreground">—</span>
                      : <span className="whitespace-nowrap text-muted-foreground">{t.dispensed}</span>}
                </TableCell>
                <TableCell className="max-w-[180px] break-all text-xs text-muted-foreground">
                  {e.payment_id ? <PaymentId e={e} link={isSuper} /> : '—'}
                </TableCell>
              </TableRow>
            ))}
            {visible.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-sm text-muted-foreground py-12">
                  {t.noEvents}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        </div>
        {/* ページネーション */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4 text-xs text-muted-foreground">
          <span>
            {total === 0 ? t.zeroCount : t.listRange(rangeStart.toLocaleString(), rangeEnd.toLocaleString(), total.toLocaleString())}
            {clientFilterActive && t.matchCount(visible.length)}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="inline-flex min-h-10 items-center gap-0.5 rounded-[10px] border px-3 hover:bg-accent disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />{t.prev}
            </button>
            <span className="tabular-nums">{(page + 1).toLocaleString()} / {pageCount.toLocaleString()}</span>
            <button
              onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              disabled={page >= pageCount - 1}
              className="inline-flex min-h-10 items-center gap-0.5 rounded-[10px] border px-3 hover:bg-accent disabled:opacity-40"
            >
              {t.next}<ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </Card>
      )}

      {isSuper && (
        <Dialog open={resetOpen} onOpenChange={(o) => { if (!resetting) setResetOpen(o); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="text-destructive">{t.resetTitle}</DialogTitle>
              <DialogDescription>
                {t.resetDesc}
              </DialogDescription>
            </DialogHeader>
            {resetResult ? (
              <div className="space-y-2 py-2 text-sm">
                <p className="text-ok font-medium">{t.resetDone}</p>
                <div className="rounded-md border bg-muted/40 p-3 text-xs space-y-1">
                  <div className="flex justify-between"><span className="text-muted-foreground">{t.deletedDraws}</span><span>{resetResult.deleted_draws.toLocaleString()}{t.countUnit}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">{t.deletedOrders}</span><span>{resetResult.deleted_orders.toLocaleString()}{t.countUnit}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">{t.deletedCoins}</span><span>{resetResult.deleted_coin_events.toLocaleString()}{t.countUnit}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">{t.resetMachines}</span><span>{resetResult.machines_reset.toLocaleString()}{t.unitMachines}</span></div>
                </div>
              </div>
            ) : (
              <div className="space-y-4 py-2">
                <div className="space-y-2">
                  <label className="text-xs font-medium">{t.customerLabel}<span className="text-destructive"> *</span></label>
                  <Select value={resetCustomer} onValueChange={(v) => { setResetCustomer(v); setResetDevice('all'); setResetConfirm(''); }}>
                    <SelectTrigger className="text-sm"><SelectValue placeholder={t.selectCustomer} /></SelectTrigger>
                    <SelectContent>
                      {customers.map((c) => (<SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-medium">{t.machineOptional}</label>
                  <Select value={resetDevice} onValueChange={setResetDevice} disabled={!resetCustomer}>
                    <SelectTrigger className="text-sm"><SelectValue placeholder={t.wholeCustomer} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t.wholeCustomer}</SelectItem>
                      {devices.filter((d) => !d.customer_id || d.customer_id === resetCustomer).map((d) => (
                        <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-medium">
                    {t.confirmPre}<span className="text-destructive">{resetCustomer ? resetCustomerName : 'RESET'}</span>{t.confirmPost}
                  </label>
                  <Input value={resetConfirm} onChange={(e) => setResetConfirm(e.target.value)} placeholder={t.confirmPlaceholder} className="h-9" />
                </div>
                {resetError && <p className="text-xs text-destructive">{resetError}</p>}
              </div>
            )}
            <DialogFooter>
              {resetResult ? (
                <Button onClick={() => { setResetOpen(false); window.location.reload(); }}>{t.close}</Button>
              ) : (
                <>
                  <Button variant="outline" onClick={() => setResetOpen(false)} disabled={resetting}>{t.cancel}</Button>
                  <Button variant="destructive" disabled={resetting || !resetConfirmOk} onClick={doReset}>
                    {resetting ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Trash2 className="h-4 w-4 mr-1" />}
                    {t.doReset}
                  </Button>
                </>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </AppShell>
  );
}
