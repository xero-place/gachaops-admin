'use client';

// S438: ラリーのブース（台）ごとのミッション・スタンプ・回せる回数・スタッフ用のリンク
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { chars, errText, num, type Dict, type Mission } from './shared';

const digits = (v: string) => v.normalize('NFKC').replace(/[^0-9]/g, '').slice(0, 6);

const MAX_IMAGE = 2 * 1024 * 1024;

export function Booths({ rallyId, t, canWrite }: { rallyId: string; t: Dict; canWrite: boolean }) {
  const [list, setList] = useState<Mission[] | null>(null);
  const [err, setErr] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr(false);
    try {
      setList(await api.get<Mission[]>(`/rallies/${encodeURIComponent(rallyId)}/missions`));
    } catch {
      setErr(true);
    }
  }, [rallyId]);

  useEffect(() => { void load(); }, [load]);

  const replace = (m: Mission) => setList((cur) => (cur ?? []).map((x) => (x.device_id === m.device_id ? m : x)));

  const todayText = (m: Mission) => {
    if (m.limit_kind === 'daily' && m.limit_n) return `${num(m.today)} / ${num(m.limit_n)}`;
    if (m.limit_kind === 'total' && m.left != null) return t.todayLeft(num(m.today), num(m.left));
    return num(m.today);
  };

  return (
    <div className="space-y-3">
      <div className="text-sm font-medium">{t.booths}</div>
      {err ? (
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          {t.loadFailed}
          <Button variant="outline" size="sm" onClick={() => void load()}>{t.reload}</Button>
        </div>
      ) : !list ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t.loading}</div>
      ) : (
        <div className="overflow-hidden rounded-[14px] border">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem]">
            <div>{t.boothCol}</div><div className="hidden sm:block">{t.missionCol}</div><div className="text-right">{t.todayCol}</div>
          </div>
          {list.map((m) => {
            const on = open === m.device_id;
            return (
              <div key={m.device_id} className="border-t">
                <button
                  type="button"
                  onClick={() => setOpen(on ? null : m.device_id)}
                  aria-expanded={on}
                  className={cn('grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-left transition-colors sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem]',
                    on ? 'bg-muted' : 'hover:bg-accent/60')}
                >
                  <div className="min-w-0 break-words text-left text-sm font-medium">
                    {m.label}
                    {(m.machines?.length ?? 0) > 1 && (
                      <div className="mt-0.5 text-xs font-normal text-muted-foreground">{m.machines!.map((x) => x.name).join('　')}</div>
                    )}
                  </div>
                  <div className="col-span-2 row-start-2 break-words text-left text-sm text-muted-foreground sm:col-span-1 sm:row-start-1 sm:col-start-2">
                    {m.title || t.noMission}
                  </div>
                  <div className="text-right text-sm tabular-nums sm:col-start-3 sm:row-start-1">{todayText(m)}</div>
                </button>
                {on && <BoothEditor key={m.device_id} rallyId={rallyId} m={m} t={t} canWrite={canWrite} onSaved={replace} onClose={() => setOpen(null)} />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CopyRow({ value, t, extra }: { value: string; t: Dict; extra?: React.ReactNode }) {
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
      <Input value={value} readOnly onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 basis-56 text-muted-foreground" />
      <Button variant="outline" onClick={() => void copy()} className="w-[104px] shrink-0">{copied ? t.copied : t.copy}</Button>
      {extra}
    </div>
  );
}

function BoothEditor({ rallyId, m, t, canWrite, onSaved, onClose }: {
  rallyId: string; m: Mission; t: Dict; canWrite: boolean; onSaved: (m: Mission) => void; onClose: () => void;
}) {
  const [title, setTitle] = useState(m.title ?? '');
  const [note, setNote] = useState(m.note ?? '');
  const [bLabel, setBLabel] = useState(m.button_label ?? '');
  const [bUrl, setBUrl] = useState(m.button_url ?? '');
  const [image, setImage] = useState<string | null>(m.stamp_image_url);
  const [preview, setPreview] = useState(m.stamp_url);
  const [kind, setKind] = useState<Mission['limit_kind']>(m.limit_kind);
  const [limit, setLimit] = useState(m.limit_n ? String(m.limit_n) : '');
  const [typing, setTyping] = useState(false);  // 打っている間はカンマを付けない（途中を直すとカーソルが飛ぶため）
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [renewOpen, setRenewOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const base = `/rallies/${encodeURIComponent(rallyId)}/missions/${encodeURIComponent(m.device_id)}`;
  const zeromaru = `${api.baseUrl}/rally/stamp/zeromaru.png`;

  const touch = () => setMsg(null);

  const upload = async (file: File | undefined) => {
    if (!file || uploading) return;
    if (!/\.(png|jpe?g)$/i.test(file.name) && !/^image\/(png|jpeg)$/.test(file.type)) { setMsg({ ok: false, text: t.errImageKind }); return; }
    if (file.size > MAX_IMAGE) { setMsg({ ok: false, text: t.errImageSize }); return; }
    setUploading(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api.post<{ url: string }>(`${base}/image`, fd);
      setImage(r.url);
      setPreview(r.url);
    } catch (e) {
      setMsg({ ok: false, text: errText(e, t, t.errSave) });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const problem = (): string | null => {
    if (chars(title.trim()) > 60 || chars(note.trim()) > 80 || chars(bLabel.trim()) > 30) return t.errTextLong;
    const u = bUrl.trim();
    if (u && (!u.startsWith('https://') || /[\s"<>]/.test(u))) return t.errLink;
    if (kind !== 'none') {
      const n = Number(limit);
      if (!Number.isInteger(n) || n < 1 || n > 100000) return t.errLimit;
    }
    return null;
  };

  const save = async () => {
    if (busy) return;
    const p = problem();
    if (p) { setMsg({ ok: false, text: p }); return; }
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.put<Mission>(base, {
        title: title.trim() || null,
        note: note.trim() || null,
        button_label: bLabel.trim() || null,
        button_url: bUrl.trim() || null,
        stamp_image_url: image,
        limit_kind: kind,
        limit_n: kind === 'none' ? null : Number(limit),
      });
      onSaved(r);
      setMsg({ ok: true, text: t.mSaved });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, t, t.errSave) });
    } finally {
      setBusy(false);
    }
  };

  const renew = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api.post<Mission>(`${base}/staff-link`);
      onSaved(r);
      setRenewOpen(false);
    } catch (e) {
      setMsg({ ok: false, text: errText(e, t, t.errAction) });
      setRenewOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const row = 'grid gap-2 px-4 py-4 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-center sm:gap-6';
  const lbl = 'text-sm font-medium';

  return (
    <div className="divide-y border-t bg-card">
      {canWrite && (
        <>
          <div className={row}>
            <label htmlFor={`mt-${m.device_id}`} className={lbl}>{t.mTitle}</label>
            <Input id={`mt-${m.device_id}`} value={title} maxLength={120} onChange={(e) => { setTitle(e.target.value); touch(); }} />
          </div>
          <div className={row}>
            <label htmlFor={`mn-${m.device_id}`} className={lbl}>{t.mNote}</label>
            <Input id={`mn-${m.device_id}`} value={note} maxLength={160} onChange={(e) => { setNote(e.target.value); touch(); }} />
          </div>
          <div className={row}>
            <label htmlFor={`mb-${m.device_id}`} className={lbl}>{t.mButton}</label>
            <div className="grid gap-2 sm:grid-cols-[200px_minmax(0,1fr)]">
              <Input id={`mb-${m.device_id}`} value={bLabel} maxLength={60} aria-label={t.mButtonLabel} placeholder={t.mButtonLabel} onChange={(e) => { setBLabel(e.target.value); touch(); }} />
              <Input value={bUrl} maxLength={1000} placeholder="https://" inputMode="url" autoCapitalize="none" aria-label={t.mButton}
                onChange={(e) => { setBUrl(e.target.value); touch(); }} />
            </div>
          </div>
          <div className={row}>
            <div className={lbl}>{t.mStamp}</div>
            <div className="flex flex-wrap items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="" className="h-14 w-14 shrink-0 rounded-full border-2 border-[#e0301e] bg-[#fff5f3] object-contain p-1.5" />
              <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading && <Loader2 className="animate-spin" />}{uploading ? t.mImageUploading : t.mImage}
              </Button>
              {image && (
                <Button variant="ghost" size="sm" onClick={() => { setImage(null); setPreview(zeromaru); touch(); }}>{t.mZeromaru}</Button>
              )}
            </div>
          </div>
          <div className={row}>
            <div className={lbl}>{t.mLimit}</div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex w-full overflow-hidden rounded-[10px] border sm:inline-flex sm:w-auto" role="radiogroup" aria-label={t.mLimit}>
                {([['none', t.limitNone], ['total', t.limitTotal], ['daily', t.limitDaily]] as const).map(([k, label]) => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k}
                    onClick={() => { setKind(k); touch(); }}
                    className={cn('flex-auto whitespace-nowrap border-l px-2 py-2.5 text-[13px] first:border-l-0 sm:flex-none sm:px-4 sm:text-sm', kind === k ? 'bg-foreground font-medium text-background' : 'bg-card hover:bg-accent')}>
                    {label}
                  </button>
                ))}
              </div>
              {kind !== 'none' && (
                <div className="flex items-center gap-2">
                  <Input value={limit && !typing ? num(Number(limit)) : limit} onFocus={(e) => {
                    // Tab で入ったときの全選択を、カンマを外したあとも残す
                    const el = e.currentTarget;
                    const all = el.selectionStart === 0 && el.selectionEnd === el.value.length;
                    flushSync(() => setTyping(true));
                    if (all) el.select();
                  }} onBlur={() => { setLimit(digits); setTyping(false); }}
                    onCompositionEnd={(e) => setLimit(digits(e.currentTarget.value))} inputMode="numeric" aria-label={t.mLimit} className="w-28 text-right tabular-nums"
                    onChange={(e) => {
                      // 日本語入力の変換中に書き換えると数字が二重になるので、確定してから半角にする
                      const v = e.target.value;
                      setLimit((e.nativeEvent as InputEvent).isComposing ? v : digits(v));
                      touch();
                    }} />
                  <span className="text-sm">{t.limitUnit}</span>
                </div>
              )}
            </div>
          </div>
        </>
      )}
      <div className={row}>
        <div className={lbl}>{t.boothQr}</div>
        <div className="min-w-0 space-y-4">
          {(m.machines?.length ? m.machines : [{ device_id: m.device_id, name: '', url: m.booth_url, qr_url: m.booth_qr_url }]).map((x) => (
            <div key={x.device_id} className="min-w-0 space-y-1.5">
              {x.name && <div className="break-words text-sm">{x.name}</div>}
              <CopyRow value={x.url} t={t} extra={
                <a href={x.qr_url} target="_blank" rel="noopener noreferrer"
                  className="inline-flex h-11 shrink-0 items-center rounded-[10px] border bg-card px-4 text-sm font-bold hover:bg-accent">{t.qrOpen}</a>
              } />
            </div>
          ))}
        </div>
      </div>
      {canWrite && m.staff_url && (
        <div className={row}>
          <div className={lbl}>{t.staffLink}</div>
          <CopyRow value={m.staff_url} t={t} extra={
            <Button variant="outline" onClick={() => setRenewOpen(true)} className="shrink-0">{t.renew}</Button>
          } />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 px-4 py-4">
        {canWrite && (
          <Button onClick={() => void save()} disabled={busy || uploading}>
            {busy && <Loader2 className="animate-spin" />}{busy ? t.saving : t.mSave}
          </Button>
        )}
        <Button variant="ghost" onClick={onClose}>{t.close}</Button>
        {msg && <div role={msg.ok ? 'status' : 'alert'} className={cn('min-w-0 text-sm', msg.ok ? 'text-foreground' : 'text-destructive')}>{msg.text}</div>}
      </div>

      <Dialog open={renewOpen} onOpenChange={(o) => { if (!busy) setRenewOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="pr-6">{t.renewAsk}</DialogTitle>
            <DialogDescription>{t.renewNote}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenewOpen(false)} disabled={busy}>{t.cancel}</Button>
            <Button onClick={() => void renew()} disabled={busy}>{busy && <Loader2 className="animate-spin" />}{t.renew}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
