'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, Loader2 } from 'lucide-react';
import { AppShell } from '@/components/layout/app-shell';
import { NO_RALLY_CUSTOMERS } from '@/components/layout/nav-config';
import { Flow } from '@/components/ui/flow';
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
import { CopyRow, LinksDialog, type LinkKind } from './Links';
import { RallyDemo, RallyFlow, useFlowOpen } from './Demo';
import RallyIntro from './Intro';
import { errText, jpDate, num, sortRallies, subline, type Dict, type Mission, type Rally, type RallyResults } from './shared';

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
  const [mode, setMode] = useState<'view' | 'new' | 'edit' | 'ready'>('view');
  const [startAt, setStartAt] = useState<string | null>(null);
  const [customers, setCustomers] = useState<{ id: string; name: string }[]>([]);
  const paneRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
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
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  };

  const toTop = () => requestAnimationFrame(() => paneRef.current?.scrollIntoView({ block: 'start' }));
  const forming = mode === 'new' || mode === 'edit';

  const choose = (id: string) => { setSelId(id); setMode('view'); toPane(); };

  const replace = (r: Rally) => {
    setList((cur) => (cur ?? []).some((x) => x.id === r.id)
      ? sortRallies((cur ?? []).map((x) => (x.id === r.id ? r : x)))
      : sortRallies([r, ...(cur ?? [])]));
    setSelId(r.id);
  };

  return (
    <AppShell
      title={t.title}
      actions={!forming && (
        <>
          {flowOpen === false && <Button variant="outline" className="max-sm:hidden" onClick={() => setFlowOpen(true)}>{t.flowShow}</Button>}
          {canWrite && <Button className="max-sm:h-10 max-sm:px-3 max-[319px]:px-2 max-[319px]:text-[13px]" onClick={() => { setMode('new'); toTop(); }}>{t.create}</Button>}
        </>
      )}
    >
      <div className="space-y-5">
        {!forming && flowOpen === false && (
          <Button variant="outline" className="w-full sm:hidden" onClick={() => setFlowOpen(true)}>{t.flowShow}</Button>
        )}
        {me.ready && flowOpen && mode === 'view' && (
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
          <div ref={paneRef} className="min-w-0 scroll-mt-20">
            {forming ? (
              <RallyForm
                key={mode === 'edit' ? sel?.id : 'new'}
                t={t}
                en={en}
                isStaff={me.isStaff}
                editing={mode === 'edit' ? sel : null}
                customers={customers}
                startAt={mode === 'edit' ? startAt : null}
                onSaved={replace}
                onCancel={() => { setMode('view'); void load(); }}
                onDone={(r) => { replace(r); setMode(mode === 'new' ? 'ready' : 'view'); toTop(); void load(); }}
              />
            ) : mode === 'ready' && sel ? (
              <Ready rally={sel} t={t} onHand={() => setDemo({ start: 5, auto: false })} onClose={() => { setMode('view'); toTop(); }} />
            ) : (
              <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
                <ul className="min-w-0 overflow-hidden rounded-card border bg-card">
                  {list.length === 0 && <li className="px-5 py-6 text-sm text-muted-foreground">{t.empty}</li>}
                  {list.map((r) => {
                    const active = r.id === selId;
                    const dim = r.state === 'ended' || r.state === 'stopped';
                    const cn_ = me.isStaff ? custName(r.customer_id) : undefined;
                    return (
                      <li key={r.id} className="border-b last:border-b-0">
                        <button
                          type="button"
                          onClick={() => choose(r.id)}
                          aria-current={active ? 'true' : undefined}
                          className={cn('block w-full px-5 py-4 text-left transition-colors', active ? 'bg-primary/5' : 'hover:bg-accent/60')}
                        >
                          <div className={cn('line-clamp-2 break-words text-[15px] font-bold', dim && 'text-muted-foreground')}>{r.name}</div>
                          <div className="mt-1 truncate text-[13px] text-muted-foreground">{subline(r, t, en)}</div>
                          {cn_ && <div className="mt-0.5 break-words text-[13px] text-muted-foreground">{cn_}</div>}
                        </button>
                      </li>
                    );
                  })}
                </ul>

                <div ref={detailRef} className="min-w-0 scroll-mt-20">
                  {sel ? (
                    <RallyDetail key={sel.id} rally={sel} t={t} en={en} canWrite={canWrite}
                      customer={me.isStaff ? custName(sel.customer_id) : undefined}
                      onEdit={(id) => { setStartAt(id ?? null); setMode('edit'); toTop(); }} onChanged={replace} />
                  ) : (
                    <div className="text-sm text-muted-foreground">{list.length ? t.pick : ''}</div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}

// S461: 作った直後に出す、始まるまでの準備
function Ready({ rally, t, onHand, onClose }: { rally: Rally; t: Dict; onHand: () => void; onClose: () => void }) {
  const [list, setList] = useState<Mission[] | null>(null);
  const [err, setErr] = useState(false);
  const [links, setLinks] = useState<LinkKind | null>(null);
  const load = useCallback(async () => {
    setErr(false);
    try { setList(await api.get<Mission[]>(`/rallies/${encodeURIComponent(rally.id)}/missions`)); } catch { setErr(true); }
  }, [rally.id]);
  useEffect(() => { void load(); }, [load]);

  const withMission = (list ?? []).filter((m) => m.title || m.button_url || m.limit_kind !== 'none');
  const cards = [
    ...(withMission.length ? [
      { k: 'qr', title: t.prepQr, note: t.prepQrNote, label: t.prepQrOpen, go: () => setLinks('qr') },
      { k: 'staff', title: t.prepStaff, note: t.prepStaffNote, label: t.prepStaffOpen, go: () => setLinks('staff') },
    ] : []),
    { k: 'hand', title: t.prepHand, note: t.prepHandNote, label: t.prepHandOpen, go: onHand },
  ];

  return (
    <div className="space-y-6 rounded-card border bg-card p-5 sm:p-7">
      <div>
        <h2 className="text-xl font-bold">{t.readyTitle}</h2>
        <div className="mt-1 break-words text-sm text-muted-foreground">{rally.name}</div>
      </div>
      {err ? (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">{t.loadFailed}<Button variant="outline" onClick={() => void load()}>{t.reload}</Button></div>
      ) : !list ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t.loading}</div>
      ) : (
        <>
          <h3 className="text-base font-bold">{t.prepTitle}</h3>
          <div className="grid gap-3 md:grid-cols-3">
            {cards.map((c, i) => (
              <div key={c.k} className="flex min-w-0 flex-col gap-1.5 rounded-[14px] border p-4">
                <div className="text-[15px] font-bold">{i + 1}　{c.title}</div>
                <div className="pb-2 text-[13px] leading-relaxed text-muted-foreground">{c.note}</div>
                <Button variant="outline" className="mt-auto" onClick={c.go}>{c.label}</Button>
              </div>
            ))}
          </div>
        </>
      )}
      <Button onClick={onClose}>{t.readyClose}</Button>
      <LinksDialog kind={links} list={withMission} rallyId={rally.id} t={t} onClose={() => setLinks(null)}
        onSaved={(m) => setList((cur) => (cur ?? []).map((x) => (x.device_id === m.device_id ? m : x)))} />
    </div>
  );
}

function RallyDetail({ rally, t, en, canWrite, customer, onEdit, onChanged }: {
  rally: Rally;
  t: Dict;
  en: boolean;
  canWrite: boolean;
  customer?: string;
  onEdit: (deviceId?: string) => void;
  onChanged: (r: Rally) => void;
}) {
  const [res, setRes] = useState<RallyResults | null>(null);
  const [resErr, setResErr] = useState(false);
  const [code, setCode] = useState('');
  const [codeMsg, setCodeMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [stopOpen, setStopOpen] = useState(false);
  const [stopErr, setStopErr] = useState<string | null>(null);
  const [missions, setMissions] = useState<Mission[] | null>(null);
  const [misErr, setMisErr] = useState(false);
  const [links, setLinks] = useState<{ kind: LinkKind; id: string } | null>(null);
  const [openRow, setOpenRow] = useState<'undo' | 'url' | null>(null);

  const loadRes = useCallback(async () => {
    setResErr(false);
    try {
      setRes(await api.get<RallyResults>(`/rallies/${encodeURIComponent(rally.id)}/results`));
    } catch {
      setResErr(true);
    }
  }, [rally.id]);

  const loadMis = useCallback(async () => {
    setMisErr(false);
    try {
      setMissions(await api.get<Mission[]>(`/rallies/${encodeURIComponent(rally.id)}/missions`));
    } catch {
      setMisErr(true);
    }
  }, [rally.id]);

  useEffect(() => { void loadRes(); void loadMis(); }, [loadRes, loadMis]);

  const counts = res ?? rally;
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

  const todayText = (m: Mission) => {
    if (m.limit_kind === 'daily' && m.limit_n) return `${num(m.today)} / ${num(m.limit_n)}`;
    if (m.limit_kind === 'total' && m.left != null) return t.todayLeft(num(m.today), num(m.left));
    return num(m.today);
  };
  const need = Math.min(rally.need ?? rally.devices.length, rally.devices.length);
  const meta = [t.fromTo(jpDate(rally.starts_on, en), jpDate(rally.ends_on, en)), t.needGet(need, rally.prize ?? ''), customer ?? null].filter((x): x is string => !!x);
  const canSet = canWrite && !rally.stopped;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className={cn('break-words text-xl font-bold', rally.stopped && 'text-muted-foreground')}>{rally.name}</h2>
          <div className="mt-1.5 space-y-0.5 text-sm text-muted-foreground">
            {meta.map((m) => <div key={m} className="break-words">{m}</div>)}
          </div>
          {rally.stopped && <div className="mt-1 text-sm text-muted-foreground">{t.stopped}</div>}
        </div>
        {canStop && (
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" size="sm" onClick={() => onEdit()}>{t.edit}</Button>
            <Button variant="outline" size="sm" onClick={() => { setStopErr(null); setStopOpen(true); }}>{t.stop}</Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        {([['players', t.players], ['completed', t.completed], ['redeemed', t.redeemed]] as const).map(([k, label]) => (
          <div key={k} className="min-w-0 rounded-[14px] border bg-card px-2.5 py-4 sm:px-5 sm:py-5">
            <div className="whitespace-nowrap text-[clamp(17px,5.2vw,22px)] font-bold leading-none tabular-nums sm:text-[30px]"><Flow text={num(counts[k])} /></div>
            <div className="mt-2 text-xs leading-snug text-muted-foreground sm:text-sm">{label}</div>
          </div>
        ))}
      </div>

      <div className="overflow-hidden rounded-card border bg-card">
        <h3 className="px-4 py-4 text-base font-bold sm:px-5">{t.booths}</h3>
        {(resErr || misErr) && (
          <div className="flex flex-wrap items-center gap-3 border-t px-4 py-3 text-sm text-muted-foreground sm:px-5">
            {t.loadFailed}
            <Button variant="outline" size="sm" onClick={() => { void loadRes(); void loadMis(); }}>{t.reload}</Button>
          </div>
        )}
        <ul>
          {rally.devices.map((d) => {
            const m = missions?.find((x) => x.device_id === d.device_id);
            const st = res?.devices.find((x) => x.device_id === d.device_id);
            const names = d.machines?.length ? d.machines.map((x) => x.name) : [d.name];
            const wait = <Loader2 className="ml-auto h-4 w-4 animate-spin text-muted-foreground" />;
            return (
              <li key={d.device_id} className="grid grid-cols-[48px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-4 gap-y-3 border-t px-4 py-4 sm:grid-cols-[48px_minmax(0,1fr)_100px_76px] sm:px-5 xl:grid-cols-[48px_minmax(0,1fr)_100px_76px_auto]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={m?.stamp_url || `${api.baseUrl}/rally/stamp/zeromaru.png`} alt="" className="h-12 w-12 rounded-full border-2 border-[#e0301e] bg-[#fff5f3] object-contain p-1" />
                <div className="col-span-2 min-w-0 sm:col-span-1">
                  <div className="break-words text-[15px] font-bold">{d.label}</div>
                  <div className="break-words text-[13px] text-muted-foreground">{t.machineNo(names.join('・'))}</div>
                  {m && <div className="break-words text-[13px] text-muted-foreground">{m.title || t.noMission}</div>}
                </div>
                <div className="col-start-2 sm:col-start-auto sm:text-right">
                  <div className="text-xs text-muted-foreground">{t.todayCol}</div>
                  <div className="break-words text-base font-bold tabular-nums">{m ? todayText(m) : misErr ? '' : wait}</div>
                </div>
                <div className="sm:text-right">
                  <div className="text-xs text-muted-foreground">{t.stampCol}</div>
                  <div className="text-base font-bold tabular-nums">{st ? num(st.stamps) : resErr ? '' : wait}</div>
                </div>
                {m && (
                  <div className="col-span-3 flex flex-wrap gap-2 sm:col-span-4 sm:justify-end xl:col-span-1">
                    <Button variant="outline" size="sm" className="flex-1 sm:flex-none" aria-label={`${d.label} ${t.boothQr}`} onClick={() => setLinks({ kind: 'qr', id: d.device_id })}>{t.qrShort}</Button>
                    {canSet && m.staff_url && <Button variant="outline" size="sm" className="flex-1 sm:flex-none" aria-label={`${d.label} ${t.staffLink}`} onClick={() => setLinks({ kind: 'staff', id: d.device_id })}>{t.staffShort}</Button>}
                    {canSet && <Button variant="outline" size="sm" className="flex-1 sm:flex-none" aria-label={`${d.label} ${t.missionCol}`} onClick={() => onEdit(d.device_id)}>{t.missionCol}</Button>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <LinksDialog kind={links?.kind ?? null} list={(missions ?? []).filter((m) => m.device_id === links?.id)} rallyId={rally.id} t={t} onClose={() => setLinks(null)}
        onSaved={(m) => setMissions((cur) => (cur ?? []).map((x) => (x.device_id === m.device_id ? m : x)))} />

      <div className="divide-y rounded-card border bg-card px-4 sm:px-5">
        {canWrite && (
          <div>
            <button type="button" aria-expanded={openRow === 'undo'} onClick={() => setOpenRow(openRow === 'undo' ? null : 'undo')} className="flex min-h-[52px] w-full items-center justify-between gap-3 text-left text-sm font-bold">
              {t.unredeemTitle}<ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', openRow === 'undo' && 'rotate-180')} />
            </button>
            {openRow === 'undo' && (
              <div className="space-y-2 pb-5">
                <label htmlFor="rly-code" className="text-sm text-muted-foreground">{t.code}</label>
                <div className="flex max-w-[420px] gap-2">
                  <Input
                    id="rly-code"
                    value={code}
                    maxLength={10}
                    autoComplete="off"
                    autoCapitalize="characters"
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
          </div>
        )}
        <div>
          <button type="button" aria-expanded={openRow === 'url'} onClick={() => setOpenRow(openRow === 'url' ? null : 'url')} className="flex min-h-[52px] w-full items-center justify-between gap-3 text-left text-sm font-bold">
            {t.bookUrl}<ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', openRow === 'url' && 'rotate-180')} />
          </button>
          {openRow === 'url' && <div className="pb-5"><CopyRow value={rally.book_url} t={t} label={t.bookUrl} /></div>}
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
