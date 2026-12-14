'use client';

// S408: 運営 > 顧客 >「お振込先」。確認待ち → 使わないとした → 伝えてある → まだ答えていない → 登録済み の順。
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { AppShell } from '@/components/layout/app-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StaffOnly } from '@/components/domain/staff-only';
import { PayoutAccountForm } from '@/components/domain/payout-account-form';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { usePageT } from '@/i18n/usePageT';
import { payoutDict } from '@/i18n/ns/payout';
import {
  accountLine, dayLabel, errorText, fieldErrors, payoutApi, typeLabel,
  type ConfirmMethod, type PayoutAccount, type PayoutInput, type PayoutListItem,
} from '@/lib/payout';

export default function PayoutListPage() {
  const t = usePageT(payoutDict);
  return (
    <AppShell title={t.listTitle} back={{ href: '/customers', label: t.backToCustomers }}>
      <StaffOnly>
        <PayoutList />
      </StaffOnly>
    </AppShell>
  );
}

const DOT: Record<PayoutListItem['state'], string> = {
  pending: 'bg-amber-600', rejected: 'bg-red-600', shared: 'bg-green-700', none: 'bg-gray-400', active: 'bg-green-700',
};

function PayoutList() {
  const t = usePageT(payoutDict);
  const [items, setItems] = useState<PayoutListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<PayoutListItem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await payoutApi.list();
      setItems(r);
      setOpen((cur) => (cur ? r.find((x) => x.customer_id === cur.customer_id) ?? null : null));
    } catch (e) {
      setError(errorText(e, t.loadFailed));
    } finally {
      setLoading(false);
    }
  }, [t.loadFailed]);
  useEffect(() => { void load(); }, [load]);

  const stateLabel = (s: PayoutListItem['state']) =>
    ({ pending: t.sPending, rejected: t.sRejected, shared: t.sShared, none: t.sNone, active: t.sActive })[s];
  const count = (s: PayoutListItem['state']) => items.filter((x) => x.state === s).length;
  const shown = (x: PayoutListItem): PayoutAccount | null => x.pending ?? x.active ?? null;
  const when = (x: PayoutListItem) => x.pending?.created_at ?? x.active?.decided_at ?? x.answered_at ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{t.listDesc}</p>
          {!loading && <p className="mt-1 text-sm">{t.countLine(count('pending'), count('rejected'), count('shared'), count('none'))}</p>}
        </div>
        <Button variant="outline" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
        </Button>
      </div>
      {error && <p className="text-sm text-red-700 dark:text-red-400">{error}</p>}

      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <th className="px-4 py-3 font-medium">{t.colCustomer}</th>
              <th className="px-4 py-3 font-medium">{t.colState}</th>
              <th className="px-4 py-3 font-medium">{t.colAccount}</th>
              <th className="px-4 py-3 font-medium">{t.colDate}</th>
              <th className="px-4 py-3 font-medium text-right">{t.colMachines}</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {items.map((x) => {
              const a = shown(x);
              return (
                <tr key={x.customer_id} className="border-b last:border-0 align-middle">
                  <td className="px-4 py-3 whitespace-nowrap">{x.customer_name}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={`mr-2 inline-block h-1.5 w-1.5 rounded-full align-middle ${DOT[x.state]}`} />{stateLabel(x.state)}
                  </td>
                  <td className="px-4 py-3">{a ? accountLine(a, t.ja) : '—'}</td>
                  <td className="px-4 py-3 whitespace-nowrap tabular-nums">{dayLabel(when(x), t.ja)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{t.machines(x.qr_devices)}</td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" onClick={() => setOpen(x)} className="font-medium text-[#b4472c] hover:underline whitespace-nowrap">
                      {x.state === 'shared' || x.state === 'none' || x.state === 'rejected' ? t.record : t.open}
                    </button>
                  </td>
                </tr>
              );
            })}
            {!loading && items.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">{t.empty}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {open && <Detail item={open} onClose={() => setOpen(null)} onChanged={() => void load()} />}
    </div>
  );
}

function Detail({ item, onClose, onChanged }: { item: PayoutListItem; onClose: () => void; onChanged: () => void }) {
  const t = usePageT(payoutDict);
  const [mode, setMode] = useState<'view' | 'confirm' | 'reject' | 'record'>('view');
  const [method, setMethod] = useState<ConfirmMethod | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setError(null); setErrors({});
    try { await f(); onChanged(); setMode('view'); }
    catch (e) { setErrors(fieldErrors(e)); setError(errorText(e, t.loadFailed)); }
    finally { setBusy(false); }
  };

  const methods: [ConfirmMethod, string][] = [
    ['phone', t.mPhone], ['in_person', t.mInPerson], ['document', t.mDocument], ['other', t.mOther],
  ];

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-[560px] max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{mode === 'record' ? t.recordTitle(item.customer_name) : t.detailTitle(item.customer_name)}</DialogTitle>
          {mode === 'record' && <DialogDescription>{t.recordLead}</DialogDescription>}
          {mode === 'record' && item.pending && <p className="text-xs text-amber-800 dark:text-amber-300">{t.recordOverPending}</p>}
          {mode === 'confirm' && <DialogDescription>{t.confirmLead}</DialogDescription>}
          {mode === 'reject' && <DialogDescription>{t.rejectLead}</DialogDescription>}
        </DialogHeader>

        {mode === 'record' ? (
          <PayoutAccountForm
            onSubmit={(v: PayoutInput) => void run(() => payoutApi.save(v, item.customer_id))}
            onCancel={() => setMode('view')}
            submitLabel={t.recordDo}
            busy={busy}
            errors={errors}
            error={error}
          />
        ) : (
          <div className="space-y-4 text-sm">
            {item.answer === 'shared' && (
              <p className="text-xs text-muted-foreground">{t.answeredBy(item.answered_by_name ?? '—', dayLabel(item.answered_at, t.ja))}（{t.sShared}）</p>
            )}
            {item.pending && (
              <Block
                title={`${t.sPending}：${t.newAccount}`}
                a={item.pending}
                sub={t.requestedBy(item.pending.created_by_name ?? '—', dayLabel(item.pending.created_at, t.ja))}
              />
            )}
            {item.active && (
              <Block
                title={t.currentAccount}
                a={item.active}
                sub={item.active.decided_at ? t.confirmedBy(item.active.decided_by_name ?? '—', dayLabel(item.active.decided_at, t.ja)) : undefined}
              />
            )}
            {item.rejected && !item.pending && (
              <Block
                title={t.rejectedBlock}
                a={item.rejected}
                sub={t.requestedBy(item.rejected.created_by_name ?? '—', dayLabel(item.rejected.created_at, t.ja))}
              />
            )}
            {!item.active && !item.pending && !item.rejected && item.answer !== 'shared' && (
              <p className="text-xs text-muted-foreground">{t.sNone}</p>
            )}
            {!item.active && item.pending && item.answer === 'shared' && (
              <p className="text-xs text-muted-foreground">{t.currentAccount}：{t.currentShared}</p>
            )}

            {mode === 'confirm' && item.pending && (
              <div className="space-y-2 rounded-md border p-3">
                <p className="font-medium">{t.confirmTitle}</p>
                <p className="text-xs text-muted-foreground">{method ? t.method : t.pickMethod}</p>
                <div className="space-y-1">
                  {methods.map(([k, label]) => (
                    <label key={k} className="flex items-center gap-2 text-sm">
                      <input type="radio" name="method" checked={method === k} onChange={() => setMethod(k)} />
                      {label}
                    </label>
                  ))}
                </div>
                <label className="block text-xs text-muted-foreground pt-1">{t.note}</label>
                <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
              </div>
            )}
            {mode === 'reject' && <p className="rounded-md border p-3 font-medium">{t.rejectTitle}</p>}
            {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
          </div>
        )}

        {mode !== 'record' && (
          <DialogFooter className="flex-wrap gap-2 sm:space-x-0">
            {mode === 'view' && (
              <>
                <Button variant="outline" onClick={() => setMode('record')}>{t.record}</Button>
                {item.pending && <Button variant="outline" onClick={() => setMode('reject')}>{t.rejectDo}</Button>}
                {item.pending && <Button onClick={() => setMode('confirm')}>{t.confirmDo}</Button>}
              </>
            )}
            {mode === 'confirm' && item.pending && (
              <>
                <Button variant="outline" onClick={() => setMode('view')} disabled={busy}>{t.cancel}</Button>
                <Button onClick={() => { if (method) void run(() => payoutApi.confirm(item.pending!.id, method, note)); }} disabled={busy || !method || (method === 'other' && !note.trim())}>
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t.confirmDo}
                </Button>
              </>
            )}
            {mode === 'reject' && item.pending && (
              <>
                <Button variant="outline" onClick={() => setMode('view')} disabled={busy}>{t.cancel}</Button>
                <Button variant="destructive" onClick={() => void run(() => payoutApi.reject(item.pending!.id))} disabled={busy}>
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t.rejectDo}
                </Button>
              </>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

// 口座1つ分。番号は「表示」を押したときだけ取りに行き、30秒で隠す。
function Block({ title, a, sub }: { title: string; a: PayoutAccount; sub?: string }) {
  const t = usePageT(payoutDict);
  const [full, setFull] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => { setFull(null); }, [a.id]);

  const reveal = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await payoutApi.reveal(a.id);
      setFull(r.account_number);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setFull(null), 30000);
    } catch (e) { setErr(errorText(e, t.loadFailed)); }
    finally { setBusy(false); }
  };

  const rows: [string, string][] = [
    [t.kBank, `${a.bank_name}（${a.bank_code}）`],
    [t.kBranch, `${a.branch_name}（${a.branch_code}）`],
    [t.kAccount, `${typeLabel(a.account_type, t.ja)}　${full ?? `＊＊＊＊${a.last3}`}`],
    [t.kHolder, a.holder_kana],
  ];
  return (
    <div className="space-y-2 rounded-md border p-3">
      <p className="font-medium">{title}</p>
      <dl className="grid grid-cols-[6em_minmax(0,1fr)] gap-x-3 gap-y-1">
        {rows.map(([k, x]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="min-w-0 break-words tabular-nums">{x}</dd>
          </div>
        ))}
      </dl>
      {!a.name_checked && <p className="text-xs text-amber-800 dark:text-amber-300">{t.nameUnchecked}</p>}
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => (full ? setFull(null) : void reveal())} disabled={busy} className="text-xs font-medium text-[#b4472c] hover:underline">
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : full ? t.hide : t.reveal}
        </button>
        <span className="text-[11px] text-muted-foreground">{t.revealNote}</span>
      </div>
      {err && <p className="text-xs text-red-700 dark:text-red-400">{err}</p>}
    </div>
  );
}
