import { api, ApiError, tokenStore } from '@/lib/api';

// その台から最後に届いた画面の、小さい画像。マシンのページを開いた時に先に読んでおき、見本ではすぐに出す。
type Shot = { url: string; img: HTMLImageElement };
const SMALL_WAIT_MS = 6 * 1000;
const kept = new Map<string, Shot>();
const turn = new Map<string, number>();

const keyOf = (deviceId: string) => `${tokenStore.getUser()?.id ?? ''}:${deviceId}`;

/** 前に読んだもの。新しいものを確かめる間はこれを出しておく。 */
export const keptShot = (deviceId: string): string | null => kept.get(keyOf(deviceId))?.url ?? null;

const load = (url: string, waitMs?: number) => new Promise<Shot | null>((done) => {
  const img = new window.Image();
  img.onload = () => done({ url, img });
  img.onerror = () => done(null);
  if (waitMs) setTimeout(() => done(null), waitMs);
  img.src = url;
});

/** いちばん新しい画像を、読み終えてから返す。小さい画像が読めなければ元の画像。 */
export async function latestShot(deviceId: string): Promise<string | null> {
  const key = keyOf(deviceId);
  const n = (turn.get(key) ?? 0) + 1;
  turn.set(key, n);
  try {
    const r = await api.get<{ url: string | null; small_url?: string | null }>(`/devices/${deviceId}/screenshot/latest?small=1`);
    const had = kept.get(key);
    if (had && had.url === r.small_url) return had.url;
    const shot = (r.small_url && await load(r.small_url, SMALL_WAIT_MS)) || (r.url && await load(r.url)) || null;
    // あとから聞いた方が先に終わっていたら、古い方では上書きしない
    if (turn.get(key) === n) {
      if (shot) kept.set(key, shot);
      else kept.delete(key);
    }
  } catch (e) {
    if (e instanceof ApiError && (e.status === 403 || e.status === 404)) kept.delete(key);
  }
  return kept.get(key)?.url ?? null;
}
