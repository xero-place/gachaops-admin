'use client';

// S439: スタンプラリーの流れ（イラスト）とデモ。見るだけの画面で、マシンや在庫には何もしない
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { hasMission, jpDate, num, type Dict, type Mission, type Rally } from './shared';
import s from './Demo.module.css';
import { tr } from '@/i18n/tr';

const INK = '#1f1d2b';
const RED = '#e60012';
const YELLOW = '#f7c600';
const CLOSED_KEY = 'gachaops_rally_flow_closed';
const STEP_MS = 3600;
const QR_PATH = 'M0 0h7v1h-7zM8 0h3v1h-3zM12 0h1v1h-1zM14 0h7v1h-7zM0 1h1v1h-1zM6 1h1v1h-1zM9 1h2v1h-2zM12 1h1v1h-1zM14 1h1v1h-1zM20 1h1v1h-1zM0 2h1v1h-1zM2 2h3v1h-3zM6 2h1v1h-1zM9 2h4v1h-4zM14 2h1v1h-1zM16 2h3v1h-3zM20 2h1v1h-1zM0 3h1v1h-1zM2 3h3v1h-3zM6 3h1v1h-1zM8 3h1v1h-1zM11 3h1v1h-1zM14 3h1v1h-1zM16 3h3v1h-3zM20 3h1v1h-1zM0 4h1v1h-1zM2 4h3v1h-3zM6 4h1v1h-1zM8 4h3v1h-3zM12 4h1v1h-1zM14 4h1v1h-1zM16 4h3v1h-3zM20 4h1v1h-1zM0 5h1v1h-1zM6 5h1v1h-1zM8 5h1v1h-1zM11 5h1v1h-1zM14 5h1v1h-1zM20 5h1v1h-1zM0 6h7v1h-7zM8 6h1v1h-1zM10 6h1v1h-1zM12 6h1v1h-1zM14 6h7v1h-7zM8 7h1v1h-1zM10 7h3v1h-3zM0 8h1v1h-1zM4 8h1v1h-1zM6 8h3v1h-3zM11 8h1v1h-1zM13 8h5v1h-5zM20 8h1v1h-1zM1 9h2v1h-2zM8 9h2v1h-2zM11 9h2v1h-2zM15 9h4v1h-4zM20 9h1v1h-1zM1 10h1v1h-1zM3 10h9v1h-9zM14 10h1v1h-1zM16 10h2v1h-2zM19 10h2v1h-2zM3 11h1v1h-1zM8 11h3v1h-3zM13 11h2v1h-2zM20 11h1v1h-1zM0 12h1v1h-1zM2 12h2v1h-2zM6 12h1v1h-1zM9 12h2v1h-2zM12 12h4v1h-4zM17 12h2v1h-2zM8 13h1v1h-1zM12 13h4v1h-4zM19 13h1v1h-1zM0 14h7v1h-7zM8 14h3v1h-3zM12 14h1v1h-1zM16 14h3v1h-3zM0 15h1v1h-1zM6 15h1v1h-1zM9 15h1v1h-1zM11 15h2v1h-2zM15 15h1v1h-1zM20 15h1v1h-1zM0 16h1v1h-1zM2 16h3v1h-3zM6 16h1v1h-1zM8 16h4v1h-4zM13 16h2v1h-2zM16 16h2v1h-2zM20 16h1v1h-1zM0 17h1v1h-1zM2 17h3v1h-3zM6 17h1v1h-1zM10 17h3v1h-3zM19 17h2v1h-2zM0 18h1v1h-1zM2 18h3v1h-3zM6 18h1v1h-1zM9 18h1v1h-1zM11 18h1v1h-1zM14 18h2v1h-2zM0 19h1v1h-1zM6 19h1v1h-1zM9 19h2v1h-2zM13 19h2v1h-2zM17 19h2v1h-2zM20 19h1v1h-1zM0 20h7v1h-7zM8 20h2v1h-2zM12 20h5v1h-5zM19 20h2v1h-2z';
const zeromaru = () => `${api.baseUrl}/rally/stamp/zeromaru.png`;

type Step = 'qr' | 'mission' | 'staff' | 'pay' | 'turn' | 'stamp' | 'gift';
type Route = 'mission' | 'cashless';
const ROUTES: Record<Route, Step[]> = {
  mission: ['qr', 'mission', 'staff', 'turn', 'stamp', 'gift'],
  cashless: ['qr', 'pay', 'turn', 'stamp', 'gift'],
};

type Booth = { id: string; label: string; title: string; note: string; button: string; stamp: string };
type Sample = { name: string; until: string; need: number; booths: Booth[] };

const SAMPLE_BOOTHS = [
  ['A会場', 'LINE で友だち追加', 'LINE を開く'],
  ['B会場', 'アンケートに答える', 'アンケートを開く'],
  ['C会場', 'Instagram をフォロー', 'Instagram を開く'],
  ['D会場', 'LINE で友だち追加', 'LINE を開く'],
  ['E会場', 'アンケートに答える', 'アンケートを開く'],
  ['F会場', 'Instagram をフォロー', 'Instagram を開く'],
];

function toSample(rally: Rally | null, missions: Mission[] | null): Sample {
  if (!rally || rally.devices.length === 0) {
    return {
      name: tr('スタンプラリー'), until: '', need: SAMPLE_BOOTHS.length,
      booths: SAMPLE_BOOTHS.map(([label, title, button]) => ({ id: label, label: tr(label), title: tr(title), note: '', button: tr(button), stamp: zeromaru() })),
    };
  }
  return {
    name: rally.name,
    until: tr('{0}まで', jpDate(rally.ends_on)),
    need: Math.min(rally.need ?? rally.devices.length, rally.devices.length),
    booths: rally.devices.map((d) => {
      const m = missions?.find((x) => x.device_id === d.device_id);
      const set = !!m && !!(m.title || m.button_url);
      return {
        id: d.device_id,
        label: d.label,
        title: set ? m.title || tr('ミッション') : tr(SAMPLE_BOOTHS[0][1]),
        note: set ? m.note ?? '' : '',
        button: set ? (m.button_url ? m.button_label || tr('開く') : '') : tr(SAMPLE_BOOTHS[0][2]),
        stamp: m?.stamp_url || zeromaru(),
      };
    }),
  };
}

// ── イラストの部品 ──
function Qr({ x = 0, y = 0, size }: { x?: number; y?: number; size?: number }) {
  if (size === undefined) return <svg viewBox="0 0 21 21" aria-hidden="true"><path d={QR_PATH} fill={INK} /></svg>;
  return <path d={QR_PATH} fill={INK} transform={`translate(${x} ${y}) scale(${size / 21})`} />;
}

function Machine({ x, y, qr, moving }: { x: number; y: number; qr?: boolean; moving?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width="60" height="92" rx="8" fill="#fff" stroke={INK} strokeWidth="3" />
      <rect x="7" y="7" width="46" height="36" rx="3" fill={qr ? '#fff' : '#e9e3f4'} stroke={INK} strokeWidth="2.4" />
      {qr ? <Qr x={17} y={12} size={26} /> : <image href={zeromaru()} x="17" y="10" width="26" height="30" />}
      <g className={moving ? s.handle : undefined}>
        <circle cx="30" cy="58" r="10" fill={YELLOW} stroke={INK} strokeWidth="2.6" />
        <path d="M30 51v14" stroke={INK} strokeWidth="4" strokeLinecap="round" />
      </g>
      <rect x="14" y="74" width="32" height="12" rx="4" fill={INK} />
    </g>
  );
}

function Capsule({ x, y, r, moving }: { x: number; y: number; r: number; moving?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={moving ? s.drop : undefined}>
        <circle r={r} fill="#fff" stroke={INK} strokeWidth="2.6" />
        <path d={`M${-r} 0a${r} ${r} 0 0 0 ${2 * r} 0z`} fill={RED} stroke={INK} strokeWidth="2.6" />
      </g>
    </g>
  );
}

function Handset({ x, y, scale = 1, children }: { x: number; y: number; scale?: number; children: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <rect width="42" height="74" rx="8" fill="#fff" stroke={INK} strokeWidth="3" />
      {children}
    </g>
  );
}

function Arrow({ x, y }: { x: number; y: number }) {
  return <path d={`M${x} ${y}h16m-6-6l6 6-6 6`} fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />;
}

function Picture({ step }: { step: Step }) {
  const inner: Record<Step, ReactNode> = {
    qr: (
      <>
        <Machine x={22} y={14} qr /><Arrow x={88} y={60} />
        <Handset x={110} y={26}>
          <Qr x={11} y={25} size={20} />
          <path d="M6 27v-7h7M29 20h7v7M36 43v7h-7M13 50H6v-7" fill="none" stroke={RED} strokeWidth="2.6" />
        </Handset>
      </>
    ),
    mission: (
      <Handset x={56} y={16} scale={1.18}>
        <path d="M8 18h26v17H20l-6 6v-6H8z" fill="#fff" stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />
        <path d="M21 31c-9-6-4-11 0-7 4-4 9 1 0 7z" fill={RED} />
        <rect x="8" y="50" width="26" height="10" rx="3" fill={RED} />
      </Handset>
    ),
    staff: (
      <>
        <Handset x={20} y={24}><Qr x={9} y={23} size={24} /></Handset>
        <Arrow x={73} y={61} />
        <Handset x={98} y={24}>
          <circle cx="21" cy="36" r="13" fill="#20a35a" />
          <path d="M15 36.5l4.3 4.4 7.6-8.6" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        </Handset>
      </>
    ),
    pay: (
      <Handset x={56} y={16} scale={1.18}>
        <text x="21" y="34" textAnchor="middle" fontSize="16" fontWeight="700" fill={INK}>¥</text>
        <rect x="7" y="46" width="28" height="12" rx="3.5" fill={RED} />
      </Handset>
    ),
    turn: (
      <>
        <Machine x={44} y={14} /><Capsule x={126} y={88} r={13} />
        <path d="M116 44a30 30 0 0 1 0 28m9-5l-9 6-3-10" fill="none" stroke={RED} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
    stamp: (
      <>
        <rect x="22" y="18" width="116" height="84" rx="10" fill="#fff" stroke={INK} strokeWidth="3" />
        {[0, 1].map((i) => (
          <g key={i}>
            <circle cx={47 + i * 33} cy="60" r="13.5" fill="#fff5f3" stroke={RED} strokeWidth="2.4" />
            <image href={zeromaru()} x={38 + i * 33} y="49" width="18" height="22" />
          </g>
        ))}
        <circle cx="113" cy="60" r="13.5" fill="none" stroke="#bbb8c6" strokeWidth="2.4" strokeDasharray="4 4" />
      </>
    ),
    gift: (
      <>
        <rect x="50" y="52" width="60" height="46" rx="5" fill="#fff" stroke={INK} strokeWidth="3" />
        <rect x="44" y="38" width="72" height="17" rx="4" fill={RED} stroke={INK} strokeWidth="3" />
        <path d="M80 38v60" stroke={YELLOW} strokeWidth="9" />
        <path d="M80 37c-22-4-20-22-8-19 6 2 8 11 8 19 0-8 2-17 8-19 12-3 14 15-8 19z" fill={YELLOW} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      </>
    ),
  };
  return <svg viewBox="0 0 160 120" aria-hidden="true">{inner[step]}</svg>;
}

// ── スマホの画面（文字は実際のお客さん・スタッフの画面と同じ） ──
function Phone({ caption, camera, shake, children }: { caption: string; camera?: boolean; shake?: boolean; children: ReactNode }) {
  return (
    <div className={s.dev}>
      <small>{caption}</small>
      <div className={cn(s.phone, camera && s.camera, shake && s.shake)}>
        {camera ? children : <div className={s.inner}><div className={s.logo}>GTCHA X</div>{children}</div>}
      </div>
    </div>
  );
}

function Book({ data, booth, filled, fresh }: { data: Sample; booth: Booth; filled: number; fresh?: boolean }) {
  const total = data.booths.length;
  const at = data.booths.indexOf(booth);
  // 台が多いときは、選んだブースが入る 6 台だけを出す
  const from = Math.max(0, Math.min(at - 2, total - 6));
  const shown = data.booths.slice(from, from + 6);
  const on = new Set([booth, ...shown.filter((x) => x !== booth)].slice(0, filled));
  const all = filled >= total;
  return (
    <>
      <div className={s.h}>{data.name}</div>
      <div className={s.eye}>{all ? tr('{0}{1}すべてそろいました', num(total), total < 10 ? tr('つ') : tr('個')) : data.until}</div>
      {filled < data.need && <div className={s.count}><small>{tr('あと')}</small>{num(data.need - filled)}<small>{tr('{0}で景品と交換', data.need - filled < 10 ? tr('つ') : tr('個'))}</small></div>}
      <div className={s.grid}>
        {shown.map((x, i) => (
          <div key={x.id} className={cn(s.cell, on.has(x) && s.on, fresh && x === booth && s.fresh)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <div className={s.ring}>{on.has(x) ? <img src={x.stamp} alt="" /> : from + i + 1}</div>
            <span>{x.label}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function Scene({ step, data, booth, t }: { step: Step; data: Sample; booth: Booth; t: Dict }) {
  const total = data.booths.length;
  switch (step) {
    case 'qr':
      return (
        <>
          <svg viewBox="0 0 70 100" className={s.sideMachine} aria-hidden="true"><Machine x={5} y={4} qr /></svg>
          <Phone caption={t.demoGuest} camera><div><Qr /></div><div className={s.scan} /></Phone>
        </>
      );
    case 'mission':
      return (
        <Phone caption={t.demoGuest}>
          <div className={s.eye}>{booth.label}</div>
          <div className={s.h}>{tr('ミッションをして無料でガチャを1回')}</div>
          <div className={s.box}>
            <div className={s.line}><b>1</b><span>{booth.title}</span></div>
            {booth.note && <div className={s.note}>{booth.note}</div>}
            {booth.button && <div className={cn(s.go, s.tap)}>{booth.button}</div>}
            <div className={s.gap} />
            <div className={s.line}><b>2</b><span>{tr('QRをスタッフに見せる')}</span></div>
            <div className={s.main}>{tr('スタッフに見せるQRを出す')}</div>
            <div className={s.gap} />
            <div className={s.line}><b>3</b><span>{tr('ハンドルを回す')}</span></div>
          </div>
        </Phone>
      );
    case 'staff':
      return (
        <>
          <Phone caption={t.demoGuest}>
            <div className={s.eye}>{booth.label}</div>
            <div className={s.h}>{tr('スタッフに見せてください')}</div>
            <div className={s.mid}><div className={s.qr}><Qr /></div><div className={s.left}>{tr('あと 9:42')}</div></div>
          </Phone>
          <Phone caption={t.demoStaff}>
            <div className={s.eye}>{tr('スタッフ')}</div>
            <div className={s.h}>{booth.label}</div>
            <div className={cn(s.mid, s.pop)}>
              <div className={s.okMark}>
                <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
              </div>
              <div className={s.okText}>{tr('回せます')}</div>
            </div>
          </Phone>
        </>
      );
    case 'pay':
      return (
        <Phone caption={t.demoGuest}>
          <div className={s.mid}><div className={s.left}>{tr('お支払い')}</div><div className={s.price}>¥300</div></div>
          <div className={cn(s.main, s.tap)}>{tr('支払う')}</div>
        </Phone>
      );
    case 'turn':
      return (
        <svg viewBox="0 0 110 104" className={s.bigMachine} aria-hidden="true">
          <Machine x={16} y={5} moving /><Capsule x={92} y={86} r={11} moving />
        </svg>
      );
    case 'stamp':
      return (
        <Phone caption={t.demoGuest} shake>
          <Book data={data} booth={booth} filled={Math.max(1, Math.min(4, data.need - 1, total))} fresh />
        </Phone>
      );
    case 'gift':
      return (
        <>
          <Phone caption={t.demoGuest}>
            <div className={s.gift}>{tr('受付でこの画面を見せてください')}<div className={s.giftQr}><Qr /></div><b>K7P-4XR</b></div>
            <Book data={data} booth={booth} filled={Math.max(1, data.need)} />
          </Phone>
          <Phone caption={t.demoDesk}>
            <div className={cn(s.gift, s.pop)}>{t.demoSwap}<b>K7P-4XR</b><span>{tr('景品を渡した')}</span></div>
            <Book data={data} booth={booth} filled={Math.max(1, data.need)} />
          </Phone>
        </>
      );
  }
}

function stepName(t: Dict, x: Step): string {
  return { qr: t.stepQr, mission: t.stepMission, staff: t.stepStaff, pay: t.stepPay, turn: t.stepTurn, stamp: t.stepStamp, gift: t.stepGift }[x];
}
function stepSay(t: Dict, x: Step): string {
  return { qr: t.sayQr, mission: t.sayMission, staff: t.sayStaff, pay: t.sayPay, turn: t.sayTurn, stamp: t.sayStamp, gift: t.sayGift }[x];
}

export function DemoBody({ rally, start, auto, t, onClose, onBack }: {
  rally: Rally | null; start: number; auto: boolean; t: Dict; onClose: () => void; onBack?: () => void;
}) {
  const [missions, setMissions] = useState<Mission[] | null>(null);
  const [route, setRoute] = useState<Route>('mission');
  const chose = useRef(false);  // 自分で選んだあとは変えない
  const [at, setAt] = useState(start);
  const [play, setPlay] = useState(auto);
  const [boothId, setBoothId] = useState('');
  const rallyId = rally?.id;

  useEffect(() => {
    if (!rallyId) return;
    let live = true;
    // 読めなくても、見本の内容でデモは動かす
    api.get<Mission[]>(`/rallies/${encodeURIComponent(rallyId)}/missions`)
      .then((r) => {
        if (!live) return;
        setMissions(r);
        if (!chose.current && start === 0 && r.length && !r.some(hasMission)) setRoute('cashless');
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [rallyId, start]);

  const steps = ROUTES[route];
  const last = at === steps.length - 1;

  useEffect(() => {
    if (!play) return;
    const id = window.setTimeout(() => { if (last) setPlay(false); else setAt((v) => v + 1); }, STEP_MS);
    return () => window.clearTimeout(id);
  }, [play, at, last, route, boothId]);

  const data = toSample(rally, missions);
  const booth = data.booths.find((x) => x.id === boothId) ?? data.booths[0];
  const step = steps[at];
  const go = (i: number) => { setPlay(false); setAt(i); };

  return (
    <>
      <div className={s.head}>
        {onBack && <Button variant="outline" onClick={onBack} className={cn(s.back, 'shrink-0')}>{t.flowBack}</Button>}
        <DialogTitle className={cn(s.title, 'pr-0 text-lg')}>{t.demoTitle}</DialogTitle>
        {!onBack && <select className={s.select} value={booth.id} aria-label={t.boothCol} onChange={(e) => setBoothId(e.target.value)}>
          {data.booths.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>}
        <div className={s.seg} role="group" aria-label={t.demoTitle}>
          {([['mission', t.byMission], ['cashless', t.byCashless]] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={route === k} className={route === k ? s.on : undefined}
              onClick={() => { chose.current = true; setRoute(k); setAt(0); }}>{label}</button>
          ))}
        </div>
        <Button variant="outline" onClick={onClose} className="shrink-0">{t.close}</Button>
      </div>
      <div className={s.body}>
        <div className={s.list}>
          {steps.map((x, i) => (
            <button key={x} type="button" className={cn(s.row, i === at && s.on)} aria-current={i === at ? 'step' : undefined} onClick={() => go(i)}>
              <Picture step={x} /><span>{stepName(t, x)}</span>
            </button>
          ))}
        </div>
        <div className={s.stage}>
          <div className={s.say} aria-live="polite">{stepSay(t, step)}</div>
          <div key={`${route}-${at}-${booth.id}`} className={cn(s.view, (step === 'qr' || step === 'staff') && s.duo)}>
            <Scene step={step} data={data} booth={booth} t={t} />
          </div>
          <div className={s.nav}>
            <Button variant="outline" onClick={() => go(at - 1)} disabled={at === 0}>{t.demoPrev}</Button>
            <Button variant="outline" onClick={() => { if (!play && last) setAt(0); setPlay(!play); }}>{play ? t.demoPause : t.demoAuto}</Button>
            <Button variant="outline" className="border-foreground bg-foreground text-background hover:bg-foreground/90 hover:text-background"
              onClick={() => go(last ? 0 : at + 1)}>{last ? t.demoAgain : t.demoNext}</Button>
          </div>
        </div>
      </div>
    </>
  );
}

export function RallyDemo({ rally, start, auto, t, onClose }: {
  rally: Rally | null; start: number | null; auto: boolean; t: Dict; onClose: () => void;
}) {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog open={start !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent aria-describedby={undefined}
        onOpenAutoFocus={() => { opener.current = document.activeElement as HTMLElement | null; }}
        onCloseAutoFocus={(e) => { e.preventDefault(); opener.current?.focus(); }}
        className="block h-[100dvh] max-w-[1060px] overflow-y-auto overflow-x-hidden border-0 p-0 sm:rounded-none md:h-auto md:max-h-[calc(100dvh-32px)] md:w-[calc(100%-48px)] md:rounded-card [@media(max-height:639px)_and_(orientation:landscape)]:!h-[100dvh] [@media(max-height:639px)_and_(orientation:landscape)]:!max-h-none [&>button]:hidden">
        {start !== null && <DemoBody rally={rally} start={start} auto={auto} t={t} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

/** 流れの帯をしまったかどうか（この端末だけで覚える） */
export function useFlowOpen(): [boolean | null, (v: boolean) => void] {
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    let closed = false;
    try { closed = window.localStorage.getItem(CLOSED_KEY) === '1'; } catch { /* 保存できないブラウザ */ }
    setOpen(!closed);
  }, []);
  const change = (v: boolean) => {
    setOpen(v);
    try { if (v) window.localStorage.removeItem(CLOSED_KEY); else window.localStorage.setItem(CLOSED_KEY, '1'); } catch { /* 保存できないブラウザ */ }
  };
  return [open, change];
}

export function FlowSteps({ t, onDemo }: { t: Dict; onDemo: (start: number) => void }) {
  return (
    <div className={s.steps}>
      {ROUTES.mission.map((x, i) => (
        <button key={x} type="button" className={s.step} onClick={() => onDemo(i)}><Picture step={x} /><span>{stepName(t, x)}</span></button>
      ))}
    </div>
  );
}

export function RallyFlow({ t, onDemo, onClose }: { t: Dict; onDemo: (start: number, auto: boolean) => void; onClose: () => void }) {
  return (
    <section className={cn(s.flow, 'rounded-card border bg-card')}>
      <div className={s.flowHead}>
        <h2 className="text-lg font-bold">{t.flowTitle}</h2>
        <div className={s.flowBtns}>
          <Button variant="outline" className="border-foreground bg-foreground text-background hover:bg-foreground/90 hover:text-background" onClick={() => onDemo(0, true)}>{t.demoOpen}</Button>
          <Button variant="outline" onClick={onClose}>{t.close}</Button>
        </div>
      </div>
      <FlowSteps t={t} onDemo={(i) => onDemo(i, false)} />
    </section>
  );
}
