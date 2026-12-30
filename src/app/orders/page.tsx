'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { LoadFailed } from '@/components/domain/load-failed';
import { tokenStore } from '@/lib/token-store';
import { Flow } from '@/components/ui/flow';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { OrderStatusBadge } from '@/components/domain/status-badges';
import { api, ApiError } from '@/lib/api';
import { Loader2 } from 'lucide-react';
import { fmtDay, fmtYen, fmtDate, fmtOrderAmount } from '@/lib/format';
import { fmtUsdCents } from '@/lib/market';
import { Search, Receipt, RotateCcw } from 'lucide-react';
import type { Order, OrderStatus } from '@/types/domain';
import { usePageT } from '@/i18n/usePageT';
import { ordersDict } from '@/i18n/ns/orders';
import { tr } from '@/i18n/tr';
import { RefundCheckDialog } from './RefundCheckDialog';
import { useLocale } from '@/store/useLocale';

const fmtNum = (n: number) => n.toLocaleString('ja-JP');

// ★S358: 期間(日本時間)。既定は当月の1日〜月末。
function jstToday(): Date {
  return new Date(Date.now() + 9 * 3600 * 1000);
}
function ymd(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function monthRange(offset: number): { from: string; to: string } {
  const n = jstToday();
  const base = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + offset, 1));
  const y = base.getUTCFullYear(), m = base.getUTCMonth() + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: ymd(y, m, 1), to: ymd(y, m, last) };
}
const startIso = (d: string) => `${d}T00:00:00+09:00`;
const endIso = (d: string) => `${d}T23:59:59+09:00`;

type ProfitCustomer = {
  customer_id: string; customer_name: string; fee_pcts: number[]; order_count: number;
  gross_yen: number; customer_fee_yen: number; psp_fee_yen: number; profit_yen: number;
  currency?: 'jpy' | 'usd'; gross_minor?: number; customer_fee_minor?: number; psp_fee_minor?: number; profit_minor?: number;
};
type ProfitSummary = {
  psp_fee_pct: number; order_count: number; gross_yen: number; customer_fee_yen: number;
  psp_fee_yen: number; profit_yen: number;
  excluded_refunded_yen: number; excluded_refunded_count: number;
  excluded_not_dispensed_yen: number; excluded_not_dispensed_count: number;
  customers: ProfitCustomer[];
  // S409d: ドル（米国の台・セント）
  usd_order_count?: number; usd_gross_minor?: number; usd_customer_fee_minor?: number; usd_psp_fee_minor?: number; usd_profit_minor?: number;
  usd_excluded_refunded_minor?: number; usd_excluded_refunded_count?: number;
  usd_excluded_not_dispensed_minor?: number; usd_excluded_not_dispensed_count?: number;
};
type FeeRow = {
  customer_id: string; customer_name: string; current_fee_pct: number;
  history: { from_month: string; fee_pct: number }[];
};
const fmtPct = (v: number) => `${Number(v.toFixed(2))}%`;

const UNCONFIRMED = 'refund_unconfirmed';
const STATUS_VALUES: (OrderStatus | 'all' | typeof UNCONFIRMED)[] = ['all', 'paid', 'pending', 'failed', 'refunded', 'cancelled', UNCONFIRMED];

type OrdersT = (typeof ordersDict)['ja'] | (typeof ordersDict)['en'];

// ★storegroup: 決済PSPの種別をラベル化。unset=QR表示のみで客が未選択(=未決済)。
function providerLabel(p: string, t: OrdersT): string {
  switch ((p || '').toLowerCase()) {
    case 'paypay': return 'PayPay';
    case 'veritrans': return 'PayPay(DGFT)';
    case 'paypal': return 'PayPal';
    case 'stripe': return t.provStripe;
    case 'square': return 'Square';
    case 'unset': return t.provUnset;
    default: return t.provQr;
  }
}

// ★refundgate: バックエンドが「自動返金」を実装済みの provider のみ。
//   これ以外(veritrans=PayPay(DGFT)/paypay/square 等)は押しても必ずエラーになるため、
//   ボタンを出さず「PSPで手動返金」を案内する(効かないボタンの排除)。backend の許可集合と一致させること。
const AUTO_REFUNDABLE_PROVIDERS = new Set(['paypal', 'stripe', 'veritrans']);  // ★S361 veritrans=PayPay(DGFT)も返金を送れる
// ★S361: 決済会社の画面ですでに返金した注文を「記録だけ」できる決済(これまで画面で返金してきたもの)
const MARK_ONLY_ALLOWED = new Set(['veritrans', 'paypay', 'square']);

export default function OrdersPage() {
  const t = usePageT(ordersDict);
  const ja = useLocale((s) => s.locale) !== 'en';
  const statusLabelOf = (v: string) => (v === 'all' ? t.statusAll : v === 'paid' ? t.statusPaid : v === 'pending' ? t.statusPending : v === 'failed' ? t.statusFailed : v === 'refunded' ? t.statusRefunded : v === 'cancelled' ? t.statusCancelled : v === UNCONFIRMED ? tr('返金を確認中') : v);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  // ★S264b: 運営メールの「返金はこちらから」（/orders?q=注文番号）から来たら、その注文だけを表示する
  useEffect(() => {
    try {
      const query = new URLSearchParams(window.location.search);
      if (query.get('refund') === 'unconfirmed') setStatusFilter(UNCONFIRMED);
      const q = query.get('q');
      if (q) {
        setSearch(q);
        // S396: 通知・メールから来たときは、先月以前の注文も出るよう期間を広げる
        setPeriodFrom('2025-01-01');
      }
    } catch { /* noop */ }
  }, []);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  // ★qr-placeholder: QR表示だけの空注文(未決済/選択待ち)を既定で隠す
  const hidePlaceholders = true;  // S402: QRを表示しただけの注文はいつも出さない（注文IDで検索したときだけ出す）
  // ★S358: 期間で絞り込み(上限なし・全件)。既定は当月。
  const [periodFrom, setPeriodFrom] = useState(() => monthRange(0).from);
  const [periodTo, setPeriodTo] = useState(() => monthRange(0).to);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profit, setProfit] = useState<ProfitSummary | null>(null);
  const [profitError, setProfitError] = useState<string | null>(null);
  const [showProfitDetail, setShowProfitDetail] = useState(false);
  const [feeOpen, setFeeOpen] = useState(false);
  const [profitTick, setProfitTick] = useState(0);
  const periodValid = !!periodFrom && !!periodTo && periodFrom <= periodTo;

  // ★orderswindow: 取得をサーバ側フィルタ駆動にする。空注文を除外すると取得ウィンドウ(limit)が
  //   実注文だけで埋まり、古い「支払済」が枠外に押し出されて消える問題を根絶する。
  //   状態/空注文チェックを変えたら取り直す。limit も 200→500 に引き上げ。
  useEffect(() => {
    if (!periodValid) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    (async () => {
      try {
        // ★S358: 期間内を 1000件ずつ続き読みして全件そろえる(件数の上限なし)
        const all: Order[] = [];
        for (let offset = 0; offset < 200000; offset += 1000) {
          const qs = new URLSearchParams({
            limit: '1000', offset: String(offset),
            date_from: startIso(periodFrom), date_to: endIso(periodTo),
          });
          if (statusFilter === UNCONFIRMED) {
            // 期間に関係なく、全部を出す
            qs.set('refund_unconfirmed', 'true');
            qs.delete('date_from');
            qs.delete('date_to');
          } else if (statusFilter !== 'all') qs.set('status', statusFilter);
          if (hidePlaceholders) qs.set('include_placeholders', 'false');
          const res = await api.get<{ items?: Order[]; pagination?: { has_more?: boolean } }>(`/orders?${qs.toString()}`);
          if (cancelled) return;
          const items = res.items ?? [];
          // 念のため: 同じページが返ってきたら止める(無限読み込み防止)
          if (offset > 0 && items.length > 0 && all.some((x) => x.id === items[0].id)) break;
          all.push(...items);
          if (!res.pagination?.has_more) break;
        }
        setOrders(all);
      } catch (e) {
        console.error('[orders] fetch failed:', e);
        if (!cancelled) { setOrders([]); setLoadError((e as Error)?.message || t.loadFailed); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [statusFilter, hidePlaceholders, periodFrom, periodTo, periodValid]);

  // ★S358: 期間の弊社利益(運営専用API)。状態・検索の絞り込みには左右されない。
  useEffect(() => {
    if (!periodValid) return;
    let cancelled = false;
    setProfitError(null);
    (async () => {
      try {
        const qs = new URLSearchParams({ date_from: startIso(periodFrom), date_to: endIso(periodTo) });
        const res = await api.get<ProfitSummary>(`/cashless/profit?${qs.toString()}`);
        if (!cancelled) setProfit(res);
      } catch (e) {
        if (!cancelled) { setProfit(null); setProfitError((e as Error)?.message || t.loadFailed); }
      }
    })();
    return () => { cancelled = true; };
  }, [periodFrom, periodTo, periodValid, profitTick]);
  const [refundTarget, setRefundTarget] = useState<Order | null>(null);
  const refundIsAuto = !!refundTarget && AUTO_REFUNDABLE_PROVIDERS.has((refundTarget.payment_provider || '').toLowerCase());
  const [refundReason, setRefundReason] = useState('');
  const [refunding, setRefunding] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refundDone, setRefundDone] = useState<string | null>(null);  // S396: 返金後の在庫の結果
  const [restoreStock, setRestoreStock] = useState(true);  // S396: カプセルは出ていない＝在庫を戻す
  // 開くたびに、前の注文の理由や失敗の文を残さない
  const refundTargetId = refundTarget?.id;
  useEffect(() => { if (refundTargetId) { setRestoreStock(true); setRefundReason(''); setRefundError(null); } }, [refundTargetId]);

  const filtered = useMemo(() => {
    return orders.filter((o) => {
      if (statusFilter === UNCONFIRMED ? !o.refund_unconfirmed_at : statusFilter !== 'all' && o.status !== statusFilter) return false;
      // payment_provider="unset" かつ pending は QR を表示しただけの注文。一覧には出さない
      // （注文IDで検索したときだけ、下の searchHit で1件取り寄せて出す）。
      if (hidePlaceholders && o.status === 'pending' && o.payment_provider === 'unset') return false;
      if (providerFilter !== 'all' && o.payment_provider !== providerFilter) return false;
      if (search) {
        const s = search.toLowerCase();
        if (
          !o.id.toLowerCase().includes(s) &&
          !o.device_name.toLowerCase().includes(s) &&
          !o.product_name.toLowerCase().includes(s) &&
          !(o.paypay_payment_id ?? '').includes(s)
        )
          return false;
      }
      return true;
    }).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  }, [orders, search, statusFilter, providerFilter, hidePlaceholders]);
  // S402: 注文IDで検索して一覧に無いとき（QRを表示しただけの注文など）は、その1件を取り寄せて出す
  const [searchHit, setSearchHit] = useState<Order | null>(null);
  const searchId = search.trim();
  useEffect(() => {
    setSearchHit(null);
    if (!/^ord_[a-z0-9]{6,}$/i.test(searchId) || filtered.length > 0) return;
    let cancelled = false;
    api.get<Order>(`/orders/${encodeURIComponent(searchId)}`)
      .then((o) => { if (!cancelled) setSearchHit(o); })
      .catch(() => { /* 見つからなければ何もしない */ });
    return () => { cancelled = true; };
  }, [searchId, filtered.length]);
  const shown = filtered.length === 0 && searchHit && searchHit.id.toLowerCase() === searchId.toLowerCase() ? [searchHit] : filtered;
  // S402: 未決済の内容モーダル
  const [pendingTarget, setPendingTarget] = useState<Order | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => { const h = setInterval(() => setNowMs(Date.now()), 30000); return () => clearInterval(h); }, []);
  const PAYING_MS = 5 * 60 * 1000;  // 支払い方法を選んでから5分以内は「支払い中」
  // S403: 押したときに1件取り直してから説明を出す（開いたままの画面の古い情報で判断しないため）
  const [pendingChecking, setPendingChecking] = useState(false);
  const [pendingStale, setPendingStale] = useState(false);  // 取り直しに失敗し、一覧の内容で出している
  const pendingReq = useRef(0);
  const openPending = async (o: Order) => {
    const req = ++pendingReq.current;
    setPendingTarget(o);
    setPendingStale(false);
    setPendingChecking(true);
    try {
      const fresh = await api.get<Order>(`/orders/${encodeURIComponent(o.id)}`);
      setOrders((prev) => prev.map((x) => (x.id === fresh.id ? fresh : x)));
      setSearchHit((h) => (h && h.id === fresh.id ? fresh : h));
      // 閉じた後や、別の注文を開いた後に返ってきた結果では、モーダルを変えない
      if (req !== pendingReq.current) return;
      setPendingTarget((cur) => (cur && cur.id === fresh.id ? fresh : cur));
    } catch {
      if (req === pendingReq.current) setPendingStale(true);
    } finally {
      if (req === pendingReq.current) setPendingChecking(false);
    }
  };
  const [checkTarget, setCheckTarget] = useState<Order | null>(null);
  const putOrder = (o: Order) => {
    setOrders((prev) => prev.map((x) => (x.id === o.id ? o : x)));
    setSearchHit((h) => (h && h.id === o.id ? o : h));
  };
  const renderStatus = (o: Order) => {
    if (o.status === 'paid' && o.refund_unconfirmed_at) {
      return (
        <button type="button" onClick={() => setCheckTarget(o)} aria-haspopup="dialog"
          className="-my-1.5 whitespace-nowrap py-1.5 text-xs font-medium text-warn underline decoration-dotted underline-offset-4">
          {tr('返金を確認中')}
        </button>
      );
    }
    if (o.status !== 'pending') return <OrderStatusBadge status={o.status} />;
    const sel = o.pay_selected_at ? new Date(o.pay_selected_at).getTime() : null;
    if (sel !== null && nowMs - sel < PAYING_MS) {
      return <span className="text-xs text-muted-foreground">{t.paying}</span>;
    }
    return (
      <button
        type="button"
        onClick={() => void openPending(o)}
        aria-haspopup="dialog"
        className="-my-1.5 py-1.5 text-xs font-medium text-warn underline decoration-dotted underline-offset-4 hover:text-warn"
      >
        {t.statusPending}
      </button>
    );
  };
  const renderWhen = (o: Order, small = false) => {
    if (o.paid_at) return fmtDate(o.paid_at);
    const at = o.pay_selected_at || o.created_at;
    const label = o.pay_selected_at ? t.selectedAt : t.created;
    return <span>{fmtDate(at)}<span className={small ? ' opacity-60' : 'ml-1 text-xs opacity-60'}>{small ? ` ${label}` : label}</span></span>;
  };

  const totals = useMemo(() => {
    const paid = shown.filter((o) => o.status === 'paid');
    return {
      count: shown.length,
      paidCount: paid.length,
      revenue: paid.reduce((a, o) => a + o.amount_yen, 0),
      revenueUsd: paid.reduce((a, o) => a + (o.currency === 'usd' ? (o.amount_minor ?? 0) : 0), 0),  // S409d
      refundedCount: shown.filter((o) => o.status === 'refunded').length,
    };
  }, [shown]);
  const hasUsd = (profit?.usd_gross_minor ?? 0) > 0 || (profit?.usd_excluded_refunded_count ?? 0) > 0 || (profit?.usd_excluded_not_dispensed_count ?? 0) > 0;
  // 注文IDで取り寄せた1件が読み込んだ一覧に入っていないときだけ、全体の件数に足す
  const loadedCount = orders.length + (shown !== filtered && !orders.some((o) => o.id === shown[0]?.id) ? 1 : 0);

  const submitRefund = async (markOnly = false) => {
    if (!refundTarget || refunding) return;
    setRefunding(true);
    setRefundError(null);
    try {
      const updated = await api.post<Order>(`/orders/${refundTarget.id}/refund`, {
        reason: refundReason || null,
        // ★S360: 自動返金に未対応の決済(PayPay(DGFT)など)は、決済会社の画面で返金した後に「返金済み」として記録する
        manual: markOnly || !refundIsAuto,
        restore_stock: restoreStock,
      });
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      setSearchHit((h) => (h && h.id === updated.id ? updated : h));  // S403: 注文IDで取り寄せた1件も新しい内容に
      const _machine = updated.device_name || refundTarget.device_name || refundTarget.device_id;
      setRefundDone(updated.stock_restored
        ? t.stockRestored(_machine, updated.stock_remaining ?? 0)
        : t.stockNotRestored(ja ? updated.stock_note ?? '' : tr('在庫は戻していません。')));
      setRefundTarget(null);
      setRefundReason('');
    } catch (e) {
      // 返事が途切れた返金は、確かめるための窓に切り替える
      if (!(e instanceof ApiError) || e.status >= 500) {
        const now = await api.get<Order>(`/orders/${encodeURIComponent(refundTarget.id)}`).catch(() => null);
        if (now?.refund_unconfirmed_at) {
          putOrder(now);
          setRefundTarget(null);
          setRefundReason('');
          setCheckTarget(now);
          return;
        }
      }
      const why = e instanceof ApiError ? e.problem.detail ?? '' : '';
      // 返事が無い時は、返金が通っていることもある。失敗とは書かない
      setRefundError(
        !(e instanceof ApiError) || e.status >= 500 ? tr('返金できたか確認できませんでした。画面を開き直して、この注文の状態を確かめてください。')
          : /status 'refunded'/.test(why) ? tr('この注文は、すでに返金済みです。')
            : ja && /[ぁ-ん]/.test(why) ? why : t.refundFailed,
      );
    } finally {
      setRefunding(false);
    }
  };

  // ★orders-lock: 注文ページ(返金含む)は運営(lv1_super)のみ操作可。顧客がURL直打ちで
  //   到達しても操作させない。サイドバー非表示に加えたクライアント側ガード(+backendでも
  //   返金API実装時に lv1_super ゲートを付けること)。
  const _isSuper = tokenStore.getUser()?.role === 'lv1_super';
  if (!_isSuper) {
    return (
      <AppShell title={t.title} breadcrumb={[t.home, t.title]}>
        <div className="flex items-center justify-center py-20 text-sm text-muted-foreground">
          {t.operatorOnly}
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title={t.title} breadcrumb={[t.home, t.title]}>
      {refundDone && (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-md border bg-muted/40 px-4 py-3 text-sm">
          <span>{refundDone}</span>
          <button type="button" className="shrink-0 text-xs text-muted-foreground hover:text-foreground" onClick={() => setRefundDone(null)}>{t.close}</button>
        </div>
      )}
      {/* ★S358 期間 */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs text-muted-foreground max-sm:hidden">{t.periodLabel}</span>
          <Input type="date" value={periodFrom} onChange={(e) => setPeriodFrom(e.target.value)} className="h-8 w-[168px] text-xs" />
          <span className="text-xs text-muted-foreground">〜</span>
          <Input type="date" value={periodTo} onChange={(e) => setPeriodTo(e.target.value)} className="h-8 w-[168px] text-xs" />
          <Button variant="outline" size="sm" onClick={() => { const r = monthRange(0); setPeriodFrom(r.from); setPeriodTo(r.to); }}>{t.thisMonth}</Button>
          <Button variant="outline" size="sm" onClick={() => { const r = monthRange(-1); setPeriodFrom(r.from); setPeriodTo(r.to); }}>{t.lastMonth}</Button>
          {!periodValid && <span className="text-xs text-destructive">{t.periodInvalid}</span>}
          {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground ml-1" />}
</div>

      {/* ★S358 弊社利益（運営のみ。このページ自体が運営専用） */}
      <Card className="mb-5">
        <CardContent className="p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="text-[15px] font-bold">{t.profitTitle}</div>
            <div className="text-xs text-muted-foreground">{t.profitPeriod(fmtDay(periodFrom), fmtDay(periodTo))}</div>
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setShowProfitDetail((v) => !v)}>
                {showProfitDetail ? t.hideByCustomer : t.showByCustomer}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setFeeOpen(true)}>{t.feeSettings}</Button>
            </div>
          </div>
          {profitError ? <LoadFailed plain /> : (<>
          <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
            <KpiCell label={t.pGross} value={profit ? fmtYen(profit.gross_yen) : '—'}
              sub={hasUsd ? { label: t.pUsd, value: fmtUsdCents(profit?.usd_gross_minor ?? 0) } : undefined} />
            <KpiCell label={t.pCustomerFee} value={profit ? fmtYen(profit.customer_fee_yen) : '—'}
              sub={hasUsd ? { label: t.pUsd, value: fmtUsdCents(profit?.usd_customer_fee_minor ?? 0) } : undefined} />
            <KpiCell label={t.pPspFee(profit ? fmtPct(profit.psp_fee_pct) : '3.6%')} value={profit ? `−${fmtYen(profit.psp_fee_yen)}` : '—'}
              sub={hasUsd ? { label: t.pUsdPsp, value: `−${fmtUsdCents(profit?.usd_psp_fee_minor ?? 0)}` } : undefined} />
            <KpiCell label={t.pProfit} value={profit ? fmtYen(profit.profit_yen) : '—'}
              sub={hasUsd ? { label: t.pUsd, value: fmtUsdCents(profit?.usd_profit_minor ?? 0) } : undefined} />
          </div>
          {profit && (
            <div className="mt-5 border-t pt-3 text-xs text-muted-foreground">
              {t.profitNote(profit.order_count, fmtYen(profit.excluded_refunded_yen), profit.excluded_refunded_count,
                fmtYen(profit.excluded_not_dispensed_yen), profit.excluded_not_dispensed_count)}
              {hasUsd && (
                <div>{t.profitNoteUsd(profit.usd_order_count ?? 0, fmtUsdCents(profit.usd_excluded_refunded_minor ?? 0), profit.usd_excluded_refunded_count ?? 0,
                  fmtUsdCents(profit.usd_excluded_not_dispensed_minor ?? 0), profit.usd_excluded_not_dispensed_count ?? 0)}</div>
              )}
            </div>
          )}
          {showProfitDetail && profit && (
            <div className="mt-3 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.pcCustomer}</TableHead>
                    <TableHead className="text-right">{t.pcRate}</TableHead>
                    <TableHead className="text-right">{t.pcCount}</TableHead>
                    <TableHead className="text-right">{t.pGross}</TableHead>
                    <TableHead className="text-right">{t.pCustomerFee}</TableHead>
                    <TableHead className="text-right">{t.pcPsp}</TableHead>
                    <TableHead className="text-right">{t.pProfit}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {profit.customers.map((c) => {
                    // S409d: ドルの行（米国の顧客）はセントから $ で
                    const u = c.currency === 'usd';
                    const m = (y: number, cents?: number) => (u ? fmtUsdCents(cents ?? 0) : fmtYen(y));
                    const pv = u ? (c.profit_minor ?? 0) : c.profit_yen;
                    return (
                    <TableRow key={`${c.customer_id}-${c.currency ?? 'jpy'}`}>
                      <TableCell className="text-xs">{c.customer_name || c.customer_id}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{u ? t.usdFeeRate : c.fee_pcts.map(fmtPct).join(' → ')}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{c.order_count.toLocaleString('ja-JP')}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{m(c.gross_yen, c.gross_minor)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{m(c.customer_fee_yen, c.customer_fee_minor)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">−{m(c.psp_fee_yen, c.psp_fee_minor)}</TableCell>
                      <TableCell className={`text-right text-xs tabular-nums font-medium ${pv < 0 ? 'text-destructive' : ''}`}>{m(c.profit_yen, c.profit_minor)}</TableCell>
                    </TableRow>
                    );
                  })}
                  {profit.customers.length === 0 && (
                    <TableRow><TableCell colSpan={7} className="text-center text-xs text-muted-foreground py-6">{t.noOrders}</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
          </>)}
        </CardContent>
      </Card>

      {loadError ? <LoadFailed /> : (<>
      <div className="mb-4 grid grid-cols-2 gap-x-6 gap-y-5 rounded-card border bg-card p-5 sm:grid-cols-4 sm:p-6">
        <KpiCell label={t.kpiShown} value={fmtNum(totals.count)} />
        <KpiCell label={t.kpiPaid} value={fmtNum(totals.paidCount)} />
        <KpiCell label={t.kpiRevenue} value={fmtYen(totals.revenue)}
          sub={totals.revenueUsd > 0 ? { label: t.pUsd, value: fmtUsdCents(totals.revenueUsd) } : undefined} />
        <KpiCell label={t.kpiRefunded} value={fmtNum(totals.refundedCount)} />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px] max-sm:basis-full sm:max-w-md">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder={t.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 h-8 text-xs"
            />
          </div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="max-sm:min-w-[160px] max-sm:flex-1 sm:w-[168px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_VALUES.map((s) => (
                <SelectItem key={s} value={s}>{statusLabelOf(s)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={providerFilter} onValueChange={setProviderFilter}>
            <SelectTrigger className="max-sm:min-w-[160px] max-sm:flex-1 sm:w-[176px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t.allProviders}</SelectItem>
              <SelectItem value="paypay">PayPay</SelectItem>
              <SelectItem value="cash">{t.cash}</SelectItem>
            </SelectContent>
          </Select>
          <div className="ml-auto text-xs text-muted-foreground">
            {t.itemCount(shown.length, loadedCount)}
          </div>
</div>

      <Card className="rounded-none border-x-0 border-t-0 bg-transparent">
        <div className="md:hidden divide-y divide-border">
          {shown.map((o) => (
            <div key={o.id} className="space-y-2 py-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs">{o.store_name}</div>
                  {o.group_names && o.group_names.length > 0 && (
                    <div className="text-xs text-muted-foreground truncate">{o.group_names.join(' / ')}</div>
                  )}
                  <div className="text-xs text-muted-foreground">{o.device_name}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="tabular-nums text-sm font-medium">{fmtOrderAmount(o)}</div>
                  <div className="mt-1">{renderStatus(o)}</div>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="truncate">{providerLabel(o.payment_provider, t)}{o.paypay_payment_id ? ` · ${o.paypay_payment_id}` : ''}</span>
                <span className="shrink-0">{renderWhen(o, true)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground truncate">{o.id}</span>
                {o.status === 'paid' && !o.refund_unconfirmed_at && (
                  AUTO_REFUNDABLE_PROVIDERS.has((o.payment_provider || '').toLowerCase()) ? (
                    <Button variant="ghost" size="sm" className="gap-1 shrink-0" onClick={() => setRefundTarget(o)}>
                      <RotateCcw className="h-3 w-3" />{t.refund}
                    </Button>
                  ) : (
                    <Button variant="ghost" size="sm" className="gap-1 shrink-0" onClick={() => setRefundTarget(o)}>
                      <RotateCcw className="h-3 w-3" />{t.markRefunded}
                    </Button>
                  )
                )}
              </div>
            </div>
          ))}
          {!loading && shown.length === 0 && (
            <div className="text-center text-sm text-muted-foreground py-12">{t.noOrders}</div>
          )}
        </div>
        <div className="hidden md:block">
        <Table className="[&_td:first-child]:pl-0 [&_td:last-child]:pr-0 [&_th:first-child]:pl-0 [&_th:last-child]:pr-0">
          <TableHeader>
            <TableRow>
              <TableHead>{t.colOrderId}</TableHead>
              <TableHead>{t.colStoreGroupDevice}</TableHead>
              <TableHead className="text-right">{t.colAmount}</TableHead>
              <TableHead>{t.colPayment}</TableHead>
              <TableHead>{t.colStatus}</TableHead>
              <TableHead>{t.colDatetime}</TableHead>
              <TableHead className="text-right">{t.colAction}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((o) => (
              <TableRow key={o.id}>
                <TableCell className="text-xs">{o.id}</TableCell>
                <TableCell>
                  <div className="text-xs">{o.store_name}</div>
                  {o.group_names && o.group_names.length > 0 && (
                    <div className="text-xs text-muted-foreground">
                      {o.group_names.join(' / ')}
                    </div>
                  )}
                  <div className="text-xs text-muted-foreground">{o.device_name}</div>
                </TableCell>
                <TableCell className="text-right tabular-nums text-sm font-medium">
                  {fmtOrderAmount(o)}
                </TableCell>
                <TableCell className="text-xs">
                  <div>{providerLabel(o.payment_provider, t)}</div>
                  {o.paypay_payment_id && (
                    <div className="text-xs text-muted-foreground">
                      {o.paypay_payment_id}
                    </div>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">{renderStatus(o)}</TableCell>
                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                  {renderWhen(o)}
                </TableCell>
                <TableCell className="text-right">
                  {o.status === 'paid' && !o.refund_unconfirmed_at && (
                    AUTO_REFUNDABLE_PROVIDERS.has((o.payment_provider || '').toLowerCase()) ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="gap-1"
                        onClick={() => setRefundTarget(o)}
                      >
                        <RotateCcw className="h-3 w-3" />{t.refund}
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="gap-1"
                        title={t.manualRefundTip}
                        onClick={() => setRefundTarget(o)}
                      >
                        <RotateCcw className="h-3 w-3" />{t.markRefunded}
                      </Button>
                    )
                  )}
                </TableCell>
              </TableRow>
            ))}
            {!loading && shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="text-center text-sm text-muted-foreground py-12">
                  {t.noOrders}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        </div>
      </Card>
      </>)}

      {checkTarget && (
        <RefundCheckDialog
          key={checkTarget.id}
          order={checkTarget}
          onClose={() => setCheckTarget(null)}
          onChange={putOrder}
          onRefund={(o) => { setCheckTarget(null); setRefundTarget(o); }}
        />
      )}

      {/* S402: 未決済の内容 */}
      <Dialog open={pendingTarget !== null} onOpenChange={(o) => { if (!o) setPendingTarget(null); }}>
        <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>{t.pendingTitle}</DialogTitle>
            <DialogDescription className="text-sm font-medium leading-relaxed text-foreground">
              {pendingChecking
                ? t.checking
                : pendingTarget && pendingTarget.status !== 'pending'
                ? (pendingTarget.status === 'paid' ? t.becamePaid
                  : pendingTarget.status === 'failed' ? t.becameFailed
                  : pendingTarget.status === 'refunded' ? t.becameRefunded
                  : t.becameCancelled)
                : pendingTarget && pendingTarget.payment_provider !== 'unset' ? t.pendingLead : t.pendingLeadQrOnly}
            </DialogDescription>
          </DialogHeader>
          {pendingTarget && !pendingChecking && pendingTarget.status === 'pending' && (
            <div className="space-y-4">
              {pendingStale && (
                <p className="rounded-md bg-destructive/5 px-3 py-2 text-xs leading-relaxed text-destructive">{t.pendingStale}</p>
              )}
              <div className="rounded-md border bg-muted/40 px-3 py-2 text-xs space-y-1">
                <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">{t.fieldOrderId}</span><span className="min-w-0 break-all text-right">{pendingTarget.id}</span></div>
                <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">{t.fieldMachine}</span><span className="min-w-0 text-right">{pendingTarget.device_name}</span></div>
                <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">{t.fieldAmount}</span><span className="tabular-nums">{fmtOrderAmount(pendingTarget)}</span></div>
              </div>
              <ol className="space-y-3 text-[13px]">
                <li className="flex gap-3">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-foreground" />
                  <span className="min-w-0">{t.stepQr}<span className="ml-2 text-xs text-muted-foreground tabular-nums">{fmtDate(pendingTarget.created_at)}</span></span>
                </li>
                {pendingTarget.payment_provider !== 'unset' ? (
                  <>
                    <li className="flex gap-3">
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-foreground" />
                      <span className="min-w-0">{t.stepSelected(providerLabel(pendingTarget.payment_provider, t))}<span className="ml-2 text-xs text-muted-foreground tabular-nums">{pendingTarget.pay_selected_at ? fmtDate(pendingTarget.pay_selected_at) : t.timeUnknown}</span></span>
                    </li>
                    <li className="flex gap-3">
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full border border-muted-foreground" />
                      <span className="min-w-0">{t.stepPaid}<span className="ml-2 text-xs text-muted-foreground">{t.notArrived}</span></span>
                    </li>
                  </>
                ) : (
                  <li className="flex gap-3">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full border border-muted-foreground" />
                    <span className="min-w-0">{t.stepSelectedNot}<span className="ml-2 text-xs text-muted-foreground">{t.notYet}</span></span>
                  </li>
                )}
              </ol>
              {pendingTarget.payment_provider !== 'unset' && pendingTarget.next_paid_order_id && (
                <div className="rounded-r-md border-l-[3px] border-border bg-ok/5 px-3 py-2 text-xs leading-relaxed">
                  {t.retryHint(pendingTarget.next_paid_at ? fmtDate(pendingTarget.next_paid_at) : '')}
                  <div className="mt-1">
                    <a href={`/orders?q=${encodeURIComponent(pendingTarget.next_paid_order_id)}`} className="font-medium text-[#b4472c] hover:underline">
                      {t.openOrder(pendingTarget.next_paid_order_id)}
                    </a>
                  </div>
                </div>
              )}
              {pendingTarget.payment_provider !== 'unset' && (
                <div className="rounded-md bg-muted/40 px-3 py-2 text-xs leading-relaxed">
                  <p className="font-medium">{t.causesTitle}</p>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-5">
                    {t.causes.map((c) => <li key={c}>{c}</li>)}
                  </ol>
                </div>
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">
                {pendingTarget.payment_provider !== 'unset' ? t.pendingNote : t.qrOnlyNote}
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingTarget(null)}>{t.close}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={refundTarget !== null} onOpenChange={(o) => { if (!o && !refunding) { setRefundTarget(null); setRefundError(null); } }}>
        {/* S378: 中身が枠より広いと全体が右へはみ出すため、列幅を枠に固定する */}
        <DialogContent className="grid-cols-[minmax(0,1fr)]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Receipt className="h-4 w-4" />{refundIsAuto ? t.refundTitle : t.markTitle}
            </DialogTitle>
            <DialogDescription>
              {refundIsAuto ? t.refundDesc : t.markDesc(refundTarget ? providerLabel(refundTarget.payment_provider, t) : '')}
            </DialogDescription>
          </DialogHeader>
          {refundTarget && (
            <div className="space-y-3 py-2">
              <div className="rounded-md border bg-muted/40 p-3 space-y-1 text-xs">
                <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">{t.fieldOrderId}</span><span className="min-w-0 break-all text-right">{refundTarget.id}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">{t.fieldProduct}</span><span>{refundTarget.product_name}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">{t.fieldAmount}</span><span className="tabular-nums font-medium">{fmtOrderAmount(refundTarget)}</span></div>
                <div className="flex justify-between gap-3"><span className="shrink-0 text-muted-foreground">{t.fieldPaymentId}</span><span className="min-w-0 break-all text-right text-xs">{refundTarget.paypay_payment_id}</span></div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="reason">{t.reasonLabel}</Label>
                <Input
                  id="reason"
                  placeholder={t.reasonPlaceholder}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                />
              </div>
              {/* S396: 返金すると在庫を1つ戻す（サーバー側で条件を確かめる） */}
              <div className="rounded-md border-l-2 border-muted-foreground/40 bg-muted/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 accent-foreground"
                    checked={restoreStock}
                    onChange={(e) => setRestoreStock(e.target.checked)}
                    disabled={refunding}
                  />
                  {t.stockCheckbox}
                </label>
                <div className="mt-1 pl-[22px]">
                  {restoreStock
                    ? t.stockWillRestore(refundTarget.device_name || refundTarget.device_id)
                    : t.stockWillNotRestore}
                </div>
              </div>
              {/* S378: 「記録だけする」はボタンの列から外し、入力欄の下に控えめに置く(押し間違い防止も兼ねる) */}
              {refundIsAuto && MARK_ONLY_ALLOWED.has((refundTarget.payment_provider || '').toLowerCase()) && (
                <button
                  type="button"
                  className="justify-self-start rounded-sm text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
                  onClick={() => submitRefund(true)}
                  disabled={refunding}
                >
                  {t.alreadyRefunded}
                </button>
              )}
            </div>
          )}
          {refundError && (
            <div className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">{refundError}</div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setRefundTarget(null)} disabled={refunding}>{t.cancel}</Button>
            <Button variant="destructive" onClick={() => submitRefund(false)} disabled={refunding}>{refunding ? t.refunding : (refundIsAuto ? t.doRefund : t.doMark)}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {feeOpen && (
        <FeeSettingsDialog
          onClose={() => setFeeOpen(false)}
          onSaved={() => setProfitTick((v) => v + 1)}
        />
      )}
    </AppShell>
  );
}

// ★S358: 顧客ごとのキャッシュレス手数料(運営専用)。適用開始月から先の明細書の手数料に使われる。
//   過去月(適用開始月より前)の明細書・振込額は変わらない。
function FeeSettingsDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const t = usePageT(ordersDict);
  const [rows, setRows] = useState<FeeRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const thisYm = monthRange(0).from.slice(0, 7);
  const [edit, setEdit] = useState<Record<string, { pct: string; from: string }>>({});
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try { setRows(await api.get<FeeRow[]>('/cashless/fees')); }
      catch (e) { setError((e as Error)?.message || t.loadFailed); }
    })();
  }, []);

  const save = async (r: FeeRow) => {
    const e = edit[r.customer_id];
    const pct = Number(e?.pct);
    if (!e || !Number.isFinite(pct) || pct < 0 || pct > 50 || !/^\d{4}-\d{2}$/.test(e.from)) {
      setError(t.feeInvalid); return;
    }
    setSaving(r.customer_id); setError(null);
    try {
      const upd = await api.put<FeeRow>(`/cashless/fees/${encodeURIComponent(r.customer_id)}`, { fee_pct: pct, from_month: e.from });
      setRows((prev) => (prev ?? []).map((x) => (x.customer_id === upd.customer_id ? upd : x)));
      setEdit((prev) => { const n = { ...prev }; delete n[r.customer_id]; return n; });
      onSaved();
    } catch (err) {
      setError((err as Error)?.message || t.feeSaveFailed);
    } finally {
      setSaving(null);
    }
  };

  const shown = (rows ?? []).filter((r) => !q || r.customer_name.toLowerCase().includes(q.toLowerCase()));

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t.feeTitle}</DialogTitle>
          <DialogDescription>{t.feeDesc}</DialogDescription>
        </DialogHeader>
        <Input placeholder={t.feeSearch} value={q} onChange={(e) => setQ(e.target.value)} className="h-8 text-xs" />
        {error && <div className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</div>}
        <div className="max-h-[60vh] overflow-y-auto">
          {!rows ? (
            <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.pcCustomer}</TableHead>
                  <TableHead className="text-right">{t.feeCurrent}</TableHead>
                  <TableHead>{t.feeNew}</TableHead>
                  <TableHead>{t.feeFrom}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((r) => {
                  const e = edit[r.customer_id];
                  return (
                    <TableRow key={r.customer_id}>
                      <TableCell className="text-xs">
                        <div>{r.customer_name || r.customer_id}</div>
                        {r.history.length > 0 && (
                          <div className="text-xs text-muted-foreground">
                            {r.history.map((h) => t.feeHist(h.from_month, fmtPct(h.fee_pct))).join(' / ')}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">{fmtPct(r.current_fee_pct)}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Input
                            type="number" step="0.1" min={0} max={50} inputMode="decimal"
                            value={e?.pct ?? ''}
                            placeholder={String(r.current_fee_pct)}
                            onChange={(ev) => setEdit((p) => ({ ...p, [r.customer_id]: { pct: ev.target.value, from: p[r.customer_id]?.from ?? thisYm } }))}
                            className="h-8 w-[80px] text-xs"
                          />
                          <span className="text-xs text-muted-foreground">%</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Input
                          type="month"
                          value={e?.from ?? thisYm}
                          onChange={(ev) => setEdit((p) => ({ ...p, [r.customer_id]: { pct: p[r.customer_id]?.pct ?? '', from: ev.target.value } }))}
                          className="h-8 w-[140px] text-xs"
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" disabled={!e || e.pct === '' || saving === r.customer_id} onClick={() => save(r)}>
                          {saving === r.customer_id ? t.feeSaving : t.feeSave}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t.feeClose}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function KpiCell({ label, value, sub }: { label: string; value: string; sub?: { label: string; value: string } }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 whitespace-nowrap text-[clamp(17px,4.6vw,22px)] font-bold leading-tight tabular-nums"><Flow text={value} /></div>
      {sub && (
        // S409d: 円の下に小さくドル
        <div className="mt-2 pt-2 border-t border-dashed border-border/60 flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
          <span className="text-muted-foreground whitespace-nowrap">{sub.label}</span>
          <span className="tabular-nums font-semibold whitespace-nowrap"><Flow text={sub.value} /></span>
        </div>
      )}
    </div>
  );
}
