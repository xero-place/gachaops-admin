'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, ApiError } from '@/lib/api';
import { fmtDate, fmtOrderAmount } from '@/lib/format';
import type { Order } from '@/types/domain';
import { tr } from '@/i18n/tr';
import { useLocale } from '@/store/useLocale';

/** 返金を送ったあと、決済会社の返事が途切れた注文を確かめる窓 */
export function RefundCheckDialog({ order, onClose, onChange, onRefund }: {
  order: Order;
  onClose: () => void;
  onChange: (o: Order) => void;
  onRefund: (o: Order) => void;
}) {
  const ja = useLocale((s) => s.locale) !== 'en';
  const [now, setNow] = useState(order);
  const [sentAt] = useState(order.refund_unconfirmed_at);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [part, setPart] = useState(false);
  const refunded = now.status === 'refunded';
  // PayPay は決済会社の検索に出てこない注文がある。決済会社の画面で確かめて、記録だけできるようにする
  const canMark = !part && (order.payment_provider ?? '').toLowerCase() === 'veritrans' && now.status === 'paid' && !!now.refund_unconfirmed_at;
  const notDone = now.status === 'paid' && !now.refund_unconfirmed_at;

  const check = async () => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      const got = await api.post<Order>(`/orders/${encodeURIComponent(order.id)}/refund/check`, {});
      setNow(got);
      onChange(got);
      if (got.status === 'paid' && got.refund_unconfirmed_at) setNote(tr('まだ確認できません。時間をおいて、もう一度確かめてください。'));
    } catch (e) {
      const why = e instanceof ApiError ? e.problem.detail ?? '' : '';
      setPart(/一部だけ/.test(why));
      setNote(/一部だけ/.test(why) ? tr('決済会社で一部だけ返金されています。決済会社の画面で確かめてください。')
        : tr('確かめられませんでした。時間をおいて、もう一度お試しください。'));
    } finally {
      setBusy(false);
    }
  };

  const mark = async () => {
    if (busy) return;
    if (!confirm(tr('決済会社の画面で、返金済みになっていることを確かめましたか？ この注文を返金済みにします。'))) return;
    setBusy(true);
    setNote(null);
    try {
      const got = await api.post<Order>(`/orders/${encodeURIComponent(order.id)}/refund`, { reason: null, manual: true, restore_stock: false });
      setNow(got);
      onChange(got);
    } catch {
      setNote(tr('返金済みにできませんでした。もう一度お試しください。'));
    } finally {
      setBusy(false);
    }
  };

  const rows: [string, string][] = [
    [tr('注文ID'), order.id],
    [tr('マシン'), order.device_name],
    [tr('金額'), fmtOrderAmount(order)],
    ...(sentAt ? [[tr('返金を送った日時'), fmtDate(sentAt)] as [string, string]] : []),
  ];

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>{refunded ? tr('返金済みでした') : notDone ? tr('返金されていませんでした') : tr('返金の確認')}</DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-foreground">
            {refunded ? tr('お客様への返金は完了しています。この注文を返金済みにしました。')
              : notDone ? tr('お金は動いていません。もう一度返金できます。')
                : tr('返金を送りましたが、決済会社の返事が途切れました。返金できたかを確かめてください。')}
          </DialogDescription>
        </DialogHeader>
        <dl className="space-y-1.5 rounded-[10px] border px-4 py-3 text-[13px]">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4">
              <dt className="shrink-0 text-muted-foreground">{k}</dt>
              <dd className="min-w-0 text-right tabular-nums [overflow-wrap:anywhere]">{v}</dd>
            </div>
          ))}
        </dl>
        {refunded && now.stock_restored != null && (
          <p className="text-sm text-muted-foreground">
            {now.stock_restored ? tr('マシン {0} の在庫を1つ戻しました（残り {1}個）。', order.device_name, (now.stock_remaining ?? 0).toLocaleString('ja-JP')) : ja ? now.stock_note : tr('在庫は戻していません。')}
          </p>
        )}
        {note && <p role="alert" className="text-sm text-destructive">{note}</p>}
        {note && canMark && (
          <button type="button" onClick={() => void mark()} disabled={busy}
            className="min-h-[44px] justify-self-start text-left text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-50">
            {tr('決済会社の画面で返金済みを確かめた（記録だけする）')}
          </button>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>{tr('閉じる')}</Button>
          {notDone ? <Button onClick={() => onRefund(now)}>{tr('もう一度返金する')}</Button>
            : !refunded && <Button onClick={() => void check()} disabled={busy}>{busy && <Loader2 className="animate-spin" />}{tr('返金を確かめる')}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
