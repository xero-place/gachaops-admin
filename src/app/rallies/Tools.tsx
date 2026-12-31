'use client';

// S494: 受付用のリンク・QR のまとめ印刷・台の入れ替え・景品を渡した人
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { CopyRow } from './Links';
import s from './Print.module.css';
import { devicesBody, errText, jpTime, type Candidate, type Dict, type Rally, type RallyDevice, type RallyResults, type Redeemed, type Sheets } from './shared';

const root = (r: Rally) => `/rallies/${encodeURIComponent(r.id)}`;

function useSheets(rally: Rally, open: boolean) {
  const [data, setData] = useState<Sheets | null>(null);
  const [err, setErr] = useState(false);
  const path = root(rally);
  const load = useCallback(async () => {
    setErr(false);
    setData(null);
    try { setData(await api.get<Sheets>(`${path}/qrs`)); } catch { setErr(true); }
  }, [path]);
  useEffect(() => { if (open) void load(); }, [open, load]);
  return { data, err, load };
}

function Wait({ err, t, onRetry }: { err: boolean; t: Dict; onRetry: () => void }) {
  return err ? (
    <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">{t.loadFailed}<Button variant="outline" onClick={onRetry}>{t.reload}</Button></div>
  ) : (
    <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t.loading}</div>
  );
}

/* eslint-disable @next/next/no-img-element */
export function DeskDialog({ rally, open, t, onClose, onRenewed }: {
  rally: Rally; open: boolean; t: Dict; onClose: () => void; onRenewed: (r: Rally) => void;
}) {
  const { data, err, load } = useSheets(rally, open);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (open) { setAsk(false); setMsg(null); } }, [open]);

  const renew = async () => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      onRenewed(await api.post<Rally>(`${root(rally)}/desk-link`));
      setAsk(false);
      void load();
    } catch (e) {
      setMsg(errText(e, t, t.errAction));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[calc(100dvh-24px)] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="pr-6">{t.desk}</DialogTitle>
          <DialogDescription>{t.deskNote}</DialogDescription>
        </DialogHeader>
        {ask ? (
          <div className="space-y-3 rounded-[10px] bg-muted p-4 text-sm">
            <div className="font-bold">{t.deskRenewAsk}</div>
            <div className="text-muted-foreground">{t.deskRenewNote}</div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void renew()} disabled={busy}>{busy && <Loader2 className="animate-spin" />}{t.renew}</Button>
              <Button variant="outline" onClick={() => setAsk(false)} disabled={busy}>{t.cancel}</Button>
            </div>
          </div>
        ) : (
          <>
            {data ? <img src={data.desk} alt="QR" className="mx-auto h-48 w-48 [image-rendering:pixelated]" /> : <Wait err={err} t={t} onRetry={() => void load()} />}
            <CopyRow value={rally.desk_url ?? ''} t={t} label={t.desk} extra={<Button variant="outline" className="shrink-0" onClick={() => setAsk(true)}>{t.renew}</Button>} />
            <div className="text-[13px] text-muted-foreground">{t.deskLeak}</div>
          </>
        )}
        {msg && <div role="alert" className="text-sm text-destructive">{msg}</div>}
      </DialogContent>
    </Dialog>
  );
}

function Pages({ rally, data, t }: { rally: Rally; data: Sheets; t: Dict }) {
  const cards = [{ label: rally.name, name: t.printBook, qr: data.book }, ...data.machines];
  const pages = Array.from({ length: Math.ceil(cards.length / 4) }, (_, i) => cards.slice(i * 4, i * 4 + 4));
  return (
    <>
      {pages.map((p, i) => (
        <div key={i} className={s.page}>
          {p.map((c, k) => (
            <div key={k} className={s.card}>
              <div className={s.label}>{c.label}</div>
              <div className={cn(s.name, c.name.length > 6 && s.long)}>{c.name}</div>
              <img src={c.qr} alt="QR" />
              <div className={s.scan}>{t.printScan}</div>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

export function PrintDialog({ rally, open, t, onClose }: { rally: Rally; open: boolean; t: Dict; onClose: () => void }) {
  const { data, err, load } = useSheets(rally, open);
  const paid = !!data && new Set(data.machines.map((m) => m.label)).size < rally.devices.length;  // 貼る QR の無い場所がある
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="flex max-h-[calc(100dvh-24px)] flex-col sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="pr-6">{t.printAll}</DialogTitle>
          <DialogDescription className={cn(!paid && 'sr-only')}>{paid ? t.printPaid : t.printAll}</DialogDescription>
        </DialogHeader>
        {data ? <div className={s.view}><Pages rally={rally} data={data} t={t} /></div> : <Wait err={err} t={t} onRetry={() => void load()} />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t.close}</Button>
          <Button onClick={() => window.print()} disabled={!data}>{t.print}</Button>
        </DialogFooter>
        {data && createPortal(<div className={s.paper} data-paper=""><style media="print">{'@page{size:A4 portrait;margin:0}body>*:not([data-paper]){display:none!important}'}</style><Pages rally={rally} data={data} t={t} /></div>, document.body)}
      </DialogContent>
    </Dialog>
  );
}

export function SwapDialog({ rally, booth, t, onClose, onDone }: {
  rally: Rally; booth: RallyDevice | null; t: Dict; onClose: () => void; onDone: (r: Rally, name: string) => void;
}) {
  const [cands, setCands] = useState<Candidate[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const machines = booth ? (booth.machines?.length ? booth.machines : [{ device_id: booth.device_id, name: booth.name }]) : [];
  const boothId = booth?.device_id;
  // 台が 2 台以上ある、ほかの場所の台
  const others = rally.devices.filter((d) => d.device_id !== boothId && (d.machines?.length ?? 0) > 1);

  const load = useCallback(async () => {
    setLoadErr(false);
    setCands(null);
    try {
      const list = await api.get<Candidate[]>(`/rallies/candidates?customer_id=${encodeURIComponent(rally.customer_id)}`);
      setCands(list.filter((c) => !c.busy.some((b) => b.rally_id === rally.id || (b.starts_on <= rally.ends_on && b.ends_on >= rally.starts_on))));
    } catch { setLoadErr(true); }
  }, [rally.customer_id, rally.id, rally.starts_on, rally.ends_on]);

  useEffect(() => {
    if (!boothId) return;
    setFrom('');
    setTo('');
    setErr(null);
    void load();
  }, [boothId, load]);

  const out = machines.length === 1 ? machines[0].device_id : from;

  const save = async () => {
    if (!booth || !out || !to || busy) return;
    setBusy(true);
    setErr(null);
    try {
      // ほかの人が直したあとかもしれないので、いまの形を読み直してから替える
      const now = await api.get<Rally>(root(rally));
      const has = now.devices.some((d) => (d.machines?.length ? d.machines : [d]).some((x) => x.device_id === out));
      const src = now.devices.find((d) => d.machines?.some((x) => x.device_id === to));
      if (!has || (src && (src.machines?.length ?? 0) < 2)) { onDone(now, ''); onClose(); return; }
      const name = [...(cands ?? []), ...rally.devices.flatMap((d) => d.machines ?? [])].find((x) => x.device_id === to)?.name ?? '';
      onDone(await api.put<Rally>(root(rally), {
        name: now.name, starts_on: now.starts_on, ends_on: now.ends_on, need: now.need, prize: now.prize,
        devices: devicesBody(now, { from: out, to }),
      }), name);
      onClose();
    } catch (e) {
      setErr(errText(e, t, t.errSave));
    } finally {
      setBusy(false);
    }
  };

  const chip = (on: boolean) => cn('inline-flex min-h-11 max-w-full items-center rounded-[10px] border-[1.5px] px-4 text-sm font-bold', on ? 'border-primary bg-primary/5' : 'border-input bg-card hover:bg-accent');
  const pick = (list: { device_id: string; name: string }[], value: string, set: (v: string) => void) => (
    <div className="flex max-h-[34dvh] flex-wrap gap-2 overflow-y-auto">
      {list.map((x) => <button key={x.device_id} type="button" aria-pressed={value === x.device_id} disabled={busy} className={chip(value === x.device_id)} onClick={() => { set(x.device_id); setErr(null); }}>{x.name}</button>)}
    </div>
  );

  return (
    <Dialog open={!!booth} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[calc(100dvh-24px)] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="pr-6">{t.swapTitle(booth?.label ?? '')}</DialogTitle>
          <DialogDescription>{t.swapNote}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2"><div className="text-sm font-bold">{t.swapFrom}</div>{pick(machines, out, setFrom)}</div>
        <div className="space-y-2">
          <div className="text-sm font-bold">{t.swapTo}</div>
          {!cands ? <Wait err={loadErr} t={t} onRetry={() => void load()} /> : cands.length ? pick(cands, to, setTo) : others.length ? null : <div className="text-sm text-muted-foreground">{t.swapNone}</div>}
          {cands && others.map((d) => (
            <div key={d.device_id} className="space-y-1.5 pt-1">
              <div className="break-words text-[13px] text-muted-foreground">{t.swapOther(d.label)}</div>
              {pick(d.machines ?? [], to, setTo)}
            </div>
          ))}
        </div>
        {err && <div role="alert" className="text-sm text-destructive">{err}</div>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>{t.cancel}</Button>
          <Button onClick={() => void save()} disabled={busy || !out || !to}>{busy && <Loader2 className="animate-spin" />}{t.swap}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const FEW = 5;

export function RedeemedCard({ rally, count, t, en, canWrite, onUndone }: {
  rally: Rally; count: number; t: Dict; en: boolean; canWrite: boolean; onUndone: (r: RallyResults) => void;
}) {
  const [list, setList] = useState<Redeemed[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [all, setAll] = useState(false);
  const [ask, setAsk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const path = root(rally);

  const load = useCallback(async () => {
    setLoadErr(false);
    try { setList(await api.get<Redeemed[]>(`${path}/redeemed`)); } catch { setLoadErr(true); }
  }, [path]);
  useEffect(() => { void load(); }, [load, count]);

  const undo = async () => {
    if (!ask || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<RallyResults>(`${path}/unredeem`, { code: ask });
      setList((cur) => (cur ?? []).filter((x) => x.code !== ask));
      setAsk(null);
      onUndone(r);
    } catch (e) {
      setErr(errText(e, t, t.errAction));
    } finally {
      setBusy(false);
    }
  };

  const shown = all ? list ?? [] : (list ?? []).slice(0, FEW);
  return (
    <div className="overflow-hidden rounded-card border bg-card">
      <h3 className="px-4 py-4 text-base font-bold sm:px-5">{t.redeemed}</h3>
      {!list ? <div className="border-t px-4 py-4 sm:px-5"><Wait err={loadErr} t={t} onRetry={() => void load()} /></div>
        : list.length === 0 ? <div className="border-t px-4 py-4 text-sm text-muted-foreground sm:px-5">{t.redeemedNone}</div> : (
          <ul>
            {shown.map((x) => (
              <li key={x.code} className="flex min-h-[60px] items-center gap-3 border-t px-4 py-2.5 sm:px-5">
                <div className="flex min-w-0 flex-1 flex-col gap-x-8 sm:flex-row sm:items-center">
                  <span className="whitespace-nowrap text-sm tabular-nums sm:w-[190px]">{jpTime(x.redeemed_at, en)}</span>
                  <span className="whitespace-nowrap text-[15px] font-bold tracking-wide">{x.code}</span>
                </div>
                {canWrite && <Button variant="outline" size="sm" className="shrink-0" aria-label={`${x.code} ${t.unredeem}`} onClick={() => { setErr(null); setAsk(x.code); }}>{t.unredeem}</Button>}
              </li>
            ))}
          </ul>
        )}
      {list && !all && list.length > FEW && <div className="border-t px-4 py-3 sm:px-5"><Button variant="ghost" className="px-0" onClick={() => setAll(true)}>{t.redeemedAll(list.length)}</Button></div>}
      <Dialog open={!!ask} onOpenChange={(o) => { if (!o && !busy) setAsk(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="pr-6">{t.undoAsk(ask ?? '')}</DialogTitle>
            <DialogDescription>{t.undoNote}</DialogDescription>
          </DialogHeader>
          {err && <div role="alert" className="text-sm text-destructive">{err}</div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsk(null)} disabled={busy}>{t.cancel}</Button>
            <Button onClick={() => void undo()} disabled={busy}>{busy && <Loader2 className="animate-spin" />}{t.unredeem}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
