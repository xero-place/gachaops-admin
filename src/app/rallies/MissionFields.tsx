'use client';

// S438/S461: 1 つの場所のミッション・スタンプの絵・回せる回数
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { chars, num, type Dict, type Draft } from './shared';

const digits = (v: string) => v.normalize('NFKC').replace(/[^0-9]/g, '').slice(0, 6);
const MAX_IMAGE = 2 * 1024 * 1024;

export function draftProblem(d: Draft, t: Dict): string | null {
  if (!d.on) return null;
  if (!d.title.trim() && !d.url.trim() && d.kind === 'none') return t.errMissionEmpty;
  if (chars(d.title.trim()) > 60 || chars(d.note.trim()) > 80 || chars(d.button.trim()) > 30) return t.errTextLong;
  const u = d.url.trim();
  if (u && (!u.startsWith('https://') || /[\s"<>]/.test(u))) return t.errLink;
  if (d.kind !== 'none') {
    const n = Number(d.limit);
    if (!Number.isInteger(n) || n < 1 || n > 100000) return t.errLimit;
  }
  return null;
}

export function Choice({ on, title, sub, onClick, disabled, className }: {
  on: boolean; title: React.ReactNode; sub?: React.ReactNode; onClick: () => void; disabled?: boolean; className?: string;
}) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} disabled={disabled}
      className={cn('block min-h-[60px] w-full min-w-0 rounded-[12px] border-[1.5px] px-4 py-3 text-left transition-colors',
        on ? 'border-primary bg-primary/5' : 'border-input bg-card hover:bg-accent',
        disabled && 'cursor-not-allowed border-dashed bg-muted text-muted-foreground hover:bg-muted', className)}>
      <span className="block break-words text-[15px] font-bold">{title}</span>
      {sub && <span className="mt-0.5 block break-words text-[13px] leading-snug text-muted-foreground">{sub}</span>}
    </button>
  );
}

export function MissionFields({ id, d, t, onChange, onSame }: {
  id: string; d: Draft; t: Dict; onChange: (v: Partial<Draft>) => void; onSame?: () => void;
}) {
  const [typing, setTyping] = useState(false);  // 打っている間はカンマを付けない（途中を直すとカーソルが飛ぶため）
  const [more, setMore] = useState(false);
  const [imgErr, setImgErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const pick = (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    if (!/\.(png|jpe?g)$/i.test(file.name) && !/^image\/(png|jpeg)$/.test(file.type)) { setImgErr(t.errImageKind); return; }
    if (file.size > MAX_IMAGE) { setImgErr(t.errImageSize); return; }
    setImgErr(null);
    onChange({ file, preview: URL.createObjectURL(file) });
  };

  const tpl = t.templates.findIndex((x) => x[1] === d.title);
  const lbl = 'text-sm font-bold';

  return (
    <div className="space-y-5 border-t p-4 sm:p-5">
      <div className="grid gap-2.5 sm:grid-cols-2">
        <Choice on={!d.on} title={t.missionOff} sub={t.missionOffSub} onClick={() => onChange({ on: false })} />
        <Choice on={d.on} title={t.missionOn} sub={t.missionOnSub}
          onClick={() => !d.on && onChange(d.title || d.url ? { on: true } : { on: true, title: t.templates[0][1], button: d.button || t.templates[0][2] })} />
      </div>
      {d.on && (
        <>
          <div className="space-y-2">
            <label htmlFor={`mt-${id}`} className={lbl}>{t.mTitle}</label>
            <div className="flex flex-wrap gap-2">
              {t.templates.map((x, i) => (
                <button key={x[0]} type="button" aria-pressed={tpl === i} onClick={() => onChange({ title: x[1], button: x[2] })}
                  className={cn('min-h-11 rounded-[10px] border-[1.5px] px-4 text-sm font-bold', tpl === i ? 'border-primary bg-primary/5' : 'border-input bg-card hover:bg-accent')}>{x[0]}</button>
              ))}
              <button type="button" aria-pressed={tpl < 0} onClick={() => { if (tpl >= 0) onChange({ title: '', button: '' }); }}
                className={cn('min-h-11 rounded-[10px] border-[1.5px] px-4 text-sm font-bold', tpl < 0 ? 'border-primary bg-primary/5' : 'border-input bg-card hover:bg-accent')}>{t.templateFree}</button>
            </div>
            <Input id={`mt-${id}`} value={d.title} maxLength={120} placeholder={t.mTitleHint} onChange={(e) => onChange({ title: e.target.value })} />
          </div>
          <div className="space-y-2">
            <label htmlFor={`mu-${id}`} className={lbl}>{t.mUrl}</label>
            <Input id={`mu-${id}`} value={d.url} maxLength={1000} placeholder="https://" inputMode="url" autoCapitalize="none" onChange={(e) => onChange({ url: e.target.value })} />
          </div>
          <div className="space-y-2">
            <div className={lbl}>{t.mLimit}</div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex w-full overflow-hidden rounded-[10px] border sm:inline-flex sm:w-auto" role="radiogroup" aria-label={t.mLimit}>
                {([['none', t.limitNone], ['daily', t.limitDaily], ['total', t.limitTotal]] as const).map(([k, label]) => (
                  <button key={k} type="button" role="radio" aria-checked={d.kind === k} onClick={() => onChange({ kind: k })}
                    className={cn('min-h-11 flex-auto whitespace-nowrap border-l px-2 text-[13px] first:border-l-0 sm:flex-none sm:px-4 sm:text-sm', d.kind === k ? 'bg-foreground font-medium text-background' : 'bg-card hover:bg-accent')}>
                    {label}
                  </button>
                ))}
              </div>
              {d.kind !== 'none' && (
                <div className="flex items-center gap-2">
                  <Input value={d.limit && !typing ? num(Number(digits(d.limit))) : d.limit} onFocus={(e) => {
                    // Tab で入ったときの全選択を、カンマを外したあとも残す
                    const el = e.currentTarget;
                    const all = el.selectionStart === 0 && el.selectionEnd === el.value.length;
                    flushSync(() => setTyping(true));
                    if (all) el.select();
                  }} onBlur={() => { onChange({ limit: digits(d.limit) }); setTyping(false); }}
                    onCompositionEnd={(e) => onChange({ limit: digits(e.currentTarget.value) })} inputMode="numeric" aria-label={t.mLimit} className="w-28 text-right tabular-nums"
                    onChange={(e) => {
                      // 日本語入力の変換中に書き換えると数字が二重になるので、確定してから半角にする
                      const v = e.target.value;
                      onChange({ limit: (e.nativeEvent as InputEvent).isComposing ? v : digits(v) });
                    }} />
                  <span className="text-sm">{t.limitUnit}</span>
                </div>
              )}
            </div>
          </div>
          <div>
            <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex min-h-11 w-full items-center justify-between text-left text-sm font-bold">
              {t.mMore}<ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', more && 'rotate-180')} />
            </button>
            {more && (
              <div className="grid gap-4 pt-1 sm:grid-cols-2">
                <div className="space-y-2">
                  <label htmlFor={`mb-${id}`} className={lbl}>{t.mButtonLabel}</label>
                  <Input id={`mb-${id}`} value={d.button} maxLength={60} onChange={(e) => onChange({ button: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <label htmlFor={`mn-${id}`} className={lbl}>{t.mNote}</label>
                  <Input id={`mn-${id}`} value={d.note} maxLength={160} onChange={(e) => onChange({ note: e.target.value })} />
                </div>
              </div>
            )}
          </div>
        </>
      )}
      <div className="space-y-2">
        <div className={lbl}>{t.mStamp}</div>
        <div className="flex flex-wrap items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={d.preview || `${api.baseUrl}/rally/stamp/zeromaru.png`} alt="" className="h-14 w-14 shrink-0 rounded-full border-2 border-[#e0301e] bg-[#fff5f3] object-contain p-1.5" />
          <input ref={fileRef} type="file" accept="image/png,image/jpeg" aria-label={t.mImage} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
          <Button variant="outline" onClick={() => fileRef.current?.click()}>{t.mImage}</Button>
          {(d.image || d.file) && <Button variant="ghost" onClick={() => { setImgErr(null); onChange({ image: null, file: null, preview: '' }); }}>{t.mZeromaru}</Button>}
        </div>
        {imgErr && <div role="alert" className="text-sm text-destructive">{imgErr}</div>}
      </div>
      {onSame && d.on && <Button variant="outline" onClick={onSame}>{t.missionSame}</Button>}
    </div>
  );
}
