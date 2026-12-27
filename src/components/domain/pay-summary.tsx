'use client';

// S262r: マシンごとの「料金・支払い」の短い表示。
// GET /devices/pay-summary（新しい読み取り専用 API）を1回だけ呼ぶ。失敗・未配備(404)なら null を返し、表示を出さない。
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { fmtUsdCents } from '@/lib/market';
import { tr } from '@/i18n/tr';

export interface PaySummary {
  device_id: string;
  price_per_draw: number | null;
  accept_mode: 'cash' | 'token' | 'none';
  qr_enabled: boolean;
  free_mode: boolean;
}

/** device_id → PaySummary。読めなかったときは null（列ごと隠す）。 */
export function usePaySummary(): Record<string, PaySummary> | null {
  const [map, setMap] = useState<Record<string, PaySummary> | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .get<{ items?: PaySummary[] } | PaySummary[]>('/devices/pay-summary')
      .then((r) => {
        if (!alive) return;
        const list = Array.isArray(r) ? r : (r?.items ?? []);
        const m: Record<string, PaySummary> = {};
        for (const x of list) m[x.device_id] = x;
        setMap(m);
      })
      .catch(() => { if (alive) setMap(null); });
    return () => { alive = false; };
  }, []);
  return map;
}

const yenText = (n: number) => tr('{0}円', n.toLocaleString('ja-JP'));

function Word({ tone, children }: { tone: 'cash' | 'qr' | 'token' | 'none' | 'warn'; children: React.ReactNode }) {
  const cls = {
    cash: 'text-[#15803D]',
    qr: 'text-[#1D4ED8]',
    token: 'text-[#7E22CE]',
    none: 'text-[#4B5563]',
    warn: 'text-[#B45309]',
  }[tone];
  return <span className={`font-bold ${cls}`}>{children}</span>;
}

/** 例：「1回 400円　QR・現金なし」「1回 100円　現金・QR」「メダル」「料金未設定」 */
export function PaySummaryText({ s, className, stacked = false, usd = false }: { s: PaySummary | undefined; className?: string; stacked?: boolean; usd?: boolean }) {
  if (!s) return <span className={`text-muted-foreground ${className ?? ''}`}>—</span>;
  const yen = (n: number) => (usd ? fmtUsdCents(n) : yenText(n));  // S409c: 米国の台はドル
  // S314: stacked=true は一覧用の2行表示（1行目=料金、2行目=支払い方法）。未指定なら従来どおり1行。
  if (stacked) {
    const price = s.price_per_draw != null
      ? <b className="text-foreground">{tr('1回 {0}', yen(s.price_per_draw))}</b>
      : <Word tone="warn">{tr('料金未設定')}</Word>;
    const ws: React.ReactNode[] = [];
    if (s.accept_mode === 'token') {
      ws.push(<Word key="t" tone="token">{tr('メダル')}</Word>);
      if (s.qr_enabled) ws.push(<Word key="q" tone="qr">QR</Word>);
    } else if (s.accept_mode === 'cash') {
      ws.push(<Word key="c" tone="cash">{tr('現金')}</Word>);
      if (s.qr_enabled) ws.push(<Word key="q" tone="qr">QR</Word>);
    } else {
      if (s.qr_enabled) ws.push(<Word key="q" tone="qr">QR</Word>);
      ws.push(<Word key="n" tone="none">{tr('現金なし')}</Word>);
    }
    const methods = <span>{ws.map((w, i) => <span key={i}>{i > 0 && '・'}{w}</span>)}</span>;
    // メダルのみ(QRなし)は料金を使わないので1行
    if (s.accept_mode === 'token' && !s.qr_enabled) {
      return <span className={`block whitespace-nowrap ${className ?? ''}`}>{methods}</span>;
    }
    return (
      <span className={`flex flex-col gap-0.5 whitespace-nowrap ${className ?? ''}`}>
        <span>{price}</span>
        {methods}
      </span>
    );
  }
  if (s.accept_mode === 'token') {
    return (
      <span className={`whitespace-nowrap ${className ?? ''}`}>
        <Word tone="token">{tr('メダル')}</Word>
        {s.qr_enabled && (
          <>
            ・<Word tone="qr">QR</Word>{' '}
            {s.price_per_draw != null ? <b className="text-foreground">{yen(s.price_per_draw)}</b> : <Word tone="warn">{tr('料金未設定')}</Word>}
          </>
        )}
      </span>
    );
  }
  const words: React.ReactNode[] = [];
  if (s.accept_mode === 'cash') {
    words.push(<Word key="c" tone="cash">{tr('現金')}</Word>);
    if (s.qr_enabled) words.push(<Word key="q" tone="qr">QR</Word>);
  } else {
    if (s.qr_enabled) words.push(<Word key="q" tone="qr">QR</Word>);
    words.push(<Word key="n" tone="none">{tr('現金なし')}</Word>);
  }
  return (
    <span className={`whitespace-nowrap ${className ?? ''}`}>
      {s.price_per_draw != null ? (
        <b className="text-foreground">{tr('1回 {0}', yen(s.price_per_draw))}</b>
      ) : (
        <Word tone="warn">{tr('料金未設定')}</Word>
      )}
      <span className="ml-2">
        {words.map((w, i) => (
          <span key={i}>{i > 0 && '・'}{w}</span>
        ))}
      </span>
    </span>
  );
}

/** マシンの一覧用。1行目に料金、2行目に受け付けている払い方 */
export function PayLines({ s, usd = false, inline = false }: { s: PaySummary | undefined; usd?: boolean; inline?: boolean }) {
  if (!s) return <span className="text-muted-foreground">—</span>;
  const ways = [
    s.accept_mode === 'cash' && tr('現金'),
    s.accept_mode === 'token' && tr('メダル'),
    s.qr_enabled && 'QR',
  ].filter(Boolean).join('・') || tr('受け付けなし');
  // メダルだけの台は料金を使わない
  const medalOnly = s.accept_mode === 'token' && !s.qr_enabled;
  const price = s.price_per_draw == null
    ? <b className="text-warn">{tr('料金未設定')}</b>
    : <b>{usd ? fmtUsdCents(s.price_per_draw) : `¥${s.price_per_draw.toLocaleString('ja-JP')}`}</b>;
  if (medalOnly) return <b>{tr('メダル')}</b>;
  return (
    <span className={inline ? 'inline-flex flex-wrap items-baseline gap-x-2' : 'flex flex-col'}>
      <span className="text-sm leading-snug">{price}</span>
      <span className="text-xs text-muted-foreground">{ways}</span>
    </span>
  );
}
