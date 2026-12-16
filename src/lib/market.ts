'use client';

// S409c: 顧客の国と通貨。米国の顧客の台は料金をドル（中身はセント）で出す。
//   運営は全部の顧客の設定（/customer-markets）を、顧客（代理操作を含む）は自分の分（/customer-markets/me）を読む。
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { tokenStore } from '@/lib/token-store';

export type MyMarket = { customer_id: string; region: 'jp' | 'us'; currency: 'jpy' | 'usd' };

let cache: { uid: string; p: Promise<MyMarket | null> } | null = null;

export function fetchMyMarket(): Promise<MyMarket | null> {
  const uid = tokenStore.getUser()?.id ?? '';
  if (!uid) return Promise.resolve(null);
  if (cache && cache.uid === uid) return cache.p;
  const p = api.get<MyMarket>('/customer-markets/me').catch(() => null);
  cache = { uid, p };
  return p;
}

/** 米国の顧客の ID。読めなかったときは空（＝今までどおり円で出す）。 */
export function useUsCustomerIds(): Set<string> {
  const [ids, setIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    let alive = true;
    if (tokenStore.getUser()?.role === 'lv1_super') {
      api.get<{ customer_id: string; region: string }[]>('/customer-markets')
        .then((r) => { if (alive) setIds(new Set(r.filter((x) => x.region === 'us').map((x) => x.customer_id))); })
        .catch(() => {});
    } else {
      fetchMyMarket().then((m) => { if (alive && m && m.region === 'us') setIds(new Set([m.customer_id])); });
    }
    return () => { alive = false; };
  }, []);
  return ids;
}

/** セント → $1,234.50 */
export function fmtUsdCents(cents: number): string {
  return '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** 画面に入れたドル（"1" "1.5" "1.50"）→ セントの文字列。形が違えば ''。 */
export function usdInputToCents(v: string): string {
  const s = v.normalize('NFKC').trim().replace(/^\$/, '');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return '';
  return String(Math.round(parseFloat(s) * 100));
}

/** セントの文字列 → 入力欄に出すドル（"1.00"）。 */
export function centsToUsdInput(c: string | number | null | undefined): string {
  const n = typeof c === 'number' ? c : parseInt(String(c ?? ''), 10);
  return Number.isFinite(n) ? (n / 100).toFixed(2) : '';
}
