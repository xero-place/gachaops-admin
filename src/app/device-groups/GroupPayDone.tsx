'use client';

import { useRef, useState } from 'react';
import { Loader2, Smartphone, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, ApiError } from '@/lib/api';
import { usePageT } from '@/i18n/usePageT';
import { payDoneDict } from '@/i18n/ns/payDone';

type Btn = { label: string; url: string };
type Form = { enabled: boolean; image_url: string | null; image_link: string | null; buttons: Btn[] };
type Targets = { group: number; customer: number; group_all: number; customer_all: number };
type Result = { total: number; changed: number; skipped: { name: string; reason: string }[] };

const MAX_BUTTONS = 3;
const MAX_LABEL = 30;
const MAX_URL = 1000;
const MAX_IMAGE = 5 * 1024 * 1024;
const EMPTY: Form = { enabled: true, image_url: null, image_link: null, buttons: [] };

const isHttps = (v: string) => {
  const x = v.trim();
  if (!x || /[\s"<>]/.test(x)) return false;
  try {
    const u = new URL(x);
    return u.protocol === 'https:' && !!u.host && x.startsWith('https://');
  } catch {
    return false;
  }
};

// S425b: グループの台の「決済が終わった画面」をまとめて変える（1台ずつの「QR・リンク」タブと同じ中身）
export function GroupPayDone({
  groupId, groupName, qrCount, onCount, sampleDeviceId, canCustomer, onChanged,
}: {
  groupId: string;
  groupName: string;
  qrCount: number;
  onCount: number | null;  // まとめが取れていないときは null（数を出さない）
  sampleDeviceId: string | null;
  canCustomer: boolean;
  onChanged: () => Promise<void>;
}) {
  const t = usePageT(payDoneDict);
  const [open, setOpen] = useState(false);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [scope, setScope] = useState<'group' | 'customer'>('group');
  const [form, setForm] = useState<Form>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState<Result | null>(null);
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
    return kind === 'upload' ? t.uploadFailed : t.groupFailed;
  };

  const start = async () => {
    setDone(null);
    setMsg(null);
    setScope('group');
    setForm(EMPTY);
    setTargets(null);
    setOpen(true);
    setLoading(true);
    try {
      // 今の中身が読めないまま反映すると空で上書きしてしまうので、読めなければ反映させない
      const [tg, cur] = await Promise.all([
        api.get<Targets>(`/device-groups/${encodeURIComponent(groupId)}/pay-done/targets`),
        sampleDeviceId
          ? api.get<Form>(`/devices/${encodeURIComponent(sampleDeviceId)}/pay-done`)
          : Promise.resolve(null),
      ]);
      if (cur && (cur.image_url || (cur.buttons ?? []).length > 0)) {
        setForm({
          enabled: !!cur.enabled,
          image_url: cur.image_url ?? null,
          image_link: cur.image_link ?? null,
          buttons: (cur.buttons ?? []).map((b) => ({ label: b.label ?? '', url: b.url ?? '' })),
        });
      }
      setTargets(tg);
    } catch {
      setMsg(t.loadFailed);
    } finally {
      setLoading(false);
    }
  };

  const set = (p: Partial<Form>) => { setForm((f) => ({ ...f, ...p })); setMsg(null); };
  const setButton = (i: number, p: Partial<Btn>) =>
    set({ buttons: form.buttons.map((b, j) => (j === i ? { ...b, ...p } : b)) });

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
      const r = await api.post<{ url: string }>(`/device-groups/${encodeURIComponent(groupId)}/pay-done/image`, fd);
      set({ image_url: r.url });
    } catch (e) {
      setMsg(errText(e, 'upload'));
    } finally {
      busy.current = false;
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const problem = (): string | null => {
    if (form.image_url && form.image_link?.trim() && !isHttps(form.image_link)) return t.needHttps;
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

  const count = targets ? (scope === 'customer' ? targets.customer : targets.group) : 0;

  const apply = async () => {
    const p = problem();
    if (p) { setMsg(p); return; }
    if (busy.current || count === 0) return;
    busy.current = true;
    setSaving(true);
    setMsg(null);
    try {
      const r = await api.post<Result>(`/device-groups/${encodeURIComponent(groupId)}/pay-done`, {
        scope,
        enabled: form.enabled,
        image_url: form.image_url,
        image_link: form.image_url ? (form.image_link?.trim() || null) : null,
        buttons: form.buttons.map((b) => ({ label: b.label.trim(), url: b.url.trim() })).filter((b) => b.label || b.url),
      });
      setDone(r);
      setOpen(false);
      void onChanged().catch(() => undefined);
    } catch (e) {
      setMsg(errText(e, 'save'));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const locked = saving || loading;
  const parts: string[] = [];
  if (onCount !== null && onCount > 0) parts.push(t.groupOn(onCount));
  if (onCount !== null && qrCount - onCount > 0) parts.push(t.groupOff(qrCount - onCount));
  const skippedText = (names: string[]) =>
    names.length > 5 ? `${names.slice(0, 5).join(t.sep)}${t.sep}${t.groupMore(names.length - 5)}` : names.join(t.sep);

  return (
    <div className="border-t">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 sm:px-[22px]">
        <span className="flex min-w-[64px] items-center gap-2 text-sm font-bold text-foreground">
          <Smartphone className="h-[18px] w-[18px] text-muted-foreground" aria-hidden="true" />
          {t.groupRow}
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
          {done ? (
            <>
              {done.changed > 0 && <span className="text-foreground">{t.groupDone(done.changed)}</span>}
              {done.skipped.length > 0 && (
                <span className={done.changed > 0 ? 'block text-[13px] text-muted-foreground' : 'block text-foreground'}>
                  {t.groupSkipped(skippedText(done.skipped.map((x) => x.name)))}
                </span>
              )}
            </>
          ) : null}
        </div>
      )}

      {open && (
        <Dialog open onOpenChange={(o) => { if (!o && !saving && !uploading) setOpen(false); }}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{t.groupTitle}</DialogTitle>
              <DialogDescription className="[overflow-wrap:anywhere]">{groupName}</DialogDescription>
            </DialogHeader>

            {loading ? (
              <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : (
              <div className="min-w-0 space-y-5">
                {canCustomer && targets && (
                  <fieldset className="space-y-2">
                    <legend className="mb-2 text-sm font-medium">{t.groupScope}</legend>
                    {(['group', 'customer'] as const).map((s) => (
                      <label
                        key={s}
                        className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[10px] border px-3.5 py-2.5 text-sm ${scope === s ? 'border-foreground/40 bg-muted' : ''}`}
                      >
                        <input
                          type="radio"
                          name={`pd-scope-${groupId}`}
                          className="h-4 w-4 accent-foreground"
                          checked={scope === s}
                          disabled={locked}
                          onChange={() => setScope(s)}
                        />
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          {s === 'group' ? t.scopeGroup(targets.group) : t.scopeCustomer(targets.customer)}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}

                <div className="flex items-center justify-between gap-4 border-t pt-4">
                  <span className="text-sm font-medium">{t.show}</span>
                  <Switch checked={form.enabled} disabled={locked} onCheckedChange={(v) => set({ enabled: v })} aria-label={t.show} />
                </div>

                <div className="space-y-3 border-t pt-4">
                  <div className="text-sm font-medium">{t.image}</div>
                  <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
                  {form.image_url ? (
                    <div className="space-y-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={form.image_url} alt="" className="max-h-48 w-full rounded-xl border object-contain" />
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" disabled={locked || uploading} onClick={() => fileRef.current?.click()}>
                          {uploading ? t.imageUploading : t.imageChange}
                        </Button>
                        <Button size="sm" variant="ghost" disabled={locked || uploading} onClick={() => set({ image_url: null, image_link: null })}>
                          {t.imageRemove}
                        </Button>
                      </div>
                      <label className="block text-xs text-muted-foreground" htmlFor={`pd-link-${groupId}`}>{t.imageLink}</label>
                      <Input
                        id={`pd-link-${groupId}`}
                        inputMode="url"
                        placeholder="https://"
                        value={form.image_link ?? ''}
                        disabled={locked}
                        onChange={(e) => set({ image_link: e.target.value })}
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={locked || uploading}
                      onClick={() => fileRef.current?.click()}
                      className="flex h-20 w-full items-center justify-center rounded-xl border-[1.5px] border-dashed border-input px-4 text-center text-sm text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {uploading ? (
                        <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{t.imageUploading}</span>
                      ) : t.imageDrop}
                    </button>
                  )}
                </div>

                <div className="space-y-3 border-t pt-4">
                  <div className="text-sm font-medium">{t.buttons}</div>
                  {form.buttons.map((b, i) => (
                    <div key={i} className="space-y-2 rounded-[10px] border p-2.5">
                      <div className="flex items-center gap-2">
                        <Input
                          aria-label={t.buttonLabelN(i + 1)}
                          placeholder={t.buttonLabel}
                          maxLength={MAX_LABEL}
                          value={b.label}
                          disabled={locked}
                          onChange={(e) => setButton(i, { label: e.target.value })}
                        />
                        <button
                          type="button"
                          aria-label={t.removeButton}
                          disabled={locked}
                          onClick={() => set({ buttons: form.buttons.filter((_, j) => j !== i) })}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-muted disabled:opacity-50"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <Input
                        aria-label={t.buttonUrlLabel(i + 1)}
                        inputMode="url"
                        placeholder={t.buttonUrl}
                        value={b.url}
                        disabled={locked}
                        onChange={(e) => setButton(i, { url: e.target.value })}
                      />
                    </div>
                  ))}
                  {form.buttons.length < MAX_BUTTONS && (
                    <Button size="sm" variant="outline" disabled={locked} onClick={() => set({ buttons: [...form.buttons, { label: '', url: '' }] })}>
                      {t.addButton}
                    </Button>
                  )}
                </div>

                {targets && count === 0 && <p className="text-sm text-muted-foreground">{t.groupNone}</p>}
                {msg && <p className="text-sm text-destructive">{msg}</p>}
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" disabled={saving || uploading} onClick={() => setOpen(false)}>{t.groupCancel}</Button>
              <Button disabled={locked || uploading || !targets || count === 0} onClick={() => void apply()}>
                {saving && <Loader2 className="animate-spin" />}
                {t.groupApply(count)}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
