'use client';

import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { tokenStore } from '@/lib/token-store';
import { tr } from '@/i18n/tr';

const MAX = 200;

/** 自分の会社の映像だけ名前を変えられる（弊社はすべて）。サーバーの決まりと同じ */
export function canRename(program: { customer_id?: string | null }): boolean {
  const me = tokenStore.getUser();
  return me?.role === 'lv1_super' || (!!program.customer_id && program.customer_id === me?.customer_id);
}

export function RenameProgramDialog({ program, onClose, onDone }: {
  program: { id: string; name: string };
  onClose: () => void;
  onDone: (name: string) => void;
}) {
  const [name, setName] = useState(program.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next = name.trim();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !next) return;
    if (next === program.name) { onClose(); return; }
    setBusy(true);
    setError(null);
    try {
      const saved = await api.patch<{ name: string }>(`/programs/${program.id}`, { name: next });
      onDone(saved.name ?? next);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 404
        ? tr('この映像は見つかりませんでした。画面を読み込み直してください。')
        : tr('名前を変えられませんでした。もう一度お試しください。'));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{tr('映像の名前を変える')}</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              maxLength={MAX}
              autoFocus
              aria-label={tr('映像の名前')}
              className="text-base"
            />
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{tr('やめる')}</Button>
            <Button type="submit" disabled={busy || !next}>{busy && <Loader2 className="animate-spin" />}{tr('保存する')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
