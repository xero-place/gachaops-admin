'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { AppShell } from '@/components/layout/app-shell';
import { NO_RALLY_CUSTOMERS } from '@/components/layout/nav-config';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useCurrentUser } from '@/lib/use-current-user';
import { useRallyAccess } from '@/lib/use-rally-access';
import { useLocale } from '@/store/useLocale';
import { usePageT } from '@/i18n/usePageT';
import { ralliesDict } from '@/i18n/ns/rallies';
import { RallyForm } from './RallyForm';
import { Booths } from './Booths';
import { RallyDemo, RallyFlow, useFlowOpen } from './Demo';
import RallyIntro from './Intro';
import { errText, jpDate, num, sortRallies, subline, type Dict, type Rally, type RallyResults } from './shared';

const WRITERS = ['lv1_super', 'lv2_admin', 'lv3_operator'];

export default function RalliesPage() {
  const t = usePageT(ralliesDict);
  const router = useRouter();
  const access = useRallyAccess();
  const [refused, setRefused] = useState(false);

  const me = useCurrentUser();
  const hidden = !me.isStaff && NO_RALLY_CUSTOMERS.includes(me.user?.customer_id ?? '');

  useEffect(() => { if (hidden) router.replace('/'); }, [hidden, router]);

  if (hidden) return null;
  if (access === 'no' || refused) {
    return <AppShell title={t.title}><RallyIntro open onClose={() => router.push('/')} /></AppShell>;
  }
  if (access === 'loading') {
    return <AppShell title={t.title}><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></AppShell>;
  }
  return <Rallies onRefused={() => setRefused(true)} />;
}

function Rallies({ onRefused }: { onRefused: () => void }) {
  const t = usePageT(ralliesDict);
  const en = useLocale((s) => s.locale) === 'en';
  const me = useCurrentUser();
  const canWrite = me.ready && WRITERS.includes(me.role ?? '');

  const [list, setList] = useState<Rally[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [selId, setSelId] = useState<string | null>(null);
  const [mode, setMode] = useState<'view' | 'new' | 'edit'>('view');
  const [customers, setCustomers] = useState<{ id: string; name: string }[]>([]);
  const paneRef = useRef<HTMLDivElement>(null);
  const [flowOpen, setFlowOpen] = useFlowOpen();
  const [demo, setDemo] = useState<{ start: number; auto: boolean } | null>(null);

  const refusedRef = useRef(onRefused);
  refusedRef.current = onRefused;

  const load = useCallback(async () => {
    setLoadErr(false);
    try {
      const r = sortRallies(await api.get<Rally[]>('/rallies'));
      setList(r);
      setSelId((cur) => (cur && r.some((x) => x.id === cur) ? cur : r[0]?.id ?? null));
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) refusedRef.current();
      else setLoadErr(true);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!me.ready || !me.isStaff) return;
    api.get<{ items?: { id: string; name: string }[] } | { id: string; name: string }[]>('/customers?limit=200')
      .then((r) => setCustomers((Array.isArray(r) ? r : r.items ?? []).filter((c) => !NO_RALLY_CUSTOMERS.includes(c.id))))
      .catch(() => setCustomers([]));
  }, [me.ready, me.isStaff]);

  const custName = (id: string) => customers.find((c) => c.id === id)?.name;
  const sel = list?.find((r) => r.id === selId) ?? null;

  const toPane = () => {
    if (window.matchMedia('(max-width: 1023px)').matches) {
      requestAnimationFrame(() => paneRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  };

  const choose = (id: string) => { setSelId(id); setMode('view'); toPane(); };

  const replace = (r: Rally) => {
    setList((cur) => (cur ?? []).some((x) => x.id === r.id)
      ? sortRallies((cur ?? []).map((x) => (x.id === r.id ? r : x)))
      : sortRallies([r, ...(cur ?? [])]));
    setSelId(r.id);
  };

  return (
    <AppShell title={t.title}>
      <div className="mx-auto max-w-[1200px] space-y-5">
        {(canWrite || flowOpen === false) && (
          <div className="flex justify-end gap-2.5">
            {flowOpen === false && <Button variant="outline" onClick={() => setFlowOpen(true)}>{t.flowShow}</Button>}
            {canWrite && <Button onClick={() => { setMode('new'); toPane(); }} disabled={mode === 'new'}>{t.create}</Button>}
          </div>
        )}

        {me.ready && flowOpen && (
          <RallyFlow t={t} onDemo={(start, auto) => setDemo({ start, auto })} onClose={() => setFlowOpen(false)} />
        )}
        <RallyDemo rally={sel} start={demo?.start ?? null} auto={!!demo?.auto} t={t} onClose={() => setDemo(null)} />

        {loadErr && !list ? (
          <div className="flex flex-col items-start gap-3 rounded-card border bg-card p-6">
            <div className="text-sm text-muted-foreground">{t.loadFailed}</div>
            <Button variant="outline" size="sm" onClick={() => void load()}>{t.reload}</Button>
          </div>
        ) : list === null ? (
          <div className="flex items-center gap-2 rounded-card border bg-card p-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />{t.loading}
          </div>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-card border bg-card lg:min-h-[560px] lg:grid-cols-[300px_minmax(0,1fr)]">
            <ul className="min-w-0 border-b lg:border-b-0 lg:border-r">
              {list.length === 0 && <li className="px-5 py-6 text-sm text-muted-foreground">{t.empty}</li>}
              {list.map((r) => {
                const active = r.id === selId && mode !== 'new';
                const dim = r.state === 'ended' || r.state === 'stopped';
                const cn_ = me.isStaff ? custName(r.customer_id) : undefined;
                return (
                  <li key={r.id} className="border-b last:border-b-0">
                    <button
                      type="button"
                      onClick={() => choose(r.id)}
                      aria-current={active ? 'true' : undefined}
                      className={cn('block w-full px-5 py-4 text-left transition-colors', active ? 'bg-muted' : 'hover:bg-accent/60')}
                    >
                      <div className={cn('line-clamp-2 break-words text-[15px] font-bold', dim && 'text-muted-foreground')}>{r.name}</div>
                      <div className={cn('mt-1 truncate text-xs', dim ? 'text-muted-foreground/70' : 'text-muted-foreground')}>{subline(r, t, en)}</div>
                      {cn_ && <div className="mt-0.5 break-words text-xs text-muted-foreground">{cn_}</div>}
                    </button>
                  </li>
                );
              })}
            </ul>

            <div ref={paneRef} className="min-w-0 scroll-mt-4 p-5 sm:p-7">
              {mode !== 'view' ? (
                <RallyForm
                  key={mode === 'edit' ? sel?.id : 'new'}
                  t={t}
                  en={en}
                  isStaff={me.isStaff}
                  editing={mode === 'edit' ? sel : null}
                  customers={customers}
                  onCancel={() => setMode('view')}
                  onDone={(r) => { replace(r); setMode('view'); void load(); }}
                />
              ) : sel ? (
                <RallyDetail key={sel.id} rally={sel} t={t} en={en} canWrite={canWrite}
                  customer={me.isStaff ? custName(sel.customer_id) : undefined}
                  onEdit={() => setMode('edit')} onChanged={replace} />
              ) : (
                <div className="text-sm text-muted-foreground">{list.length ? t.pick : ''}</div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

function RallyDetail({ rally, t, en, canWrite, customer, onEdit, onChanged }: {
  rally: Rally;
  t: Dict;
  en: boolean;
  canWrite: boolean;
  customer?: string;
  onEdit: () => void;
  onChanged: (r: Rally) => void;
}) {
  const [res, setRes] = useState<RallyResults | null>(null);
  const [resErr, setResErr] = useState(false);
  const [code, setCode] = useState('');
  const [codeMsg, setCodeMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [stopOpen, setStopOpen] = useState(false);
  const [stopErr, setStopErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadRes = useCallback(async () => {
    setResErr(false);
    try {
      setRes(await api.get<RallyResults>(`/rallies/${encodeURIComponent(rally.id)}/results`));
    } catch {
      setResErr(true);
    }
  }, [rally.id]);

  useEffect(() => { void loadRes(); }, [loadRes]);

  const counts = res ?? rally;
  const max = Math.max(1, ...(res?.devices.map((d) => d.stamps) ?? [0]));
  const canStop = canWrite && !rally.stopped;

  const unredeem = async () => {
    const c = code.normalize('NFKC').trim();
    if (!c || busy) return;
    setBusy(true);
    setCodeMsg(null);
    try {
      const before = (await api.get<RallyResults>(`/rallies/${encodeURIComponent(rally.id)}/results`)).redeemed;
      const r = await api.post<RallyResults>(`/rallies/${encodeURIComponent(rally.id)}/unredeem`, { code: c });
      setRes(r);
      onChanged({ ...rally, players: r.players, completed: r.completed, redeemed: r.redeemed });
      if (r.redeemed < before) {
        setCodeMsg({ ok: true, text: t.unredeemDone });
        setCode('');
      } else {
        setCodeMsg({ ok: false, text: t.unredeemNone });
      }
    } catch (e) {
      setCodeMsg({ ok: false, text: errText(e, t, t.errAction) });
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    if (busy) return;
    setBusy(true);
    setStopErr(null);
    try {
      const r = await api.post<Rally>(`/rallies/${encodeURIComponent(rally.id)}/stop`);
      onChanged(r);
      setStopOpen(false);
    } catch (e) {
      setStopErr(errText(e, t, t.errAction));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(rally.book_url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch { /* コピーできないブラウザ */ }
  };

  const period = `${jpDate(rally.starts_on, en)}〜${jpDate(rally.ends_on, en)}`;
  const meta = [period, rally.prize ? `${t.prize} ${rally.prize}` : null, customer ?? null].filter((x): x is string => !!x);

  return (
    <div className="space-y-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className={cn('break-words text-xl font-bold', rally.stopped && 'text-muted-foreground')}>{rally.name}</h2>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-muted-foreground">
            {meta.map((m) => <span key={m} className="max-w-full break-words">{m}</span>)}
          </div>
          {rally.stopped && <div className="mt-1 text-sm text-muted-foreground">{t.stopped}</div>}
        </div>
        {canStop && (
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" size="sm" onClick={onEdit}>{t.edit}</Button>
            <Button variant="outline" size="sm" onClick={() => { setStopErr(null); setStopOpen(true); }}>{t.stop}</Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        {([['players', t.players], ['completed', t.completed], ['redeemed', t.redeemed]] as const).map(([k, label]) => (
          <div key={k} className="min-w-0 rounded-[14px] border px-2.5 py-4 sm:px-5 sm:py-5">
            <div className="whitespace-nowrap text-[clamp(17px,5.2vw,22px)] font-bold leading-none tabular-nums sm:text-[30px]">{num(counts[k])}</div>
            <div className="mt-2 text-[11px] leading-snug text-muted-foreground sm:text-sm">{label}</div>
          </div>
        ))}
      </div>

      <div>
        {resErr ? (
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            {t.loadFailed}
            <Button variant="outline" size="sm" onClick={() => void loadRes()}>{t.reload}</Button>
          </div>
        ) : !res ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t.loading}</div>
        ) : (
          <ul className="divide-y">
            {res.devices.map((d) => (
              <li key={d.device_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]">
                <div className="break-words text-sm">{d.label}</div>
                <div className="col-span-2 row-start-2 h-1.5 overflow-hidden rounded-full bg-muted sm:col-span-1 sm:col-start-2 sm:row-start-1">
                  <div className="h-full rounded-full bg-foreground" style={{ width: `${(d.stamps / max) * 100}%` }} />
                </div>
                <div className="min-w-[3ch] text-right text-sm tabular-nums sm:col-start-3 sm:row-start-1">{num(d.stamps)}</div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Booths rallyId={rally.id} t={t} canWrite={canWrite && !rally.stopped} />

      <div className="grid gap-6 border-t pt-6 lg:grid-cols-2">
        {canWrite && (
          <div className="space-y-2">
            <label htmlFor="rly-code" className="text-sm font-medium">{t.unredeemTitle}</label>
            <div className="flex gap-2">
              <Input
                id="rly-code"
                value={code}
                maxLength={10}
                autoComplete="off"
                autoCapitalize="characters"
                placeholder={t.code}
                onChange={(e) => { setCode(e.target.value); setCodeMsg(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) void unredeem(); }}
              />
              <Button variant="outline" onClick={() => void unredeem()} disabled={busy || !code.normalize('NFKC').trim()} className="shrink-0">
                {t.unredeem}
              </Button>
            </div>
            {codeMsg && <div role="status" className={cn('text-sm', codeMsg.ok ? 'text-foreground' : 'text-destructive')}>{codeMsg.text}</div>}
          </div>
        )}
        <div className="min-w-0 space-y-2">
          <label htmlFor="rly-url" className="text-sm font-medium">{t.bookUrl}</label>
          <div className="flex gap-2">
            <Input id="rly-url" value={rally.book_url} readOnly onFocus={(e) => e.currentTarget.select()} className="min-w-0 text-muted-foreground" />
            <Button variant="outline" onClick={() => void copy()} className="w-[104px] shrink-0">{copied ? t.copied : t.copy}</Button>
          </div>
        </div>
      </div>

      <Dialog open={stopOpen} onOpenChange={(o) => { if (!busy) setStopOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="pr-6">{t.stopAsk(rally.name)}</DialogTitle>
            <DialogDescription>{t.stopNote}</DialogDescription>
          </DialogHeader>
          {stopErr && <div role="alert" className="text-sm text-destructive">{stopErr}</div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setStopOpen(false)} disabled={busy}>{t.cancel}</Button>
            <Button variant="destructive" onClick={() => void stop()} disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}{t.stop}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
