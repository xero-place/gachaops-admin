'use client';

// S262: 設定 >「メンバー」。顧客の管理者が、一緒に使う人を招待・取り消しする。
// 弊社スタッフは顧客を選んで同じ操作ができる（?customer_id=）。
import { useCallback, useEffect, useState } from 'react';
import { Loader2, UserPlus } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import {
  ROLE_LABELS,
  fmtDate,
  fmtDateTime,
  friendlyError,
  membersApi,
  roleLabel,
  type Member,
  type PendingMemberInvite,
} from '@/lib/signup-admin';
import { tr } from '@/i18n/tr';

const GRANTABLE_ROLES = ['lv3_operator', 'lv4_viewer', 'lv2_admin'] as const;
const DEFAULT_ROLE = 'lv3_operator';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function MembersSection({ isStaff }: { isStaff: boolean }) {
  const [customers, setCustomers] = useState<{ id: string; name: string }[]>([]);
  const [customerId, setCustomerId] = useState<string>('');
  const [members, setMembers] = useState<Member[]>([]);
  const [pending, setPending] = useState<PendingMemberInvite[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);

  useEffect(() => {
    if (!isStaff) return;
    api
      .get<{ items?: { id: string; name: string }[] } | { id: string; name: string }[]>('/customers?limit=200')
      .then((r) => setCustomers(Array.isArray(r) ? r : (r.items ?? [])))
      .catch(() => setCustomers([]));
  }, [isStaff]);

  const target = isStaff ? customerId || undefined : undefined;
  const canLoad = !isStaff || !!customerId;

  // ★S273: ホームの「メンバーを追加する」から来たとき（?add=member）は、この欄を見せて追加の画面を開く
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const u = new URL(window.location.href);
    if (u.searchParams.get('add') !== 'member') return;
    u.searchParams.delete('add');
    window.history.replaceState(null, '', u.pathname + u.search + u.hash);
    document.getElementById('members')?.scrollIntoView({ block: 'start' });
    if (!isStaff) setInviteOpen(true);
  }, [isStaff]);

  const load = useCallback(async () => {
    if (!canLoad) return;
    setLoading(true);
    setError(null);
    try {
      const r = await membersApi.list(target);
      setMembers(r.items ?? []);
      setPending(r.pending_invites ?? []);
    } catch (e) {
      setError(friendlyError(e, 'load'));
    } finally {
      setLoading(false);
    }
  }, [canLoad, target]);

  useEffect(() => {
    setMembers([]);
    setPending([]);
    setNotice(null);
    load();
  }, [load]);

  const revoke = async (inv: PendingMemberInvite) => {
    if (!window.confirm(tr('{0} への招待を取り消します。届いたメールのリンクは使えなくなります。よろしいですか？', inv.email))) return;
    setRevoking(inv.id);
    try {
      await membersApi.revoke(inv.id, target);
      setNotice(tr('{0} への招待を取り消しました。', inv.email));
      load();
    } catch (e) {
      window.alert(friendlyError(e, 'revoke'));
    } finally {
      setRevoking(null);
    }
  };

  return (
    <section id="members" className="flex scroll-mt-24 flex-col gap-4 rounded-card border bg-card p-5 sm:p-[22px]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-bold">{tr('メンバー')}</h2>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            {tr('一緒に管理画面を使う人を追加できます。招待した人にはメールが届き、本人がパスワードを決めるとすぐに使えるようになります。')}
          </p>
        </div>
        <Button onClick={() => setInviteOpen(true)} disabled={!canLoad}>
          <UserPlus />
          {tr('メンバーを追加する')}
        </Button>
      </div>

      {isStaff && (
        <div className="flex flex-col gap-1.5 sm:max-w-[420px]">
          <label htmlFor="members-customer" className="text-sm font-bold">
            {tr('顧客を選ぶ')}
          </label>
          <select
            id="members-customer"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className="h-11 rounded-[10px] border border-input bg-card px-3 text-[15px]"
          >
            <option value="">{tr('選んでください')}</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {notice && (
        <div role="status" className="rounded-[10px] border border-ok/30 bg-ok/5 px-4 py-3 text-sm text-ok">
          {notice}
        </div>
      )}

      {!canLoad ? null : loading && members.length === 0 ? (
        <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {tr('読み込んでいます…')}
        </div>
      ) : error ? (
        <div className="flex flex-col items-start gap-3">
          <div role="alert" className="rounded-[10px] border border-destructive/30 bg-destructive/5 p-4 text-sm font-bold text-destructive">
            {error}
          </div>
          <Button variant="outline" onClick={load}>
            {tr('もう一度読み込む')}
          </Button>
        </div>
      ) : (
        <>
          <ul className="flex flex-col divide-y rounded-[10px] border">
            {members.length === 0 ? (
              <li className="p-4 text-sm text-muted-foreground">{tr('メンバーはまだいません。')}</li>
            ) : (
              members.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-bold">{m.name || m.email}</span>
                    <span className="break-all text-[13px] text-muted-foreground">{m.email}</span>
                  </div>
                  <div className="flex flex-col items-end gap-0.5 text-[13px] text-muted-foreground">
                    <span className="font-bold text-foreground">{roleLabel(m.role)}</span>
                    <span>{tr('最後のログイン {0}', m.last_login_at ? fmtDateTime(m.last_login_at) : tr('まだありません'))}</span>
                  </div>
                </li>
              ))
            )}
          </ul>

          {pending.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="text-sm font-bold">{tr('招待中（まだ登録していない人）')}</div>
              <ul className="flex flex-col divide-y rounded-[10px] border">
                {pending.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="break-all font-bold">{p.email}</span>
                      <span className="text-[13px] text-muted-foreground">
                        {tr('{0}・リンクの有効期限 {1}', roleLabel(p.role), fmtDate(p.expires_at))}
                      </span>
                    </div>
                    <Button variant="outline" onClick={() => revoke(p)} disabled={revoking === p.id}>
                      {revoking === p.id && <Loader2 className="animate-spin" />}
                      {tr('招待を取り消す')}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {inviteOpen && (
        <InviteMemberDialog
          customerId={target}
          onClose={() => setInviteOpen(false)}
          onInvited={(email) => {
            setInviteOpen(false);
            setNotice(tr('{0} に招待メールを送りました。7日以内にメールのリンクから登録すると、使えるようになります。', email));
            load();
          }}
        />
      )}
    </section>
  );
}

function InviteMemberDialog({
  customerId,
  onClose,
  onInvited,
}: {
  customerId?: string;
  onClose: () => void;
  onInvited: (email: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<string>(DEFAULT_ROLE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError(null);
    const em = email.trim();
    if (!em) return setError(tr('メールアドレスを入力してください。'));
    if (!EMAIL_RE.test(em)) return setError(tr('メールアドレスの形が正しくありません（例：yamada@example.co.jp）。'));
    setBusy(true);
    try {
      await membersApi.invite({ email: em, name: name.trim() || undefined, role }, customerId);
      onInvited(em);
    } catch (e) {
      setError(friendlyError(e, 'member'));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-xl">
        <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
          <DialogHeader>
            <DialogTitle>{tr('メンバーを追加する')}</DialogTitle>
            <DialogDescription>
              {tr('入力したメールアドレスに招待メールが届きます。本人がメールのリンクからパスワードを決めると、すぐに使えるようになります。')}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="mem-email" className="text-sm font-bold">{tr('メールアドレス（必須）')}</label>
            <Input id="mem-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={tr('例：yamada@example.co.jp')} autoFocus />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="mem-name" className="text-sm font-bold">{tr('お名前（任意）')}</label>
            <Input id="mem-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('例：山田 太郎')} />
            <div className="text-[13px] text-muted-foreground">{tr('本人が登録するときに直せます。')}</div>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-bold">{tr('できること')}</legend>
            {GRANTABLE_ROLES.map((r) => {
              const on = role === r;
              return (
                <label
                  key={r}
                  className={cn(
                    'flex min-h-[56px] cursor-pointer items-center gap-3 rounded-[10px] px-4 py-3',
                    on ? 'border-2 border-foreground' : 'border hover:bg-accent',
                  )}
                >
                  <input
                    type="radio"
                    name="mem-role"
                    value={r}
                    checked={on}
                    onChange={() => setRole(r)}
                    className="h-4 w-4 accent-[#111827]"
                  />
                  <span className="flex flex-col">
                    <span className="font-bold">{ROLE_LABELS[r].label}</span>
                    <span className="text-[13px] text-muted-foreground">{ROLE_LABELS[r].desc}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>
          {error && (
            <div role="alert" className="rounded-[10px] border border-destructive/30 bg-destructive/5 p-3 text-sm font-bold text-destructive">
              {error}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              {tr('やめる')}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {tr('招待メールを送る')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
