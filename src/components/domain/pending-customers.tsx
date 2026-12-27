'use client';

// S262b: 「登録待ちの顧客」— 登録リンクは作ったが、まだ本人が登録していない（または承認前の）顧客。
// 弊社が先に準備する・リンクを作り直す・マシンを追加する、ができる。
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Link2, Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AssignDevicesDialog,
  PrepareButton,
  ReissueInviteDialog,
} from '@/components/domain/customer-prep';
import { fmtDate, fmtDateTime, friendlyError, signupAdmin, type PendingCustomer } from '@/lib/signup-admin';
import { tr } from '@/i18n/tr';

function statusLine(c: PendingCustomer): { text: string; strong: boolean } {
  if (c.signup_request?.status === 'pending_approval') return { text: tr('顧客の登録が済みました。承認を待っています。'), strong: true };
  if (c.active_invite) return { text: tr('登録リンクを送付済み（{0} まで有効）', fmtDateTime(c.active_invite.expires_at)), strong: false };
  return { text: tr('有効な登録リンクがありません。作り直して送ってください。'), strong: true };
}

export function PendingCustomersSection() {
  const [items, setItems] = useState<PendingCustomer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [assignFor, setAssignFor] = useState<PendingCustomer | null>(null);
  const [reissueFor, setReissueFor] = useState<PendingCustomer | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setItems(await signupAdmin.pendingCustomers());
    } catch (e) {
      setError(friendlyError(e, 'load'));
      setItems([]);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!error && !notice && (items === null || items.length === 0)) return null;

  return (
    <section aria-labelledby="pending-customers" className="flex flex-col gap-4 rounded-card border bg-card p-5 sm:p-[22px]">
      <h2 id="pending-customers" className="text-[15px] font-bold">{tr('登録待ちの顧客')}</h2>

      {notice && (
        <div role="status" className="rounded-[10px] border border-ok/30 bg-ok/5 px-4 py-3 text-sm text-ok">
          {notice}
        </div>
      )}

      {items === null ? (
        <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {tr('読み込んでいます…')}
        </div>
      ) : error ? (
        <div className="flex flex-col items-start gap-3">
          <div role="alert" className="rounded-[10px] border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm font-bold text-destructive">
            {error}
          </div>
          <Button variant="outline" onClick={load}>{tr('もう一度読み込む')}</Button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-[10px] bg-secondary p-4 text-sm text-foreground/80">{tr('登録待ちの顧客はいません。')}</div>
      ) : (
        <ul className="divide-y border-t">
          {items.map((c) => {
            const st = statusLine(c);
            return (
              <li key={c.customer_id} className="flex flex-wrap items-center justify-between gap-3 py-4 last:pb-0">
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="text-sm font-bold">{c.name}</div>
                  <div className="text-[13px] text-muted-foreground">
                    {tr('作成 {0}・マシン {1}台{2}', fmtDate(c.created_at), c.device_count, c.devices.length > 0 && `（${c.devices.map((d) => d.name).join('、')}）`)}
                  </div>
                  <div className={st.strong ? 'text-[13px] font-bold text-foreground' : 'text-[13px] text-foreground/80'}>
                    {st.text}
                    {c.signup_request?.status === 'pending_approval' && (
                      <Link
                        href={`/customers/invite?request=${encodeURIComponent(c.signup_request.id)}`}
                        className="ml-2 font-bold text-primary underline-offset-4 hover:underline"
                      >
                        {tr('承認する →')}
                      </Link>
                    )}
                  </div>
                </div>
                <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                  <PrepareButton customerId={c.customer_id} customerName={c.name} className="col-span-2" />
                  <Button variant="outline" size="sm" className="col-span-2" onClick={() => setReissueFor(c)}>
                    <Link2 />
                    {tr('登録リンクを作り直す')}
                  </Button>
                  <Button variant="outline" size="sm" className="col-span-2" onClick={() => setAssignFor(c)}>
                    <Plus />
                    {tr('マシンを追加する')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {assignFor && (
        <AssignDevicesDialog
          customerId={assignFor.customer_id}
          customerName={assignFor.name}
          onClose={() => setAssignFor(null)}
          onAssigned={(n) => {
            setNotice(tr('{0} に{1}台のマシンをお渡ししました。', assignFor.name, n));
            setAssignFor(null);
            load();
          }}
        />
      )}
      {reissueFor && (
        <ReissueInviteDialog
          customerId={reissueFor.customer_id}
          customerName={reissueFor.name}
          onClose={(changed) => {
            setReissueFor(null);
            if (changed) load();
          }}
        />
      )}
    </section>
  );
}
