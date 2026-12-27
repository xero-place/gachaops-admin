'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Film, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { failText } from './delete-text';
import { tr } from '@/i18n/tr';

export type DeleteKind = 'program' | 'asset';
export type DeleteItem = { id: string; name: string; thumb: string | null; owner: string | null };
type Kept = { id: string; name: string; reason: string };

const UNIT = { get program() { return tr('本'); }, get asset() { return tr('件'); } } as const;
const WORD = { get program() { return tr('映像'); }, get asset() { return tr('映像ファイル'); } } as const;
const count = (n: number, kind: DeleteKind) => `${n.toLocaleString('ja-JP')}${UNIT[kind]}`;

export function PickMark({ on, className }: { on: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2', on ? 'border-primary bg-primary text-primary-foreground' : 'border-[#b9bcc6] bg-card', className)}
    >
      {on && <Check className="h-[18px] w-[18px]" strokeWidth={3} />}
    </span>
  );
}

/** 選んでいる間、画面の下に出しておく帯 */
export function PickBar({ kind, picked, total, onAll, onDelete, onClose }: {
  kind: DeleteKind; picked: number; total: number; onAll: () => void; onDelete: () => void; onClose: () => void;
}) {
  // 小さい画面では、出した時に帯の下が切れることがある。ボタンまで見える所へ送る
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <div ref={ref} className="scroll-mb-3 sticky bottom-3 max-sm:bottom-[calc(72px+env(safe-area-inset-bottom))] z-30 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-card border bg-card px-4 py-3 shadow-[0_12px_32px_-10px_rgba(15,16,32,.35)] sm:px-5">
      <span className="whitespace-nowrap text-[15px] font-bold tabular-nums" aria-live="polite">{tr('{0}を選択中', count(picked, kind))}</span>
      <span className="flex flex-wrap items-center gap-1 sm:gap-2">
        <Button variant="ghost" className="px-3" onClick={onAll}>{picked === total && total > 0 ? tr('選択を外す') : tr('すべて選ぶ')}</Button>
        <Button variant="ghost" className="px-3" onClick={onClose}>{tr('やめる')}</Button>
        <Button onClick={onDelete} disabled={picked === 0}><Trash2 />{tr('削除する')}</Button>
      </span>
    </div>
  );
}

function Rows({ items }: { items: { id: string; name: string; sub?: string | null; thumb?: string | null }[] }) {
  return (
    <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-[10px] border">
      {items.map((x) => (
        <li key={x.id} className="flex items-center gap-3 px-3.5 py-2.5">
          {x.thumb !== undefined && (
            <span className="flex h-[50px] w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[#111111]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {x.thumb ? <img src={x.thumb} alt="" className="h-full w-full object-cover" /> : <Film className="h-4 w-4 text-white/50" />}
            </span>
          )}
          <span className="flex min-w-0 flex-col">
            <span className="break-all text-[15px] font-bold leading-snug">{x.name}</span>
            {x.sub && <span className="text-[13px] leading-snug text-muted-foreground">{x.sub}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function BulkDeleteDialog({ kind, items, onClose, onDeleted }: {
  kind: DeleteKind; items: DeleteItem[]; onClose: () => void; onDeleted: (gone: string[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ deleted: number; kept: Kept[] } | null>(null);
  useEffect(() => { setError(null); }, [items]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const ids = items.map((x) => x.id);
      const r = await api.post<{ deleted_count: number; kept: Kept[] }>(
        kind === 'program' ? '/programs/bulk-delete' : '/assets/bulk-delete',
        kind === 'program' ? { program_ids: ids } : { asset_ids: ids },
      );
      setDone({ deleted: r.deleted_count, kept: r.kept ?? [] });
      const kept = new Set((r.kept ?? []).map((x) => x.id));
      onDeleted(ids.filter((id) => !kept.has(id)));
    } catch (e) {
      setError(e instanceof ApiError ? failText(e.status, e.problem.detail) : failText());
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="flex max-h-[88dvh] max-w-[520px] flex-col">
        <DialogHeader>
          <DialogTitle className="pr-8">
            {!done ? tr('{0}の{1}を削除', count(items.length, kind), WORD[kind]) : done.deleted > 0 ? tr('{0}を削除しました', count(done.deleted, kind)) : done.kept.length > 0 ? tr('削除できませんでした') : tr('すでに削除されています')}
          </DialogTitle>
          <DialogDescription className={done && done.kept.length === 0 ? 'sr-only' : 'text-[15px] leading-relaxed text-foreground'}>
            {!done
              ? items.some((x) => x.owner) ? tr('顧客の画面からも消えます。元に戻せません。') : tr('元に戻せません。')
              : done.kept.length > 0 ? tr('{0}は使っているため残しました。', count(done.kept.length, kind)) : tr('終わりました。')}
          </DialogDescription>
        </DialogHeader>
        {!done
          ? <Rows items={items.map((x) => ({ id: x.id, name: x.name, sub: x.owner, thumb: x.thumb }))} />
          : done.kept.length > 0 && <Rows items={done.kept.map((x) => ({ id: x.id, name: x.name, sub: x.reason }))} />}
        {error && <p role="alert" className="rounded-[10px] bg-destructive/5 px-4 py-3 text-sm font-bold text-destructive">{error}</p>}
        <DialogFooter className="flex-row justify-end">
          {done ? (
            <Button onClick={onClose}>{tr('閉じる')}</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose} disabled={busy}>{tr('やめる')}</Button>
              <Button onClick={run} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Trash2 />}{tr('削除する')}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
