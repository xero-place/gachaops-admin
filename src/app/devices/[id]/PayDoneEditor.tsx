'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { api, ApiError } from '@/lib/api';
import { usePageT } from '@/i18n/usePageT';
import { payDoneDict } from '@/i18n/ns/payDone';

type PayDoneButton = { label: string; url: string };
type PayDone = {
  enabled: boolean;
  image_url: string | null;
  image_link: string | null;
  buttons: PayDoneButton[];
};

const MAX_BUTTONS = 3;
const MAX_LABEL = 30;
const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_URL = 1000;
const EMPTY: PayDone = { enabled: false, image_url: null, image_link: null, buttons: [] };

const isHttps = (v: string) => {
  const x = v.trim();
  if (!x || /[\s"<>]/.test(x)) return false;
  try {
    const u = new URL(x);
    return u.protocol === 'https:' && !!u.host;
  } catch {
    return false;
  }
};
const same = (a: PayDone, b: PayDone) => JSON.stringify(a) === JSON.stringify(b);

export function PayDoneEditor({
  deviceId,
  qrEnabled,
  readOnly,
}: {
  deviceId: string;
  qrEnabled: boolean;
  readOnly: boolean;
}) {
  const t = usePageT(payDoneDict);
  const [saved, setSaved] = useState<PayDone | null>(null);
  const [form, setForm] = useState<PayDone>(EMPTY);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);

  const errText = (e: unknown, kind: 'upload' | 'save'): string => {
    if (e instanceof ApiError) {
      if (e.status === 401 || e.status === 403) return t.noPermission;
      if (e.status === 413) return t.imageTooBig;
      const d = (e.problem?.detail || '').toLowerCase();
      if (e.status === 422) {
        if (d.includes('5 mb')) return t.imageTooBig;
        if (d.includes('png or jpeg')) return t.imageKind;
        if (d.includes('too long')) return t.linkLong;
        if (d.includes('https')) return t.needHttps;
        if (d.includes('label and a url')) return t.needBoth;
        if (d.includes('30 characters')) return t.labelLong;
      }
    }
    return kind === 'upload' ? t.uploadFailed : t.tryAgain;
  };

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const r = await api.get<PayDone>(`/devices/${deviceId}/pay-done`);
      const v: PayDone = {
        enabled: !!r.enabled,
        image_url: r.image_url ?? null,
        image_link: r.image_link ?? null,
        buttons: (r.buttons ?? []).map((b) => ({ label: b.label ?? '', url: b.url ?? '' })),
      };
      setSaved(v);
      setForm(v);
    } catch {
      setFailed(true);
    }
  }, [deviceId]);
  useEffect(() => { void load(); }, [load]);

  const locked = readOnly || !qrEnabled || saving;
  const set = (p: Partial<PayDone>) => { setForm((f) => ({ ...f, ...p })); setMsg(null); };
  const setButton = (i: number, p: Partial<PayDoneButton>) =>
    set({ buttons: form.buttons.map((b, j) => (j === i ? { ...b, ...p } : b)) });

  const upload = async (file: File | undefined) => {
    if (!file || locked || uploading || busy.current) return;
    if (!/\.(png|jpe?g)$/i.test(file.name) && !/^image\/(png|jpeg)$/.test(file.type)) {
      setMsg({ ok: false, text: t.imageKind });
      return;
    }
    if (file.size > MAX_IMAGE) {
      setMsg({ ok: false, text: t.imageTooBig });
      return;
    }
    busy.current = true;
    setUploading(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api.post<{ url: string }>(`/devices/${deviceId}/pay-done/image`, fd);
      set({ image_url: r.url });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'upload') });
    } finally {
      busy.current = false;
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const problem = (): string | null => {
    if (form.image_url && form.image_link && !isHttps(form.image_link)) return t.needHttps;
    if (form.image_url && (form.image_link?.trim().length ?? 0) > MAX_URL) return t.linkLong;
    for (const b of form.buttons) {
      const l = b.label.trim();
      const u = b.url.trim();
      if (!l && !u) continue;
      if (!l || !u) return t.needBoth;
      if (l.length > MAX_LABEL) return t.labelLong;
      if (!isHttps(u)) return t.needHttps;
      if (u.length > MAX_URL) return t.linkLong;
    }
    return null;
  };

  const save = async () => {
    const p = problem();
    if (p) { setMsg({ ok: false, text: p }); return; }
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setMsg(null);
    try {
      const body: PayDone = {
        enabled: form.enabled,
        image_url: form.image_url,
        image_link: form.image_url ? (form.image_link?.trim() || null) : null,
        buttons: form.buttons
          .map((b) => ({ label: b.label.trim(), url: b.url.trim() }))
          .filter((b) => b.label || b.url),
      };
      const r = await api.put<PayDone>(`/devices/${deviceId}/pay-done`, body);
      const v: PayDone = {
        enabled: !!r.enabled,
        image_url: r.image_url ?? null,
        image_link: r.image_link ?? null,
        buttons: (r.buttons ?? []).map((b) => ({ label: b.label, url: b.url })),
      };
      setSaved(v);
      setForm(v);
      setMsg({ ok: true, text: t.saved });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'save') });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const previewButtons = form.buttons.filter((b) => b.label.trim() && isHttps(b.url));
  const previewOn = form.enabled && (!!form.image_url || previewButtons.length > 0);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t.title}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {saved === null ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-muted-foreground">{failed ? t.loadFailed : t.loading}</p>
              {failed && (
                <Button size="sm" variant="outline" onClick={() => void load()}>{t.reload}</Button>
              )}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{t.show}</div>
                  {!qrEnabled && <p className="mt-1 text-xs text-muted-foreground">{t.noQr}</p>}
                </div>
                <Switch
                  checked={form.enabled}
                  disabled={locked}
                  onCheckedChange={(v) => set({ enabled: v })}
                  aria-label={t.show}
                />
              </div>

              {!(readOnly && !form.image_url) && (
              <div className="space-y-3 border-t pt-5">
                <div className="text-sm font-medium">{t.image}</div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={(e) => void upload(e.target.files?.[0])}
                />
                {form.image_url ? (
                  <div className="space-y-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={form.image_url} alt="" className="max-h-64 w-full max-w-md rounded-xl border object-contain" />
                    {!readOnly && (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" disabled={locked || uploading} onClick={() => fileRef.current?.click()}>
                        {uploading ? t.imageUploading : t.imageChange}
                      </Button>
                      <Button size="sm" variant="ghost" disabled={locked || uploading} onClick={() => set({ image_url: null, image_link: null })}>
                        {t.imageRemove}
                      </Button>
                    </div>
                    )}
                  </div>
                ) : readOnly ? null : (
                  <button
                    type="button"
                    disabled={locked || uploading}
                    onClick={() => fileRef.current?.click()}
                    onDragOver={(e) => { e.preventDefault(); if (!locked) setDragOver(true); }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={(e) => { e.preventDefault(); setDragOver(false); void upload(e.dataTransfer.files?.[0]); }}
                    className={`flex h-24 w-full items-center justify-center rounded-xl border-[1.5px] border-dashed px-4 text-center text-sm text-muted-foreground transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${dragOver ? 'border-foreground/40 bg-muted' : 'border-input'}`}
                  >
                    {uploading ? (
                      <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{t.imageUploading}</span>
                    ) : t.imageDrop}
                  </button>
                )}
                {form.image_url && (
                  <div className="space-y-1.5">
                    <label className="text-xs text-muted-foreground" htmlFor="pd-image-link">{t.imageLink}</label>
                    <Input
                      id="pd-image-link"
                      inputMode="url"
                      placeholder="https://"
                      value={form.image_link ?? ''}
                      disabled={locked}
                      onChange={(e) => set({ image_link: e.target.value })}
                    />
                  </div>
                )}
              </div>
              )}

              {!(readOnly && form.buttons.length === 0) && (
              <div className="space-y-3 border-t pt-5">
                <div className="text-sm font-medium">{t.buttons}</div>
                {form.buttons.map((b, i) => (
                  <div key={i} className={`grid gap-2 sm:items-center ${readOnly ? 'sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]' : 'sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]'}`}>
                    <Input
                      aria-label={t.buttonLabelN(i + 1)}
                      placeholder={t.buttonLabel}
                      maxLength={MAX_LABEL}
                      value={b.label}
                      disabled={locked}
                      onChange={(e) => setButton(i, { label: e.target.value })}
                    />
                    <div className="flex items-center gap-2">
                      <Input
                        aria-label={t.buttonUrlLabel(i + 1)}
                        inputMode="url"
                        placeholder={t.buttonUrl}
                        value={b.url}
                        disabled={locked}
                        onChange={(e) => setButton(i, { url: e.target.value })}
                      />
                      {!readOnly && <button
                        type="button"
                        aria-label={t.removeButton}
                        disabled={locked}
                        onClick={() => set({ buttons: form.buttons.filter((_, j) => j !== i) })}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-muted disabled:opacity-50 sm:hidden"
                      >
                        <X className="h-4 w-4" />
                      </button>}
                    </div>
                    {!readOnly && <button
                      type="button"
                      aria-label={t.removeButton}
                      disabled={locked}
                      onClick={() => set({ buttons: form.buttons.filter((_, j) => j !== i) })}
                      className="hidden h-11 w-11 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-muted disabled:opacity-50 sm:flex"
                    >
                      <X className="h-4 w-4" />
                    </button>}
                  </div>
                ))}
                {!readOnly && form.buttons.length < MAX_BUTTONS && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={locked}
                    onClick={() => set({ buttons: [...form.buttons, { label: '', url: '' }] })}
                  >
                    {t.addButton}
                  </Button>
                )}
              </div>
              )}

              {!readOnly && (
                <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-5">
                  {msg && (
                    <p className={`mr-auto text-sm ${msg.ok ? 'text-muted-foreground' : 'text-destructive'}`}>{msg.text}</p>
                  )}
                  <Button disabled={locked || uploading || same(form, saved)} onClick={() => void save()}>
                    {saving ? t.saving : t.save}
                  </Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <div className="mx-auto w-full max-w-[280px] rounded-[34px] border-[10px] border-neutral-900 bg-[#f5f6f8] px-3.5 pb-6 pt-5">
        <div className="mb-3 text-center text-base font-bold tracking-tight">GTCHA X</div>
        <div className="rounded-2xl border bg-white px-3 py-4 text-center text-xs font-bold">{t.previewDone}</div>
        {previewOn ? (
          <div className="mt-3 space-y-2">
            {form.image_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={form.image_url} alt="" className="w-full rounded-2xl border bg-white" />
            )}
            {previewButtons.map((b, i) => (
              <div key={i} className="flex min-h-[40px] items-center justify-between gap-2 rounded-xl border-[1.5px] bg-white px-3 text-xs font-bold [overflow-wrap:anywhere]">
                <span className="min-w-0">{b.label.trim()}</span>
                <span className="h-2 w-2 shrink-0 -rotate-45 border-b-2 border-r-2 border-neutral-400" />
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-center text-[11px] leading-relaxed text-muted-foreground">{t.previewNothing}</p>
        )}
      </div>
    </div>
  );
}
