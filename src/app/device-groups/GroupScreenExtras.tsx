'use client';

import { useRef, useState } from 'react';
import { Hash, Loader2, QrCode } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, ApiError } from '@/lib/api';
import { usePageT } from '@/i18n/usePageT';
import { screenExtrasDict } from '@/i18n/ns/screenExtras';
import { isHttps, type CardPos, type RemainPos } from '../devices/[id]/ScreenExtras';

type Targets = { group: number; customer: number };
type Result = { total: number; changed: number; skipped: { name: string; reason: 'excluded' | 'free' }[] };
type Card = { on: boolean; kind: 'link' | 'image'; link: string; image_url: string | null; caption: string; pos: CardPos };

const MAX_CAPTION = 20;
const MAX_IMAGE = 2 * 1024 * 1024;

// S426: グループの画面から「残りの数」「台の画面の QR」をまとめて変える（1台ずつのタブと同じ中身）
export function GroupScreenExtras({
  part, groupId, groupName, count, onCount, canCustomer, onChanged,
}: {
  part: 'remain' | 'card';
  groupId: string;
  groupName: string;
  count: number;
  onCount: number | null;
  canCustomer: boolean;
  onChanged: () => Promise<void>;
}) {
  const t = usePageT(screenExtrasDict);
  const [open, setOpen] = useState(false);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [scope, setScope] = useState<'group' | 'customer'>('group');
  const [remain, setRemain] = useState<{ on: boolean; pos: RemainPos }>({ on: true, pos: 'top_left' });
  const [card, setCard] = useState<Card>({ on: true, kind: 'link', link: '', image_url: null, caption: '', pos: 'top_right' });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState<Result | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);

  const start = async () => {
    setDone(null);
    setMsg(null);
    setScope('group');
    setTargets(null);
    setOpen(true);
    setLoading(true);
    try {
      setTargets(await api.get<Targets>(`/device-groups/${encodeURIComponent(groupId)}/screen-extras/targets`));
    } catch {
      setMsg(t.loadFailed);
    } finally {
      setLoading(false);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file || saving || uploading || busy.current) return;
    if (!/\.(png|jpe?g)$/i.test(file.name) && !/^image\/(png|jpeg)$/.test(file.type)) { setMsg(t.imageKind); return; }
    if (file.size > MAX_IMAGE) { setMsg(t.imageTooBig); return; }
    busy.current = true;
    setUploading(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api.post<{ url: string }>(`/device-groups/${encodeURIComponent(groupId)}/screen-extras/image`, fd);
      setCard((c) => ({ ...c, image_url: r.url }));
    } catch (e) {
      setMsg(e instanceof ApiError && (e.status === 401 || e.status === 403) ? t.noPermission : t.uploadFailed);
    } finally {
      busy.current = false;
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const problem = (): string | null => {
    if (part !== 'card') return null;
    if (card.caption.trim().length > MAX_CAPTION) return t.captionLong;
    if (card.kind === 'link' && card.link.trim() && !isHttps(card.link)) return t.needHttps;
    if (card.kind === 'link' && card.on && !card.link.trim()) return t.needLink;
    if (card.kind === 'image' && card.on && !card.image_url) return t.needImage;
    return null;
  };

  const n = targets ? (scope === 'customer' ? targets.customer : targets.group) : 0;

  const apply = async () => {
    const p = problem();
    if (p) { setMsg(p); return; }
    if (busy.current || n === 0) return;
    busy.current = true;
    setSaving(true);
    setMsg(null);
    try {
      const body = part === 'remain'
        ? { scope, on: remain.on, pos: remain.pos }
        : { scope, on: card.on, kind: card.kind,
            link: card.kind === 'image' && !isHttps(card.link) ? null : (card.link.trim() || null), image_url: card.image_url,
            caption: card.caption.trim() || null, pos: card.pos };
      const r = await api.post<Result>(`/device-groups/${encodeURIComponent(groupId)}/screen-extras/${part}`, body);
      setDone(r);
      setOpen(false);
      void onChanged().catch(() => undefined);
    } catch (e) {
      setMsg(e instanceof ApiError && (e.status === 401 || e.status === 403) ? t.noPermission : t.groupFailed);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const locked = saving || loading;
  const parts: string[] = [];
  if (onCount !== null && onCount > 0) parts.push(t.groupOn(onCount));
  if (onCount !== null && count - onCount > 0) parts.push(t.groupOff(count - onCount));
  const names = (xs: string[]) => (xs.length > 5 ? `${xs.slice(0, 5).join(t.sep)}${t.sep}${t.more(xs.length - 5)}` : xs.join(t.sep));
  const free = done?.skipped.filter((x) => x.reason === 'free').map((x) => x.name) ?? [];
  const excl = done?.skipped.filter((x) => x.reason === 'excluded').map((x) => x.name) ?? [];
  const Icon = part === 'remain' ? Hash : QrCode;

  const seg = <T extends string>(value: T, opts: { v: T; label: string }[], onPick: (v: T) => void, label: string) => (
    <div className="space-y-2 border-t pt-4">
      <div className="text-sm font-medium">{label}</div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {opts.map((o) => (
          <button key={o.v} type="button" role="radio" aria-checked={value === o.v} disabled={locked} onClick={() => onPick(o.v)}
            className={`min-h-[44px] rounded-[10px] border px-3.5 text-sm disabled:opacity-50 ${value === o.v ? 'border-foreground/80 font-semibold ring-1 ring-foreground/80' : 'border-input text-muted-foreground hover:bg-muted'}`}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="border-t">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 sm:px-[22px]">
        <span className="flex min-w-[64px] items-center gap-2 text-sm font-bold text-foreground">
          <Icon className="h-[18px] w-[18px] text-muted-foreground" aria-hidden="true" />
          {part === 'remain' ? t.groupRemain : t.groupCard}
        </span>
        <span className="min-w-0 flex-[1_1_160px] text-sm text-foreground">
          {parts.length > 0 && (
            <>
              {parts[0]}
              {parts.length > 1 && <span className="ml-2.5 text-[13px] text-muted-foreground">{parts.slice(1).join(t.sep)}</span>}
            </>
          )}
        </span>
        <div className="ml-auto flex flex-wrap gap-2 sm:ml-0">
          <Button variant="outline" className="min-h-[40px] px-3.5" disabled={saving} onClick={() => void start()}>{t.groupChange}</Button>
        </div>
      </div>
      {done && (
        <div className="border-t px-5 py-3 text-sm sm:px-[22px]" role="status">
          {done.changed > 0 && <span className="text-foreground">{t.applied(done.changed)}</span>}
          {free.length > 0 && <span className="block text-[13px] text-muted-foreground">{t.skippedFree(names(free))}</span>}
          {excl.length > 0 && <span className="block text-[13px] text-muted-foreground">{t.skippedExcluded(names(excl))}</span>}
        </div>
      )}

      {open && (
        <Dialog open onOpenChange={(o) => { if (!o && !saving && !uploading) setOpen(false); }}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{part === 'remain' ? t.groupRemainTitle : t.groupCardTitle}</DialogTitle>
              <DialogDescription className="[overflow-wrap:anywhere]">{groupName}</DialogDescription>
            </DialogHeader>
            {loading ? (
              <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : (
              <div className="min-w-0 space-y-4">
                {canCustomer && targets && (
                  <fieldset className="space-y-2">
                    <legend className="mb-2 text-sm font-medium">{t.groupScope}</legend>
                    {(['group', 'customer'] as const).map((s) => (
                      <label key={s}
                        className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[10px] border px-3.5 py-2.5 text-sm ${scope === s ? 'border-foreground/40 bg-muted' : ''}`}>
                        <input type="radio" name={`sx-scope-${part}-${groupId}`} className="h-4 w-4 accent-foreground"
                          checked={scope === s} disabled={locked} onChange={() => setScope(s)} />
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          {s === 'group' ? t.scopeGroup(targets.group) : t.scopeCustomer(targets.customer)}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}

                <div className="flex items-center justify-between gap-4 border-t pt-4">
                  <span className="text-sm font-medium">{t.show}</span>
                  {part === 'remain' ? (
                    <Switch checked={remain.on} disabled={locked} onCheckedChange={(v) => { setRemain({ ...remain, on: v }); setMsg(null); }} aria-label={t.show} />
                  ) : (
                    <Switch checked={card.on} disabled={locked} onCheckedChange={(v) => { setCard({ ...card, on: v }); setMsg(null); }} aria-label={t.show} />
                  )}
                </div>

                {part === 'remain' ? (
                  seg<RemainPos>(remain.pos, [
                    { v: 'top_left', label: t.posTopLeft }, { v: 'top_right', label: t.posTopRight },
                    { v: 'band_right', label: t.posBandRight }, { v: 'band_left', label: t.posBandLeft },
                  ], (v) => setRemain({ ...remain, pos: v }), t.pos)
                ) : (
                  <>
                    {seg<'link' | 'image'>(card.kind, [{ v: 'link', label: t.kindLink }, { v: 'image', label: t.kindImage }],
                      (v) => setCard({ ...card, kind: v }), t.kind)}
                    {card.kind === 'link' ? (
                      <div className="space-y-1.5">
                        <label className="text-sm font-medium" htmlFor={`sx-g-link-${groupId}`}>{t.link}</label>
                        <Input id={`sx-g-link-${groupId}`} inputMode="url" placeholder="https://" maxLength={500} value={card.link} disabled={locked}
                          onChange={(e) => { setCard({ ...card, link: e.target.value }); setMsg(null); }} />
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
                        {card.image_url ? (
                          <div className="flex flex-wrap items-center gap-3">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={card.image_url} alt="" className="h-20 w-20 rounded-lg border object-contain" />
                            <Button size="sm" variant="outline" disabled={locked || uploading} onClick={() => fileRef.current?.click()}>
                              {uploading ? t.imageUploading : t.imageChange}
                            </Button>
                          </div>
                        ) : (
                          <button type="button" disabled={locked || uploading} onClick={() => fileRef.current?.click()}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => { e.preventDefault(); void upload(e.dataTransfer.files?.[0]); }}
                            className="flex h-20 w-full items-center justify-center rounded-xl border-[1.5px] border-dashed border-input px-4 text-center text-sm text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50">
                            {uploading ? <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{t.imageUploading}</span> : t.imageDrop}
                          </button>
                        )}
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium" htmlFor={`sx-g-cap-${groupId}`}>{t.caption}</label>
                      <Input id={`sx-g-cap-${groupId}`} placeholder={t.captionPh} maxLength={MAX_CAPTION} value={card.caption} disabled={locked}
                        onChange={(e) => { setCard({ ...card, caption: e.target.value }); setMsg(null); }} />
                    </div>
                    {seg<CardPos>(card.pos, [{ v: 'top_right', label: t.posTopRight }, { v: 'top_left', label: t.posTopLeft }],
                      (v) => setCard({ ...card, pos: v }), t.pos)}
                  </>
                )}

                {targets && n === 0 && <p className="text-sm text-muted-foreground">{t.groupNone}</p>}
                {msg && <p className="text-sm text-destructive">{msg}</p>}
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" disabled={saving || uploading} onClick={() => setOpen(false)}>{t.cancel}</Button>
              <Button disabled={locked || uploading || !targets || n === 0} onClick={() => void apply()}>
                {saving && <Loader2 className="animate-spin" />}
                {t.apply(n)}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
