'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { api, ApiError } from '@/lib/api';
import { usePageT } from '@/i18n/usePageT';
import { screenExtrasDict } from '@/i18n/ns/screenExtras';

// S426: 台の画面に出す「残りの数」（在庫タブ）と「QR」（QR・リンク タブ）。P&P の台では何も出さない。

export type RemainPos = 'top_left' | 'top_right' | 'band_right' | 'band_left';
export type CardPos = 'top_right' | 'top_left';
type Remain = { on: boolean; pos: RemainPos };
type CardSet = { on: boolean; kind: 'link' | 'image'; link: string; image_url: string | null; caption: string; pos: CardPos };
type Extras = { excluded: boolean; app_ready: boolean; free_mode: boolean; remain: Remain; card: CardSet };

const MAX_CAPTION = 20;
const MAX_IMAGE = 2 * 1024 * 1024;
export const QR_PNG = `${api.baseUrl}/screen-extras/qr.png`;

export const isHttps = (v: string) => {
  const x = v.trim();
  if (!x || /[\s"<>]/.test(x)) return false;
  try {
    const u = new URL(x);
    return u.protocol === 'https:' && !!u.host && x.startsWith('https://');
  } catch {
    return false;
  }
};

type Raw = {
  excluded: boolean; app_ready: boolean; free_mode: boolean;
  remain: { on: boolean; pos: RemainPos };
  card: { on: boolean; kind: 'link' | 'image'; link: string | null; image_url: string | null; caption: string | null; pos: CardPos };
};
const fromRaw = (r: Raw): Extras => ({
  excluded: !!r.excluded,
  app_ready: !!r.app_ready,
  free_mode: !!r.free_mode,
  remain: { on: !!r.remain.on, pos: r.remain.pos },
  card: { on: !!r.card.on, kind: r.card.kind, link: r.card.link ?? '', image_url: r.card.image_url ?? null, caption: r.card.caption ?? '', pos: r.card.pos },
});

function useExtras(deviceId: string) {
  const [data, setData] = useState<Extras | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      setData(fromRaw(await api.get<Raw>(`/devices/${deviceId}/screen-extras`)));
    } catch {
      setFailed(true);
    }
  }, [deviceId]);
  useEffect(() => { void load(); }, [load]);
  return { data, setData, failed, load };
}

/** その台から最後に届いた画面の画像（マシンの画面タブと同じもの）。無ければ null。 */
function useLatestShot(deviceId: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    api.get<{ url: string | null }>(`/devices/${deviceId}/screenshot/latest`)
      .then((r) => { if (!dead) setUrl(r.url ?? null); })
      .catch(() => undefined);
    return () => { dead = true; };
  }, [deviceId]);
  return url;
}

/** 台の画面の見本。背景はその台の本物の画面（届いていなければ黒）、上に残りの数と QR を台と同じ位置・大きさで重ねる。 */
export function MachineScreen({
  deviceId,
  remain,
  card,
}: {
  deviceId: string;
  remain: { on: boolean; pos: RemainPos; count: number; low: boolean } | null;
  card: { on: boolean; pos: CardPos; src: string | null; caption: string } | null;
}) {
  const t = usePageT(screenExtrasDict);
  const shot = useLatestShot(deviceId);
  const [shotOk, setShotOk] = useState(true);
  useEffect(() => { setShotOk(true); }, [shot]);
  const showCard = !!card?.on && !!card.src;
  const showRemain = !!remain?.on;
  const sameCorner = showCard && showRemain && remain!.pos === card!.pos;
  const remainPlace: Record<RemainPos, string> = {
    top_left: sameCorner ? 'left-[5%] top-[36%]' : 'left-[5%] top-[4%]',
    top_right: sameCorner ? 'right-[5%] top-[36%]' : 'right-[5%] top-[4%]',
    band_right: 'right-[5%] bottom-[15%]',
    band_left: 'left-[5%] bottom-[15%]',
  };
  return (
    <div className="mx-auto w-full max-w-[300px]">
      <div className="relative aspect-[4/5] w-full overflow-hidden rounded-[18px] bg-[#111] shadow-[0_18px_40px_-18px_rgba(15,16,32,.5)]">
        {shot && shotOk && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shot} alt="" className="absolute inset-0 h-full w-full object-cover" onError={() => setShotOk(false)} />
        )}
        {showCard && (
          <div className={`absolute top-[4%] w-[27%] rounded-[9px] bg-white p-[2.5%] text-center shadow-[0_4px_14px_rgba(0,0,0,.25)] ${card!.pos === 'top_left' ? 'left-[5%]' : 'right-[5%]'}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={card!.src!} alt="" className="block aspect-square w-full object-contain"
              onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
              onLoad={(e) => { e.currentTarget.style.visibility = 'visible'; }} />
            {card!.caption.trim() && (
              <div className="mt-[3px] truncate text-[8.5px] font-bold leading-tight text-neutral-900">{card!.caption.trim()}</div>
            )}
          </div>
        )}
        {showRemain && (
          <div className={`absolute flex items-baseline gap-[3px] rounded-[10px] border border-white/15 bg-[rgba(17,17,24,.58)] px-2.5 pb-1.5 pt-[5px] text-white shadow-[0_4px_14px_rgba(0,0,0,.25)] backdrop-blur-[10px] ${remainPlace[remain!.pos]}`}>
            <span className="mr-[3px] self-center text-[8px] font-bold tracking-[0.06em] text-white/85">{remain!.low ? t.low : t.remain}</span>
            <span className="text-[22px] font-bold leading-none tabular-nums">{remain!.count.toLocaleString('ja-JP')}</span>
            {t.unit && <span className="text-[9px] text-white/85">{t.unit}</span>}
          </div>
        )}
      </div>
    </div>
  );
}

function PosPicker<T extends string>({
  value, options, disabled, onChange, label,
}: {
  value: T; options: { v: T; label: string }[]; disabled: boolean; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="space-y-2">
      <div className="text-sm font-medium">{label}</div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.v}
            type="button"
            role="radio"
            aria-checked={value === o.v}
            disabled={disabled}
            onClick={() => onChange(o.v)}
            className={`min-h-[44px] rounded-[10px] border px-4 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${value === o.v ? 'border-foreground/80 font-semibold ring-1 ring-foreground/80' : 'border-input text-muted-foreground hover:bg-muted'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 在庫タブ：残りの数を台の画面に出す。 */
export function RemainEditor({
  deviceId, readOnly, remaining, lowThreshold, freeMode,
}: {
  deviceId: string; readOnly: boolean; remaining: number; lowThreshold: number; freeMode: boolean;
}) {
  const t = usePageT(screenExtrasDict);
  const { data, setData, failed, load } = useExtras(deviceId);
  const [form, setForm] = useState<Remain | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const busy = useRef(false);
  useEffect(() => { if (data) setForm(data.remain); }, [data]);
  // 在庫タブでフリーを切り替えたら読み直す（オンにできるかが変わる）
  const lastFree = useRef(freeMode);
  useEffect(() => {
    if (lastFree.current === freeMode) return;
    lastFree.current = freeMode;
    void load();
  }, [freeMode, load]);

  if (data?.excluded || (!data && !failed)) return null;
  const free = freeMode || !!data?.free_mode;
  const locked = readOnly || saving || !data;
  const dirty = !!data && !!form && (form.on !== data.remain.on || form.pos !== data.remain.pos);

  const save = async () => {
    if (!form || busy.current) return;
    busy.current = true;
    setSaving(true);
    setMsg(null);
    try {
      const r = fromRaw(await api.put<Raw>(`/devices/${deviceId}/screen-extras/remain`, { on: form.on && !free, pos: form.pos }));
      setData(r);
      setMsg({ ok: true, text: t.saved });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiError && (e.status === 401 || e.status === 403) ? t.noPermission : t.tryAgain });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const options: { v: RemainPos; label: string }[] = [
    { v: 'top_left', label: t.posTopLeft },
    { v: 'top_right', label: t.posTopRight },
    { v: 'band_right', label: t.posBandRight },
    { v: 'band_left', label: t.posBandLeft },
  ];
  const cardSrc = data?.card.on ? (data.card.kind === 'image' ? data.card.image_url : (isHttps(data.card.link) ? `${QR_PNG}?u=${encodeURIComponent(data.card.link.trim())}` : null)) : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t.remainTitle}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {!data || !form ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-muted-foreground">{failed ? t.loadFailed : t.loading}</p>
              {failed && <Button size="sm" variant="outline" onClick={() => void load()}>{t.reload}</Button>}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{t.show}</div>
                  {free ? (
                    <p className="mt-1 text-xs text-muted-foreground">{t.noFree}</p>
                  ) : !data.app_ready && form.on ? (
                    <p className="mt-1 text-xs text-muted-foreground">{t.appOld}</p>
                  ) : null}
                </div>
                <Switch
                  checked={form.on && !free}
                  disabled={locked || free}
                  onCheckedChange={(v) => { setForm({ ...form, on: v }); setMsg(null); }}
                  aria-label={t.show}
                />
              </div>
              {!free && (
                <div className="border-t pt-5">
                  <PosPicker label={t.pos} value={form.pos} options={options} disabled={locked}
                    onChange={(v) => { setForm({ ...form, pos: v }); setMsg(null); }} />
                </div>
              )}
              {!readOnly && (
                <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-5">
                  {msg && <p className={`mr-auto text-sm ${msg.ok ? 'text-muted-foreground' : 'text-destructive'}`}>{msg.text}</p>}
                  <Button disabled={locked || !dirty} onClick={() => void save()}>{saving ? t.saving : t.save}</Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
      {data && form && !free && (
        <MachineScreen
          deviceId={deviceId}
          remain={{ on: form.on, pos: form.pos, count: Math.max(remaining, 0), low: remaining <= lowThreshold }}
          card={cardSrc ? { on: true, pos: data.card.pos, src: cardSrc, caption: data.card.caption } : null}
        />
      )}
    </div>
  );
}

/** QR・リンク タブ：台の画面に出す QR。 */
export function CardEditor({
  deviceId, readOnly, remaining, lowThreshold,
}: {
  deviceId: string; readOnly: boolean; remaining?: number; lowThreshold?: number;
}) {
  const t = usePageT(screenExtrasDict);
  const { data, setData, failed, load } = useExtras(deviceId);
  const [form, setForm] = useState<CardSet | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [preview, setPreview] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  useEffect(() => { if (data) setForm(data.card); }, [data]);
  // 見本の QR は、打ち終わってから作る（1文字ごとに画像を取りに行かない）
  useEffect(() => {
    const link = form?.link.trim() ?? '';
    const h = setTimeout(() => setPreview(isHttps(link) ? link : ''), 400);
    return () => clearTimeout(h);
  }, [form?.link]);

  if (data?.excluded || (!data && !failed)) return null;
  const locked = readOnly || saving || !data;
  const set = (p: Partial<CardSet>) => { setForm((f) => (f ? { ...f, ...p } : f)); setMsg(null); };
  const dirty = !!data && !!form && JSON.stringify(form) !== JSON.stringify(data.card);

  const problem = (): string | null => {
    if (!form) return null;
    if (form.caption.trim().length > MAX_CAPTION) return t.captionLong;
    if (form.kind === 'link') {
      if (form.link.trim() && !isHttps(form.link)) return t.needHttps;
      if (form.on && !form.link.trim()) return t.needLink;
    }
    if (form.kind === 'image' && form.on && !form.image_url) return t.needImage;
    return null;
  };

  const upload = async (file: File | undefined) => {
    if (!file || locked || uploading || busy.current) return;
    if (!/\.(png|jpe?g)$/i.test(file.name) && !/^image\/(png|jpeg)$/.test(file.type)) { setMsg({ ok: false, text: t.imageKind }); return; }
    if (file.size > MAX_IMAGE) { setMsg({ ok: false, text: t.imageTooBig }); return; }
    busy.current = true;
    setUploading(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api.post<{ url: string }>(`/devices/${deviceId}/screen-extras/image`, fd);
      set({ image_url: r.url });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof ApiError && (e.status === 401 || e.status === 403) ? t.noPermission : t.uploadFailed });
    } finally {
      busy.current = false;
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const save = async () => {
    const p = problem();
    if (p) { setMsg({ ok: false, text: p }); return; }
    if (!form || busy.current) return;
    busy.current = true;
    setSaving(true);
    setMsg(null);
    try {
      const r = fromRaw(await api.put<Raw>(`/devices/${deviceId}/screen-extras/card`, {
        on: form.on, kind: form.kind,
        link: form.kind === 'image' && !isHttps(form.link) ? null : (form.link.trim() || null),
        image_url: form.image_url,
        caption: form.caption.trim() || null, pos: form.pos,
      }));
      setData(r);
      setMsg({ ok: true, text: t.saved });
    } catch (e) {
      const d = e instanceof ApiError ? (e.problem?.detail || '').toLowerCase() : '';
      setMsg({
        ok: false,
        text: e instanceof ApiError && (e.status === 401 || e.status === 403) ? t.noPermission
          : d.includes('https') ? t.needHttps : d.includes('20 characters') ? t.captionLong : t.tryAgain,
      });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const src = form ? (form.kind === 'image' ? form.image_url : (preview ? `${QR_PNG}?u=${encodeURIComponent(preview)}` : null)) : null;
  const remainOn = !!data && data.remain.on && !data.free_mode;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t.cardTitle}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {!data || !form ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-muted-foreground">{failed ? t.loadFailed : t.loading}</p>
              {failed && <Button size="sm" variant="outline" onClick={() => void load()}>{t.reload}</Button>}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{t.show}</div>
                  {!data.app_ready && form.on && <p className="mt-1 text-xs text-muted-foreground">{t.appOld}</p>}
                </div>
                <Switch checked={form.on} disabled={locked} onCheckedChange={(v) => set({ on: v })} aria-label={t.show} />
              </div>
              <div className="space-y-4 border-t pt-5">
                <PosPicker label={t.kind} value={form.kind} disabled={locked}
                  options={[{ v: 'link', label: t.kindLink }, { v: 'image', label: t.kindImage }]}
                  onChange={(v) => set({ kind: v })} />
                {form.kind === 'link' ? (
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium" htmlFor="sx-link">{t.link}</label>
                    <Input id="sx-link" inputMode="url" placeholder="https://" maxLength={500} value={form.link} disabled={locked}
                      onChange={(e) => set({ link: e.target.value })} />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden"
                      onChange={(e) => void upload(e.target.files?.[0])} />
                    {form.image_url ? (
                      <div className="flex flex-wrap items-center gap-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={form.image_url} alt="" className="h-24 w-24 rounded-lg border object-contain" />
                        {!readOnly && (
                          <Button size="sm" variant="outline" disabled={locked || uploading} onClick={() => fileRef.current?.click()}>
                            {uploading ? t.imageUploading : t.imageChange}
                          </Button>
                        )}
                      </div>
                    ) : readOnly ? null : (
                      <button type="button" disabled={locked || uploading} onClick={() => fileRef.current?.click()}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => { e.preventDefault(); void upload(e.dataTransfer.files?.[0]); }}
                        className="flex h-24 w-full items-center justify-center rounded-xl border-[1.5px] border-dashed border-input px-4 text-center text-sm text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50">
                        {uploading ? <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{t.imageUploading}</span> : t.imageDrop}
                      </button>
                    )}
                  </div>
                )}
                <div className="space-y-1.5">
                  <label className="text-sm font-medium" htmlFor="sx-caption">{t.caption}</label>
                  <Input id="sx-caption" placeholder={t.captionPh} maxLength={MAX_CAPTION} value={form.caption} disabled={locked}
                    onChange={(e) => set({ caption: e.target.value })} />
                </div>
              </div>
              <div className="border-t pt-5">
                <PosPicker label={t.pos} value={form.pos} disabled={locked}
                  options={[{ v: 'top_right', label: t.posTopRight }, { v: 'top_left', label: t.posTopLeft }]}
                  onChange={(v) => set({ pos: v })} />
              </div>
              {!readOnly && (
                <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-5">
                  {msg && <p className={`mr-auto text-sm ${msg.ok ? 'text-muted-foreground' : 'text-destructive'}`}>{msg.text}</p>}
                  <Button disabled={locked || uploading || !dirty} onClick={() => void save()}>{saving ? t.saving : t.save}</Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
      {data && form && (
        <MachineScreen
          deviceId={deviceId}
          remain={remainOn && typeof remaining === 'number'
            ? { on: true, pos: data.remain.pos, count: Math.max(remaining, 0), low: remaining <= (lowThreshold ?? 0) }
            : null}
          card={{ on: form.on, pos: form.pos, src, caption: form.caption }}
        />
      )}
    </div>
  );
}
