// S408: 売上のお振込先（顧客の設定・運営の一覧で使う）
import { api, ApiError } from '@/lib/api';

export type PayoutAccount = {
  id: string;
  status: 'active' | 'pending' | 'replaced' | 'rejected' | 'superseded';
  bank_code: string;
  bank_name: string;
  branch_code: string;
  branch_name: string;
  account_type: 'ordinary' | 'checking';
  last3: string;
  holder_kana: string;
  source: 'customer' | 'operator';
  name_checked: boolean;
  created_at: string;
  created_by_name?: string | null;
  decided_at?: string | null;
  decided_by_name?: string | null;
  confirm_method?: string | null;
};

export type PayoutState = {
  customer_id: string;
  eligible: boolean;
  can_edit: boolean;
  answer: 'shared' | 'entered' | null;
  answered_at: string | null;
  active: PayoutAccount | null;
  pending: PayoutAccount | null;
  rejected: PayoutAccount | null;
  needs_answer: boolean;
};

export type PayoutListItem = {
  customer_id: string;
  customer_name: string;
  state: 'pending' | 'rejected' | 'shared' | 'none' | 'active';
  qr_devices: number;
  answer: 'shared' | 'entered' | null;
  answered_at: string | null;
  answered_by_name: string | null;
  active: PayoutAccount | null;
  pending: PayoutAccount | null;
  rejected: PayoutAccount | null;
};

export type PayoutInput = {
  bank_code: string;
  bank_name: string;
  branch_code: string;
  branch_name: string;
  account_type: 'ordinary' | 'checking';
  account_number: string;
  holder_kana: string;
};

export type ConfirmMethod = 'phone' | 'in_person' | 'document' | 'other';

const q = (cid?: string) => (cid ? `?customer_id=${encodeURIComponent(cid)}` : '');

export const payoutApi = {
  get: (cid?: string) => api.get<PayoutState>(`/payout-account${q(cid)}`),
  shared: (cid?: string) => api.post<PayoutState>('/payout-account/shared', { customer_id: cid ?? null }),
  save: (body: PayoutInput, cid?: string) => api.post<PayoutState>('/payout-account', { ...body, customer_id: cid ?? null }),
  confirm: (id: string, method: ConfirmMethod, note: string) =>
    api.post<PayoutState>(`/payout-account/${encodeURIComponent(id)}/confirm`, { method, note }),
  reject: (id: string) => api.post<PayoutState>(`/payout-account/${encodeURIComponent(id)}/reject`),
  reveal: (id: string) => api.post<{ account_number: string }>(`/payout-account/${encodeURIComponent(id)}/reveal`),
  list: () => api.get<PayoutListItem[]>('/payout-accounts'),
};

// 入力欄ごとのエラー（サーバーの errors[].field に合わせる）
export function fieldErrors(e: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (e instanceof ApiError) for (const x of e.problem.errors ?? []) if (x.field) out[x.field] = x.message;
  return out;
}

export function errorText(e: unknown, fallback: string): string {
  if (e instanceof ApiError) return e.problem.detail || fallback;
  return fallback;
}

// 日付は日本時間で「2026年12月14日」（英語の画面では 2026/12/14）
const jpDay = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'long', day: 'numeric' });
const enDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' });
export function dayLabel(s: string | null | undefined, ja: boolean): string {
  if (!s) return '—';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '—';
  return ja ? jpDay.format(d) : enDay.format(d).replace(/-/g, '/');
}

export const typeLabel =(t: string, ja: boolean) =>
  t === 'checking' ? (ja ? '当座' : 'Checking') : ja ? '普通' : 'Ordinary';

export function accountLine(a: PayoutAccount, ja: boolean): string {
  return `${a.bank_name}（${a.bank_code}） ${a.branch_name}（${a.branch_code}） ${typeLabel(a.account_type, ja)} ＊＊＊＊${a.last3}`;
}

// ─── 金融機関・支店の候補（public/zengin。zengin-code 2026-12-07 版）───
export type ZenginEntry = { c: string; n: string; k: string; h: string };

let banksCache: Promise<ZenginEntry[]> | null = null;
const branchCache = new Map<string, Promise<ZenginEntry[]>>();

export function loadBanks(): Promise<ZenginEntry[]> {
  if (!banksCache) {
    banksCache = fetch('/zengin/banks.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
  }
  return banksCache;
}

export function loadBranches(bankCode: string): Promise<ZenginEntry[]> {
  if (!/^\d{4}$/.test(bankCode)) return Promise.resolve([]);
  let p = branchCache.get(bankCode);
  if (!p) {
    p = fetch(`/zengin/b/${bankCode}.json`).then((r) => (r.ok ? r.json() : [])).catch(() => []);
    branchCache.set(bankCode, p);
  }
  return p;
}

// カタカナ → ひらがな（候補の検索用）
const toHira = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

export function searchEntries(list: ZenginEntry[], query: string, limit = 8): ZenginEntry[] {
  // 「〇〇銀行」「〇〇信用金庫」のように打っても見つかるよう、種類の言葉は外して探す
  const s = query.normalize('NFKC').trim().replace(/(銀行|信用金庫|信金|信用組合|信組|労働金庫|農業協同組合|農協|支店|営業部|出張所)$/, '');
  if (!s) return [];
  if (/^\d+$/.test(s)) return list.filter((x) => x.c.startsWith(s)).slice(0, limit);
  const h = toHira(s);
  const starts: ZenginEntry[] = [];
  const contains: ZenginEntry[] = [];
  for (const x of list) {
    if (x.n.startsWith(s) || x.h.startsWith(h)) starts.push(x);
    else if (x.n.includes(s) || x.h.includes(h)) contains.push(x);
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains].slice(0, limit);
}
