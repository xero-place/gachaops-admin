'use client';

// src/app/customers/page.tsx
// 運営（lv1_super）専用「顧客」ページ。
// S262: 旧「新規顧客登録」ウィザード（端末の新規登録を含む）は廃止。新しい顧客は /customers/invite の登録リンクから。
// device-groups/page.tsx と同じ作法（AppShell + Card + @/components/ui + tokenStore ガード）。

import { AppShell } from '@/components/layout/app-shell';
import { LoadFailed } from '@/components/domain/load-failed';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { api, auth, ApiError } from '@/lib/api';
import { fmtDay } from '@/lib/format';
import { tokenStore } from '@/lib/token-store';
import Link from 'next/link';
import { AlertTriangle, CalendarX, ChevronRight, Ellipsis, Loader2, Pencil, Search, Trash2, Undo2, UserCheck, UserPlus } from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { usePageT } from '@/i18n/usePageT';
import { customersDict } from '@/i18n/ns/customers';
import { PendingCustomersSection } from '@/components/domain/pending-customers';
import { signupAdmin, startPrepareSession } from '@/lib/signup-admin';
import { CustomerMarketSection } from '@/components/domain/customer-market-section';
import { CustomerRallySection } from '@/components/domain/customer-rally-section';

type CustomerRow = {
  id: string;
  name: string;
  plan: string;
  created_at: string;
  store_count: number;
  device_count: number;
  user_count: number;
  /** S243 レンタル終了 */
  rental_ended_on?: string | null;
  login_locked_from?: string | null;
  login_locked?: boolean;
};

export default function CustomersPage() {
  const t = usePageT(customersDict);
  const role = tokenStore.getUser()?.role;
  const isSuperAdmin = role === 'lv1_super';
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [editTarget, setEditTarget] = useState<CustomerRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CustomerRow | null>(null);
  const [endRentalTarget, setEndRentalTarget] = useState<CustomerRow | null>(null);  // S243
  const [notice, setNotice] = useState<string | null>(null);  // S243
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [failed, setFailed] = useState(false);
  const loadedOnce = useRef(false);  // 一度読めた後の読み直しの失敗では、画面を消さない
  const [waiting, setWaiting] = useState(0);  // 承認待ちの件数
  useEffect(() => {
    if (!isSuperAdmin) return;
    signupAdmin.homeSummary().then((r) => setWaiting(r.pending_signups ?? 0)).catch(() => undefined);
  }, [isSuperAdmin]);
  const [usIds, setUsIds] = useState<Set<string>>(new Set());  // S409: 米国の顧客
  useEffect(() => {
    if (!isSuperAdmin) return;
    api.get<{ customer_id: string; region: string }[]>('/customer-markets')
      .then((r) => setUsIds(new Set(r.filter((x) => x.region === 'us').map((x) => x.customer_id))))
      .catch(() => setUsIds(new Set()));
  }, [isSuperAdmin, editTarget]);
  const router = useRouter();
  const [impersonating, setImpersonating] = useState<string | null>(null);

  // S157: enter a customer's admin console by impersonating their admin user.
  const onOperateAs = async (cid: string) => {
    setImpersonating(cid);
    try {
      const res = await api.get<{ items?: { id: string; role: string; store_id?: string | null }[] } | { id: string; role: string; store_id?: string | null }[]>(
        `/users?customer_id=${encodeURIComponent(cid)}&limit=200`,
      );
      const list = Array.isArray(res) ? res : (res.items ?? []);
      if (list.length === 0) {
        // S409c: アカウントがまだ無い顧客（スクリプトで作った「米国テスト」など）は、
        //   登録待ちの顧客と同じ「この顧客として準備する」の形で入る（隠しユーザ・ログイン不可・一覧に出ない）。
        //   国内の顧客は今までどおり（隠しユーザを作らない）。
        if (!usIds.has(cid)) {
          alert(t.noUsersToOperate);
          return;
        }
        const name = customers.find((c) => c.id === cid)?.name ?? '';
        try {
          await startPrepareSession(cid, name);
        } catch (e) {
          alert(e instanceof ApiError ? (e.problem.detail || e.problem.title || t.impersonateFailed) : t.impersonateFailed);
          return;
        }
        if (typeof window !== 'undefined') window.location.href = '/';
        else router.replace('/');
        return;
      }
      // Prefer a lv2_admin; otherwise fall back to the first user.
      const target = list.find((u) => u.role === 'lv2_admin' && !u.store_id) ?? list.find((u) => u.role === 'lv2_admin') ?? list[0];
      await auth.impersonate(target.id);
      if (typeof window !== 'undefined') window.location.href = '/';
      else router.replace('/');
    } catch (e) {
      console.error('[operate-as] failed:', e);
      alert(t.impersonateFailed);
    } finally {
      setImpersonating(null);
    }
  };

  const loadCustomers = useCallback(async () => {
    if (!isSuperAdmin) { setLoading(false); return; }
    try {
      const res = await api.get<{ items?: CustomerRow[] } | CustomerRow[]>('/customers?limit=200');
      const arr = Array.isArray(res) ? res : (res.items ?? []);
      setCustomers(arr);
      loadedOnce.current = true;
      setFailed(false);
    } catch {
      if (!loadedOnce.current) setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  // S243: レンタル終了の取り消し（ログイン停止の解除）
  const onReopenRental = useCallback(async (c: CustomerRow) => {
    if (!window.confirm(t.reopenRentalConfirm)) return;
    try {
      await api.post(`/customers/${c.id}/reopen-rental`, {});
      setNotice(null);
      await loadCustomers();
    } catch (e) {
      const msg = e instanceof ApiError ? (e.problem.detail || e.problem.title) : String(e);
      window.alert(t.reopenRentalFailed(msg));
    }
  }, [loadCustomers, t]);

  const word = search.trim().toLowerCase();
  const shown = customers.filter((c) => c.name.toLowerCase().includes(word));

  return (
    <AppShell
      title={t.title}
      breadcrumb={[t.home, t.title]}
      actions={isSuperAdmin && (
        <>
          <Button asChild variant="outline" className="max-sm:hidden"><Link href="/customers/payout">{t.payoutLink}</Link></Button>
          <Button asChild className="max-sm:h-10 max-sm:w-10 max-sm:px-0">
            <Link href="/customers/invite"><UserPlus /><span className="max-sm:sr-only">{t.newCustomer}</span></Link>
          </Button>
        </>
      )}
    >
      <div className="space-y-4">
        {isSuperAdmin && (
          <Link href="/customers/approvals" className="flex min-h-[56px] items-center gap-3 rounded-card border bg-card px-5 text-sm transition-colors hover:border-foreground/25 sm:px-6">
            <UserCheck className={`h-[18px] w-[18px] shrink-0 ${waiting > 0 ? 'text-primary' : 'text-muted-foreground'}`} aria-hidden="true" />
            <span className={waiting > 0 ? 'font-bold' : ''}>{t.approvalsLink}</span>
            {waiting > 0 && <b className="tabular-nums text-primary">{t.countOf(waiting)}</b>}
            <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </Link>
        )}
        {isSuperAdmin && <Button asChild variant="outline" className="w-full sm:hidden"><Link href="/customers/payout">{t.payoutLink}</Link></Button>}

        {notice && (
          <div role="status" className="rounded-[10px] border bg-card px-5 py-3.5 text-[13px] font-bold text-ok">
            {notice}
          </div>
        )}

        {/* S262b: 登録待ちの顧客（弊社が先に準備できる） */}
        {isSuperAdmin && <PendingCustomersSection />}

        {!isSuperAdmin ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              {t.operatorOnly}
            </CardContent>
          </Card>
        ) : loading ? (
          <Card>
            <CardContent className="flex items-center justify-center py-10 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />{t.loading}
            </CardContent>
          </Card>
        ) : failed ? <LoadFailed /> : (
          <>
            <div className="relative w-full sm:w-[260px]">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t.searchPh} aria-label={t.searchPh} className="pl-9" />
            </div>
            <Card className="rounded-none border-x-0 border-t-0 bg-transparent">
              <div className="hidden h-11 grid-cols-[minmax(0,1fr)_90px_90px_100px_260px] items-center gap-4 border-b border-input text-[13px] text-muted-foreground xl:grid">
                <span>{t.title}</span><span>{t.machines}</span><span>{t.stores}</span><span>{t.users}</span><span />
              </div>
              {shown.length === 0 ? (
                <p className="px-6 py-12 text-center text-sm text-muted-foreground">{customers.length === 0 ? t.noCustomers : t.noMatch}</p>
              ) : (
                <ul className="divide-y">
                  {shown.map((c) => (
                    <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-4 text-[13px] max-xl:first:border-t xl:grid-cols-[minmax(0,1fr)_90px_90px_100px_260px]">
                      <div className="min-w-0 max-xl:order-1">
                        <span className="text-sm font-bold [overflow-wrap:anywhere]">{c.name}</span>
                        {usIds.has(c.id) && <span className="ml-2 text-xs text-muted-foreground">{t.usMarker}</span>}
                        {c.rental_ended_on && (
                          <span className={`mt-0.5 block text-xs font-bold ${c.login_locked ? 'text-destructive' : 'text-warn'}`}>
                            {c.login_locked ? t.rentalLockedBadge : t.rentalEndedBadge(fmtDay(c.rental_ended_on))}
                          </span>
                        )}
                        {c.rental_ended_on && !c.login_locked && c.login_locked_from && (
                          <span className="block text-xs text-muted-foreground">{t.rentalLockFrom(fmtDay(c.login_locked_from))}</span>
                        )}
                      </div>
                      <div className="flex gap-x-4 text-muted-foreground max-xl:order-3 xl:contents xl:text-foreground">
                        <span className="tabular-nums"><span className="mr-1 xl:hidden">{t.machines}</span>{t.unitMachines(c.device_count ?? 0)}</span>
                        <span className="tabular-nums"><span className="mr-1 xl:hidden">{t.stores}</span>{t.unitStores(c.store_count ?? 0)}</span>
                        <span className="tabular-nums"><span className="mr-1 xl:hidden">{t.users}</span>{t.unitUsers(c.user_count ?? 0)}</span>
                      </div>
                      <div className="flex items-center justify-end gap-2 max-xl:contents">
                        <Button variant="outline" size="sm" className="max-xl:order-4 max-xl:col-span-2" onClick={() => onOperateAs(c.id)} disabled={impersonating === c.id}>
                          {impersonating === c.id && <Loader2 className="animate-spin" />}{t.operateAs}
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button type="button" aria-label={`${c.name} ${t.more}`} className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-accent hover:text-foreground max-xl:order-2">
                              <Ellipsis className="h-[18px] w-[18px]" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => setEditTarget(c)}><Pencil className="mr-2.5 h-4 w-4" />{t.edit}</DropdownMenuItem>
                            {c.rental_ended_on
                              ? <DropdownMenuItem onClick={() => onReopenRental(c)}><Undo2 className="mr-2.5 h-4 w-4" />{t.reopenRental}</DropdownMenuItem>
                              : <DropdownMenuItem onClick={() => setEndRentalTarget(c)}><CalendarX className="mr-2.5 h-4 w-4" />{t.endRental}</DropdownMenuItem>}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive" onClick={() => setDeleteTarget(c)}><Trash2 className="mr-2.5 h-4 w-4" />{t.delete}</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </>
        )}
      </div>

      {editTarget && (
        <EditCustomerDialog
          target={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={() => { setEditTarget(null); loadCustomers(); }}
        />
      )}
      {endRentalTarget && (
        <EndRentalDialog
          target={endRentalTarget}
          onClose={() => setEndRentalTarget(null)}
          onDone={(msg) => { setEndRentalTarget(null); setNotice(msg); loadCustomers(); }}
        />
      )}
      {deleteTarget && (
        <DeleteCustomerDialog
          target={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onDeleted={() => { setDeleteTarget(null); loadCustomers(); }}
        />
      )}
    </AppShell>
  );
}

// ★S243 レンタル終了ダイアログ
function EndRentalDialog({
  target, onClose, onDone,
}: {
  target: CustomerRow;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const t = usePageT(customersDict);
  const [endOn, setEndOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 最終振込日の翌日（＝翌々月1日）を画面上でも先に見せる
  const lockFrom = (() => {
    const base = endOn ? new Date(`${endOn}T00:00:00`) : new Date();
    if (Number.isNaN(base.getTime())) return '';
    const d = new Date(base.getFullYear(), base.getMonth() + 2, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  })();

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ returned_count: number; login_locked_from: string }>(
        `/customers/${target.id}/end-rental`,
        endOn ? { end_on: endOn } : {},
      );
      onDone(t.endRentalDone(res.returned_count ?? 0, fmtDay(res.login_locked_from || lockFrom)));
    } catch (e) {
      const msg = e instanceof ApiError ? (e.problem.detail || e.problem.title) : String(e);
      setError(t.endRentalFailed(msg));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.endRentalTitle}</DialogTitle>
          <DialogDescription>{target.name}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          <p className="text-xs text-muted-foreground">{t.endRentalDesc}</p>
          <div className="space-y-1.5">
            <label className="text-xs font-medium">{t.endRentalDate}</label>
            <Input type="date" value={endOn} onChange={(e) => setEndOn(e.target.value)} />
            <div className="text-xs text-muted-foreground">{t.endRentalDateNote}</div>
          </div>
          <div className="space-y-1.5 rounded-[10px] bg-secondary p-4 text-[13px]">
            <div>{t.endRentalReturn(target.device_count ?? 0)}</div>
            {lockFrom && <div>{t.endRentalLock(fmtDay(lockFrom))}</div>}
            <div className="text-xs text-muted-foreground">{t.endRentalLockNote}</div>
          </div>
          {error && (
            <div className="text-[13px] font-bold text-destructive">
              {error}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t.cancel}</Button>
          <Button onClick={run} disabled={busy} className="gap-1.5">
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{t.endRentalDo}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteCustomerDialog({
  target,
  onClose,
  onDeleted,
}: {
  target: CustomerRow;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const t = usePageT(customersDict);
  const [confirmText, setConfirmText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 端末/売上がある顧客はサーバ側ガードで削除不可。ここでも端末数>0なら事前に注意喚起。
  const hasDevices = (target.device_count ?? 0) > 0;
  const canDelete = confirmText.trim() === target.name.trim() && !submitting;

  async function remove() {
    setSubmitting(true);
    setError(null);
    try {
      await api.delete(`/customers/${target.id}`);
      onDeleted();
    } catch (e) {
      const msg = e instanceof ApiError
        ? (e.problem?.detail || e.problem?.title || e.message)
        : (e instanceof Error ? e.message : String(e));
      setError(msg);
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.deleteTitle}</DialogTitle>
          <DialogDescription>{target.name}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="flex items-start gap-2 rounded-[10px] bg-destructive/5 p-4 text-[13px] text-destructive">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            <div className="space-y-1">
              <div><strong>{target.name}</strong>{t.deletePre}</div>
              <div>{t.deleteStoresUsers(target.store_count ?? 0, target.user_count ?? 0)}</div>
              {hasDevices && (
                <div>{t.deleteHasDevices(target.device_count ?? 0)}</div>
              )}
            </div>
          </div>
          <Field label={t.confirmNameLabel(target.name)}>
            <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder={target.name} />
          </Field>
          {error && (
            <div className="flex items-start gap-2 rounded-[10px] bg-destructive/5 p-3 text-[13px] text-destructive">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={submitting}>{t.cancel}</Button>
          <Button variant="destructive" onClick={remove} disabled={!canDelete}>
            {submitting && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}{t.doDelete}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditCustomerDialog({
  target,
  onClose,
  onSaved,
}: {
  target: CustomerRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = usePageT(customersDict);
  const [name, setName] = useState(target.name);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = name.trim() !== target.name;
  const canSave = name.trim().length > 0 && dirty && !submitting;

  async function save() {
    setSubmitting(true);
    setError(null);
    try {
      await api.put(`/customers/${target.id}`, { name: name.trim() });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t.editTitle}</DialogTitle>
          <DialogDescription>{target.name}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <Field label={t.custNameLabelPlain}>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
          </Field>
          <div className="flex justify-end">
            <Button onClick={save} disabled={!canSave}>
              {submitting && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}{t.save}
            </Button>
          </div>
          {error && (
            <div className="flex items-start gap-2 rounded-[10px] bg-destructive/5 p-3 text-[13px] text-destructive">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>
        {/* S409: 国と入金先（名前とは別に保存する） */}
        <CustomerMarketSection customerId={target.id} />
        <CustomerRallySection customerId={target.id} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={submitting}>{t.close}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label className="text-sm text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}
