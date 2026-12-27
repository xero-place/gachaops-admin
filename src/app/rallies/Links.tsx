'use client';

// S461: ブースに貼る QR と、スタッフに送るリンク
import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { errText, type Dict, type Mission } from './shared';

export type LinkKind = 'qr' | 'staff';

export function CopyRow({ value, t, label, extra }: { value: string; t: Dict; label: string; extra?: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch { /* コピーできないブラウザ */ }
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Input value={value} readOnly aria-label={label} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 basis-56 text-muted-foreground" />
      <Button variant="outline" onClick={() => void copy()} className="min-w-[104px] shrink-0">{copied ? t.copied : t.copy}</Button>
      {extra}
    </div>
  );
}

export function LinksDialog({ kind, list, rallyId, t, onClose, onSaved }: {
  kind: LinkKind | null; list: Mission[]; rallyId: string; t: Dict; onClose: () => void; onSaved: (m: Mission) => void;
}) {
  const [ask, setAsk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const renew = async (m: Mission) => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      onSaved(await api.post<Mission>(`/rallies/${encodeURIComponent(rallyId)}/missions/${encodeURIComponent(m.device_id)}/staff-link`));
      setAsk(null);
    } catch (e) {
      setErr(errText(e, t, t.errAction));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={kind !== null} onOpenChange={(o) => { if (!o && !busy) { setAsk(null); setErr(null); onClose(); } }}>
      <DialogContent className="max-h-[calc(100dvh-24px)] overflow-y-auto sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle className="pr-6">{kind === 'staff' ? t.staffLink : t.boothQr}</DialogTitle>
          <DialogDescription>{kind === 'staff' ? t.prepStaffNote : t.prepQrNote}</DialogDescription>
        </DialogHeader>
        <div className="min-w-0 divide-y">
          {list.map((m) => (
            <div key={m.device_id} className="min-w-0 space-y-2.5 py-4 first:pt-1 last:pb-1">
              <div className="text-sm font-bold [overflow-wrap:anywhere]">{m.label}</div>
              {kind === 'staff' ? (
                ask === m.device_id ? (
                  <div className="space-y-3 rounded-[10px] bg-muted p-4 text-sm">
                    <div className="font-bold">{t.renewAsk}</div>
                    <div className="text-muted-foreground">{t.renewNote}</div>
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => void renew(m)} disabled={busy}>{busy && <Loader2 className="animate-spin" />}{t.renew}</Button>
                      <Button variant="outline" onClick={() => setAsk(null)} disabled={busy}>{t.cancel}</Button>
                    </div>
                  </div>
                ) : (
                  <CopyRow value={m.staff_url} t={t} label={`${m.label} ${t.staffLink}`} extra={
                    <Button variant="outline" onClick={() => { setErr(null); setAsk(m.device_id); }} className="shrink-0">{t.renew}</Button>
                  } />
                )
              ) : (m.machines?.length ? m.machines : [{ device_id: m.device_id, name: '', url: m.booth_url, qr_url: m.booth_qr_url }]).map((x) => (
                <div key={x.device_id} className="min-w-0 space-y-1.5">
                  {x.name && <div className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{t.machineNo(x.name)}</div>}
                  <CopyRow value={x.url} t={t} label={`${x.name || m.label} ${t.boothQr}`} extra={
                    <a href={x.qr_url} target="_blank" rel="noopener noreferrer"
                      className="inline-flex h-11 shrink-0 items-center rounded-[10px] border bg-card px-4 text-sm font-bold hover:bg-accent">{t.qrOpen}</a>
                  } />
                </div>
              ))}
            </div>
          ))}
        </div>
        {err && <div role="alert" className="text-sm text-destructive">{err}</div>}
      </DialogContent>
    </Dialog>
  );
}
