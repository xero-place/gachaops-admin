'use client';

// S411: マシンの画面。タブを開くと自動で撮り続け、新しい画像が届いたことを確かめてから差し替える。
//   画像はまるごと読み込んでから表示する（途中までの画像を出さない）。5分たつか、タブを離れると止める。
// S411b: 撮影の間を最低2.5秒あける・問い合わせは1秒ごと・ブラウザのタブが裏にある間は休む・
//   台を移ったときに前の台の画像を出さない・今日でない画像は日付も出す。
// S411c: 5分は見ている時間だけで数える・撮る前に止めたら「止めています」・断られたらすぐ止める・
//   自分で止めたあとは台がつなぎ直しても止めたまま・オフラインの台は最後の画像を出す・
//   読み込めない画像は1回であきらめる・0時を過ぎたら日付を付け直す。
//   5分は台がつなぎ直しても続けて数え、タブを開き直すか「再開」で数え直す。
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { usePageT } from '@/i18n/usePageT';
import { deviceDetailDict } from '@/i18n/ns/deviceDetail';

type Latest = { url: string | null; captured_at: string | null };
type Halt = 'user' | 'timeout' | 'denied' | null;

const STOP_AFTER_MS = 5 * 60 * 1000;
const WAIT_STEP_MS = 1000;
const WAIT_MAX_STEPS = 12;
const GAP_AFTER_SHOT_MS = 2500;
const GAP_AFTER_MISS_MS = 3000;
const DAY_MS = 24 * 60 * 60 * 1000;
const JST_MS = 9 * 60 * 60 * 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isDenied = (e: unknown) => e instanceof ApiError && (e.status === 403 || e.status === 404);

function jstParts(d: Date): Record<string, string> {
  const p: Record<string, string> = {};
  const f = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: false,
  });
  for (const x of f.formatToParts(d)) p[x.type] = x.value;
  return p;
}

export function MachineScreen({ deviceId, online, active }: { deviceId: string; online: boolean; active: boolean }) {
  const tp = usePageT(deviceDetailDict);
  const [src, setSrc] = useState<string | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [tried, setTried] = useState(false);
  const [halt, setHalt] = useState<Halt>(null);
  const [dayTick, setDayTick] = useState(0);
  const gen = useRef(0);
  const shownAt = useRef<string | null>(null);
  const badAt = useRef<string | null>(null);
  const miss = useRef<{ at: string | null; n: number }>({ at: null, n: 0 });
  const objUrl = useRef<string | null>(null);
  const held = useRef(false);
  const watched = useRef(0);
  const seenSince = useRef<number | null>(null);
  const wake = useRef<(() => void) | null>(null);

  const watchedMs = () => watched.current + (seenSince.current !== null ? Date.now() - seenSince.current : 0);
  const pauseWatch = () => {
    if (seenSince.current !== null) watched.current += Date.now() - seenSince.current;
    seenSince.current = null;
  };

  const stop = (why: Exclude<Halt, null>) => {
    held.current = true;
    setHalt(why);
    setRunning(false);
  };

  const show = async (lat: Latest, alive: () => boolean): Promise<boolean> => {
    if (!lat.url || !lat.captured_at || lat.captured_at === badAt.current) return false;
    const giveUp = () => {
      if (alive()) badAt.current = lat.captured_at;
      return false;
    };
    try {
      const res = await fetch(lat.url, { cache: 'force-cache' });
      if (!alive()) return false;
      if (!res.ok) return giveUp();
      const u = URL.createObjectURL(await res.blob());
      const img = new window.Image();
      img.src = u;
      try {
        await img.decode();
      } catch {
        URL.revokeObjectURL(u);
        return giveUp();
      }
      if (!alive()) {
        URL.revokeObjectURL(u);
        return false;
      }
      if (objUrl.current) URL.revokeObjectURL(objUrl.current);
      objUrl.current = u;
      shownAt.current = lat.captured_at;
      setSrc(u);
      setAt(lat.captured_at);
      return true;
    } catch {
      // 通信の失敗は、次の問い合わせでもう一度取りに行く。同じ画像で3回続いたらあきらめる
      if (!alive()) return false;
      miss.current = miss.current.at === lat.captured_at ? { at: lat.captured_at, n: miss.current.n + 1 } : { at: lat.captured_at, n: 1 };
      return miss.current.n >= 3 ? giveUp() : false;
    }
  };

  // タブを開いたら始め、離れたら止める。自分で止めたあとは、台がつなぎ直しても止めたまま
  useEffect(() => {
    if (!active) {
      held.current = false;
      watched.current = 0;
      seenSince.current = null;  // この後の片付けで、見ていた時間を足し戻さない
      setHalt(null);
      setRunning(false);
      return;
    }
    if (!online) {
      setRunning(false);
      return;
    }
    if (!held.current) setRunning(true);
  }, [active, online]);

  // オフラインの台を開いたときは、最後に撮れた画像だけ出す
  useEffect(() => {
    if (!active || online || shownAt.current) return;
    let dead = false;
    const alive = () => !dead;
    (async () => {
      try {
        const lat = await api.get<Latest>(`/devices/${deviceId}/screenshot/latest`);
        if (alive()) await show(lat, alive);
      } catch { /* 文字だけ出す */ }
    })();
    return () => { dead = true; };
  }, [active, online, deviceId]);

  useEffect(() => {
    if (!running) return;
    const my = ++gen.current;
    const alive = () => gen.current === my;
    seenSince.current = document.hidden ? null : Date.now();
    const onVis = () => {
      if (document.hidden) pauseWatch();
      else if (seenSince.current === null) seenSince.current = Date.now();
      wake.current?.();
    };
    document.addEventListener('visibilitychange', onVis);
    setTried(true);
    (async () => {
      try {
        const lat = await api.get<Latest>(`/devices/${deviceId}/screenshot/latest`);
        if (alive() && lat.captured_at !== shownAt.current) await show(lat, alive);
      } catch (e) {
        if (isDenied(e) && alive()) {
          stop('denied');
          return;
        }
      }
      while (alive()) {
        if (watchedMs() > STOP_AFTER_MS) {  // 5分は見ている時間だけで数える
          stop('timeout');
          break;
        }
        if (document.hidden) {
          // ブラウザのタブが裏にある間は撮らない。表に戻ったらすぐ始める
          let mine: (() => void) | null = null;
          await new Promise<void>((r) => {
            const t = setTimeout(r, 1000);
            mine = () => { clearTimeout(t); r(); };
            wake.current = mine;
          });
          if (wake.current === mine) wake.current = null;
          continue;
        }
        const prevAt = shownAt.current;
        try {
          await api.post(`/devices/${deviceId}/screenshot`, {});
        } catch (e) {
          if (isDenied(e)) {
            if (alive()) stop('denied');
            break;
          }
        }
        let got = false;
        for (let i = 0; i < WAIT_MAX_STEPS && alive(); i++) {
          await sleep(WAIT_STEP_MS);
          if (!alive()) break;
          try {
            const lat = await api.get<Latest>(`/devices/${deviceId}/screenshot/latest`);
            if (lat.captured_at && lat.captured_at !== prevAt && lat.captured_at !== badAt.current && alive()) {
              got = await show(lat, alive);
              if (got || lat.captured_at === badAt.current) break;
            }
          } catch (e) {
            if (isDenied(e)) {
              if (alive()) stop('denied');
              return;
            }
          }
        }
        await sleep(got ? GAP_AFTER_SHOT_MS : GAP_AFTER_MISS_MS);
      }
    })();
    return () => {
      gen.current++;
      document.removeEventListener('visibilitychange', onVis);
      wake.current?.();
      pauseWatch();
    };
  }, [running, deviceId]);

  useEffect(() => () => {
    gen.current++;
    if (objUrl.current) URL.revokeObjectURL(objUrl.current);
  }, []);

  // 0時を過ぎたら描き直して、前の日の画像に日付を付ける
  useEffect(() => {
    if (!at) return;
    const now = Date.now();
    const next = Math.floor((now + JST_MS) / DAY_MS + 1) * DAY_MS - JST_MS;
    const t = setTimeout(() => setDayTick((n) => n + 1), next - now + 1000);
    return () => clearTimeout(t);
  }, [at, dayTick]);

  const toggle = () => {
    if (running) {
      stop('user');
      return;
    }
    held.current = false;
    badAt.current = null;
    watched.current = 0;
    setHalt(null);
    setRunning(true);
  };

  let stamp = '';
  if (at) {
    const p = jstParts(new Date(at));
    const today = jstParts(new Date());
    const sameDay = p.year === today.year && p.month === today.month && p.day === today.day;
    const h = String(Number(p.hour) % 24);
    const m = String(Number(p.minute));
    const s = String(Number(p.second));
    stamp = sameDay ? tp.screenAt(h, m, s) : tp.screenAtDate(p.year, p.month, p.day, h, m, s);
  }
  const empty = !online ? tp.screenOffline
    : (running || !tried) ? tp.screenLoading
    : halt === 'user' ? tp.screenStopped
    : tp.screenNone;
  return (
    <Card className="mb-4">
      <CardContent className="p-4">
        {src ? (
          <div className="mx-auto w-full max-w-[420px] overflow-hidden rounded-md border bg-black">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={tp.screenAlt} className="block h-auto w-full" />
          </div>
        ) : (
          <div className="py-12 text-center text-sm text-muted-foreground">{empty}</div>
        )}
        <div className="mx-auto mt-3 flex w-full max-w-[420px] items-center justify-between gap-2">
          <span className="text-sm tabular-nums">
            {stamp}
            {src && !online ? <span className="ml-2 inline-block whitespace-nowrap text-muted-foreground">{tp.screenOfflineShort}</span> : null}
          </span>
          <Button size="sm" variant="outline" disabled={!online} onClick={toggle}>
            {running ? tp.screenStop : tp.screenResume}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
