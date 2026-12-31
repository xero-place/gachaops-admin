import { ApiError } from '@/lib/api';
import type { ralliesDict } from '@/i18n/ns/rallies';
import { tr } from '@/i18n/tr';

export type RallyState = 'before' | 'running' | 'ended' | 'stopped';

export type Machine = { device_id: string; name: string };

// 1 つのブース。何台かまとめたときは machines に全部の台が入る（device_id は代表の台）
export type RallyDevice = { device_id: string; label: string; name: string; machines?: Machine[] };

export type Rally = {
  id: string;
  customer_id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  need: number | null;
  prize: string | null;
  stopped: boolean;
  state: RallyState;
  devices: RallyDevice[];
  players: number;
  completed: number;
  redeemed: number;
  book_url: string;
  desk_url?: string;  // 受付用のリンク。見るだけの人には来ない
};

export type Sheets = { book: string; desk: string; machines: { label: string; name: string; qr: string }[] };

export type Redeemed = { code: string; redeemed_at: string };

export type RallyResults = {
  id: string;
  players: number;
  completed: number;
  redeemed: number;
  devices: { device_id: string; label: string; stamps: number }[];
};

export type Mission = {
  device_id: string;
  label: string;
  title: string | null;
  note: string | null;
  button_label: string | null;
  button_url: string | null;
  stamp_image_url: string | null;
  stamp_url: string;
  limit_kind: 'none' | 'total' | 'daily';
  limit_n: number | null;
  today: number;
  total: number;
  turned?: number;  // 今日この場所で回った数（支払いも現金も入れる）
  left: number | null;
  booth_url: string;
  booth_qr_url: string;
  staff_url: string;
  machines?: { device_id: string; name: string; url: string; qr_url: string }[];
};

// 画面で決めている途中のミッション。画像はラリーができてから送るので、それまで file に持つ
export type Draft = {
  on: boolean;
  title: string;
  note: string;
  button: string;
  url: string;
  kind: Mission['limit_kind'];
  limit: string;
  image: string | null;
  file: File | null;
  preview: string;
};

export const EMPTY: Draft = { on: false, title: '', note: '', button: '', url: '', kind: 'none', limit: '', image: null, file: null, preview: '' };

export function draftOf(m: Mission): Draft {
  return {
    on: !!(m.title || m.note || m.button_label || m.button_url || m.limit_kind !== 'none'),
    title: m.title ?? '', note: m.note ?? '', button: m.button_label ?? '', url: m.button_url ?? '',
    kind: m.limit_kind, limit: m.limit_n ? String(m.limit_n) : '',
    image: m.stamp_image_url, file: null, preview: m.stamp_image_url ?? '',
  };
}

// サーバーに送る形。「つけない」のときは文章と回数を空にする（スタンプの絵は残す）
export function missionBody(d: Draft) {
  return {
    title: (d.on && d.title.trim()) || null,
    note: (d.on && d.note.trim()) || null,
    button_label: (d.on && d.button.trim()) || null,
    button_url: (d.on && d.url.trim()) || null,
    stamp_image_url: d.image,
    limit_kind: d.on ? d.kind : ('none' as const),
    limit_n: d.on && d.kind !== 'none' ? Number(d.limit) : null,
  };
}

// ミッションで回せる場所か（貼る QR とスタッフ用のリンクが要るか）
export const hasMission = (m: Mission) => !!(m.title || m.button_url || m.limit_kind !== 'none');

// いま入っている台の形のまま送る。was は元の代表の台（台を替えてもスタンプを引き継ぐ）
export function devicesBody(r: Rally, swap?: { from: string; to: string }) {
  return r.devices.map((d) => {
    // ほかの場所から移す台は、元の場所から外す
    const ids = (d.machines?.length ? d.machines.map((x) => x.device_id) : [d.device_id])
      .filter((x) => !swap || x !== swap.to).map((x) => (swap && x === swap.from ? swap.to : x));
    // 名前を付けず番号のまま出している場所は、替えた台の番号にする
    const label = swap && ids.length === 1 && ids[0] === swap.to && d.label === head(d.name, MAX_LABEL) ? null : d.label;
    return { device_id: ids[0], label, more: ids.slice(1), was: d.device_id };
  });
}

// 2027-01-15T07:42:00Z → 2027年1月15日 16:42
export function jpTime(s: string, en = false): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(s)).map((x) => [x.type, x.value]));
  return `${jpDate(`${p.year}-${p.month}-${p.day}`, en)} ${p.hour}:${p.minute}`;
}

export type Candidate = {
  device_id: string;
  name: string;
  customer_id: string;
  busy: { rally_id: string; name: string; starts_on: string; ends_on: string }[];
};

export type Group = { id: string; name: string; customer_id: string; members?: { device_id: string }[] };

export type Dict = (typeof ralliesDict)['ja'] | (typeof ralliesDict)['en'];

export const MAX_NAME = 40;
export const MAX_PRIZE = 40;
export const MAX_LABEL = 12;
export const MAX_DEVICES = 30;
export const MAX_MACHINES = 120;
export const MAX_DAYS = 366;

// サーバーと同じく、絵文字なども 1 文字と数える
export const chars = (v: string) => Array.from(v).length;
export const head = (v: string, n: number) => Array.from(v).slice(0, n).join('');

export const num = (v: number) => v.toLocaleString('ja-JP');

// 2027-01-10 → 2027年1月10日
export function jpDate(s: string, en = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return s;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (en) {
    return new Date(Date.UTC(y, mo - 1, d)).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
  }
  return tr('{0}年{1}月{2}日', y, mo, d);
}

export function todayJst(): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return p.slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

export function subline(r: Rally, t: Dict, en: boolean): string {
  if (r.state === 'stopped') return t.stopped;
  if (r.state === 'before') return t.from(jpDate(r.starts_on, en));
  if (r.state === 'ended') return t.ended(jpDate(r.ends_on, en));
  return t.until(jpDate(r.ends_on, en));
}

const ORDER: Record<RallyState, number> = { running: 0, before: 1, ended: 2, stopped: 3 };

export function sortRallies(list: Rally[]): Rally[] {
  return list.map((r, i) => ({ r, i })).sort((a, b) => ORDER[a.r.state] - ORDER[b.r.state] || a.i - b.i).map((x) => x.r);
}

// サーバーのまちがいの文（英語）を、画面の言葉にする
export function errText(e: unknown, t: Dict, fallback: string): string {
  if (!(e instanceof ApiError)) return fallback;
  if (e.status === 401 || e.status === 403) {
    const d = (e.problem?.detail || '').toLowerCase();
    return d.includes('cannot use stamp rallies') ? t.errExcluded : t.errPermission;
  }
  const raw = e.problem?.detail || '';
  const d = raw.toLowerCase();
  if (d.includes('already in another rally')) {
    const who = raw.split(':').slice(1).join(':').trim();
    return t.errBusy(who);
  }
  if (d.includes('name must be')) return t.errNameLong;
  if (d.includes('prize is at most')) return t.errPrizeLong;
  if (d.includes('ends_on must not be before')) return t.errOrder;
  if (d.includes('machines in total')) return t.errMaxAll;
  if (d.includes('days')) return t.errDays;
  if (d.includes('at least 1 machine')) return t.errNone;
  if (d.includes('need must be')) return t.errNeed;
  if (d.includes('label is at most')) return t.errLabel;
  if (d.includes('same customer')) return t.errSameCustomer;
  if (d.includes('machine not found') || d.includes('not in this rally')) return t.errNotFound;
  if (d.includes('changed by someone else')) return t.errChanged;
  if (d.includes('stopped rally') || d.includes('rally is stopped')) return t.errStopped;
  if (d.includes('code not found')) return t.errCode;
  if (d.includes('button_url')) return t.errLink;
  if (d.includes('limit_n')) return t.errLimit;
  if (d.includes('png or jpeg')) return t.errImageKind;
  if (d.includes('2 mb') || e.status === 413) return t.errImageSize;
  if (d.includes('too long')) return t.errTextLong;
  if (e.status === 422 && Array.isArray(e.problem?.errors) && e.problem.errors.some((x) => x.field?.includes('devices'))) return t.errMax;
  return fallback;
}
