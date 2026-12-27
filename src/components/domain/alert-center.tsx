'use client';

import { useEffect, useMemo, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAdminAlerts, type AdminAlert } from '@/lib/use-admin-alerts';
import { tokenStore } from '@/lib/token-store';
import { fmtYen, fmtOrderAmount } from '@/lib/format';
import { fmtUsdCents } from '@/lib/market';
import { usePageT } from '@/i18n/usePageT';
import { alertCenterDict } from '@/i18n/ns/alertCenter';

type AlertT = (typeof alertCenterDict)['ja'] | (typeof alertCenterDict)['en'];

// S394: 既読と「この画面から消す」はこのブラウザに覚える（サーバーの履歴は消さない）。
//   キーはログインしている人ごとに分ける（同じブラウザで別の人が使っても混ざらない）。
const SEEN_MAX = 300;
const keyFor = (name: string) => `gachaops.alerts.${name}.${tokenStore.getUser()?.id ?? 'anon'}`;

function readSeen(): string[] | null {
  try {
    const raw = window.localStorage.getItem(keyFor('seen'));
    if (raw === null) return null;  // このブラウザで初めて
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function writeSeen(ids: string[]) {
  try {
    window.localStorage.setItem(keyFor('seen'), JSON.stringify(ids.slice(-SEEN_MAX)));
  } catch {
    /* 保存できない環境では、その画面を開いている間だけ覚える */
  }
}
function readHiddenBefore(): number {
  try {
    return Number(window.localStorage.getItem(keyFor('hiddenBefore')) || 0) || 0;
  } catch {
    return 0;
  }
}
function writeHiddenBefore(ms: number) {
  try {
    window.localStorage.setItem(keyFor('hiddenBefore'), String(ms));
  } catch {
    /* 同上 */
  }
}

export function AlertCenter() {
  const t = usePageT(alertCenterDict);
  const { alerts, connected } = useAdminAlerts();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<string[]>([]);
  const [firstVisit, setFirstVisit] = useState(false);
  const [hiddenBefore, setHiddenBefore] = useState(0);
  const [isOps, setIsOps] = useState(false);

  useEffect(() => {
    const s = readSeen();
    // 初めてのときは、つないだ直後に届く過去分（1件ずつ届く）をまとめて既読にするため、少しの間だけ待つ
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (s === null) {
      setFirstVisit(true);
      timer = setTimeout(() => setFirstVisit(false), 8000);
    }
    setSeen(s ?? []);
    setHiddenBefore(readHiddenBefore());
    setIsOps(tokenStore.getUser()?.role === 'lv1_super');
    return () => { if (timer) clearTimeout(timer); };
  }, []);

  const shown = useMemo(
    () => alerts.filter((a) => a.ts_ms > hiddenBefore && (isOps || !OPS_ONLY_KINDS.has(a.kind))).sort((a, b) => b.ts_ms - a.ts_ms),
    [alerts, hiddenBefore, isOps],
  );
  const seenSet = useMemo(() => new Set(seen), [seen]);
  const unread = shown.filter((a) => !seenSet.has(a.alert_id)).length;

  // 既読にする: このブラウザで初めてのとき（今ある分をまとめて）と、パネルを開いている間に届いた分
  useEffect(() => {
    if (!(open || firstVisit) || shown.length === 0) return;
    const missing = shown.filter((a) => !seenSet.has(a.alert_id));
    if (missing.length === 0) return;
    const next = [...seen, ...missing.map((a) => a.alert_id)];
    setSeen(next);
    writeSeen(next);
  }, [open, firstVisit, shown, seen, seenSet]);

  const toggle = () => {
    setOpen((o) => {
      if (!o) {
        const next = Array.from(new Set([...seen, ...shown.map((a) => a.alert_id)]));
        setSeen(next);
        writeSeen(next);
      }
      return !o;
    });
  };

  const hideAll = () => {
    const latest = shown.length ? shown[0].ts_ms : Date.now();
    setHiddenBefore(latest);
    writeHiddenBefore(latest);
  };

  return (
    <div className="relative">
      <Button
        variant="ghost"
        size="sm"
        onClick={toggle}
        className="relative h-11 w-11 p-0"
        title={t.panelTitle}
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </Button>

      {open && (
        <div
          className="absolute right-0 top-12 z-50 w-[380px] max-w-[calc(100vw-24px)] overflow-hidden max-sm:fixed max-sm:inset-x-3 max-sm:top-[60px] max-sm:w-auto rounded-[10px] border bg-popover shadow-lg"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b px-4 py-3">
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-bold">{t.panelTitle}</span>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className={`inline-block h-1.5 w-1.5 rounded-full ${connected ? 'bg-green-600' : 'bg-muted-foreground/50'}`} />
                {connected ? t.live : t.reconnecting}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {shown.length > 0 && (
                <button type="button" onClick={hideAll} className="px-2 text-xs text-muted-foreground hover:text-foreground">
                  {t.hideAll}
                </button>
              )}
              <button type="button" onClick={() => setOpen(false)} className="p-1 text-muted-foreground hover:text-foreground" aria-label={t.close}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="max-h-[520px] overflow-y-auto max-sm:max-h-[min(520px,calc(100dvh-200px-env(safe-area-inset-bottom)))]">
            {shown.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">{t.none}</div>
            ) : (
              shown.map((a) => (
                <AlertItem key={a.alert_id} alert={a} t={t} isOps={isOps} onNavigate={() => setOpen(false)} />
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function fmtWhen(ms: number, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: 'Asia/Tokyo', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

// 電波ではないことがはっきりしている理由（設定ミス・売り切れ・基板・サーバー再起動など）。
// このときだけ「電波の乱れ」の一文を出さない。サーバーのメール(alerts.py)と同じ決まり。
const NOT_RADIO_MARKS = ['pulses_over_max', 'no_receiver', 'dispense_resend_cancelled', 'sold_out', 'pool', 'effect pack', 'gacha machine', 'not found'];
function radioPlausible(reason: unknown): boolean {
  const r = typeof reason === 'string' ? reason.toLowerCase() : '';
  return !NOT_RADIO_MARKS.some((m) => r.includes(m));
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
}

// S410: 運営だけに出す知らせ
const OPS_ONLY_KINDS = new Set(['qr_missing']);

function AlertItem({ alert, t, isOps, onNavigate }: { alert: AdminAlert; t: AlertT; isOps: boolean; onNavigate: () => void }) {
  const p = alert.payload || {};
  const k = t.kinds[alert.kind];
  const title = k?.title ?? t.fallbackTitle;
  const machine = str(p.device_name) || str(p.device_id);
  const customer = isOps ? str(p.customer_name) : '';
  const amount = p.currency === 'usd' && typeof p.amount_minor === 'number'
    ? fmtOrderAmount({ amount_yen: 0, currency: 'usd', amount_minor: p.amount_minor })
    : typeof p.amount_yen === 'number' ? fmtYen(p.amount_yen) : '';
  const orderId = str(p.order_id);
  const bar = alert.severity === 'critical' ? 'bg-red-600' : alert.severity === 'warning' ? 'bg-amber-600' : 'bg-gray-400';

  let meta = [machine, amount].filter(Boolean).join('　');
  if (alert.kind === 'daily_undispensed_digest') {
    const n = Number(p.undispensed_count ?? 0);
    const yenN = Number(p.undispensed_yen ?? 0);
    const usdN = Number(p.undispensed_usd_minor ?? 0);
    const yen = usdN > 0 ? (yenN > 0 ? t.amountJoin(fmtYen(yenN), fmtUsdCents(usdN)) : fmtUsdCents(usdN)) : fmtYen(yenN);
    meta = isOps ? t.digestOps(n, yen) : t.digestCust(n, yen);
  } else if (alert.kind === 'low_stock') {
    const num = (v: unknown) => (typeof v === 'number' ? v : null);
    const cur = num(p.current_remaining);
    const then = num(p.remaining_balls);
    const total = num(p.current_total) ?? num(p.total_balls);
    const stock = cur !== null
      ? t.stockNow(cur, total) + (then !== null && then !== cur ? `（${t.stockThen(then)}）` : '')
      : then !== null ? t.stockOnlyThen(then, total) : '';
    meta = [machine, stock].filter(Boolean).join('　');
  } else if (alert.kind === 'memory_warning' || alert.kind === 'memory_critical') {
    meta = [machine, t.memory(p.memory_mb, p.threshold_mb)].filter(Boolean).join('　');
  }
  const desc = isOps ? k?.ops : (k?.cust ?? k?.ops);

  let link: { href: string; label: string } | null = null;
  if (isOps && orderId) link = { href: `/orders?q=${encodeURIComponent(orderId)}`, label: t.openOrder };
  else if (isOps && alert.kind === 'daily_undispensed_digest') {
    // S400: その顧客の、未排出の注文だけを出す
    const cid = str(alert.customer_id);
    link = { href: `/sales-events?undispensed=1${cid ? `&customer_id=${encodeURIComponent(cid)}` : ''}`, label: t.openOrders };
  } else if (isOps && alert.kind === 'qr_missing' && str(p.device_id)) {
    link = { href: `/devices/${encodeURIComponent(str(p.device_id))}`, label: t.openDevice };
  }

  return (
    <div className="flex gap-2.5 border-b px-4 py-3 last:border-b-0">
      <span className={`w-[3px] shrink-0 rounded-sm ${bar}`} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[13.5px] font-bold leading-snug">{title}</span>
          <span className="shrink-0 whitespace-nowrap text-[11px] text-muted-foreground">{fmtWhen(alert.ts_ms, t.locale)}</span>
        </div>
        {(customer || meta) && (
          <div className="mt-0.5 text-xs text-foreground/80">
            {customer && <div>{customer}</div>}
            {meta && <div>{meta}</div>}
          </div>
        )}
        {desc && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{desc}</p>}
        {k?.why && radioPlausible(p.reason) && <p className="mt-0.5 text-xs text-foreground/80">{k.why}</p>}
        {link && (
          // S400: 同じ画面を開いていても絞り込みが効くよう、ページを開き直す（<a> で普通に移動）
          <a href={link.href} onClick={onNavigate} className="mt-1 inline-block text-xs font-medium text-[#b4472c] hover:underline">
            {link.label}
          </a>
        )}
      </div>
    </div>
  );
}
