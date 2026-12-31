import type { Draft } from './shared';

// 作りかけのラリー。ほかの画面を見てから戻っても続きから作れるように、このタブの間だけ残す
export type Saved = {
  owner: string;
  step: number;
  customerId: string;
  name: string;
  starts: string;
  ends: string;
  picked: { key: string; name: string; ids: string[] }[];
  labels: Record<string, string>;
  need: number | null;
  prize: string;
  drafts: Record<string, Draft>;
};

const KEY = 'gtcha.rally.new';

export function readDraft(owner: string): Saved | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as Saved | null;
    return v && owner && v.owner === owner && Array.isArray(v.picked) ? v : null;
  } catch {
    return null;
  }
}

export function saveDraft(v: Saved) {
  // 選んだ画像はページを離れると使えないので残さない
  const drafts = Object.fromEntries(Object.entries(v.drafts).map(([k, d]) => [k, { ...d, file: null, preview: d.image ?? '' }]));
  try { window.sessionStorage.setItem(KEY, JSON.stringify({ ...v, drafts })); } catch { /* 残せないブラウザ */ }
}

export function dropDraft() {
  try { window.sessionStorage.removeItem(KEY); } catch { /* 残せないブラウザ */ }
}
