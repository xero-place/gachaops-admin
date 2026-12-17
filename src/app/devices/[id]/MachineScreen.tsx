'use client';

// S411: マシンの画面。タブを開くと自動で撮り続け、新しい画像が届いたことを確かめてから差し替える。
//   画像はまるごと読み込んでから表示する（途中までの画像を出さない）。5分たつか、タブを離れると止める。
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { usePageT } from '@/i18n/usePageT';
import { deviceDetailDict } from '@/i18n/ns/deviceDetail';

type Latest = { url: string | null; captured_at: string | null };

const STOP_AFTER_MS = 5 * 60 * 1000;
const WAIT_STEP_MS = 500;
const WAIT_MAX_STEPS = 20;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function hms(iso: string): { h: string; m: string; s: string } {
  const p: Record<string, string> = {};
  const f = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  for (const x of f.formatToParts(new Date(iso))) p[x.type] = x.value;
  return { h: p.hour ?? '', m: p.minute ?? '', s: p.second ?? '' };
}

export function MachineScreen({ deviceId, online, active }: { deviceId: string; online: boolean; active: boolean }) {
  const tp = usePageT(deviceDetailDict);
  const [src, setSrc] = useState<string | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const gen = useRef(0);
  const shownAt = useRef<string | null>(null);
  const objUrl = useRef<string | null>(null);

  const show = async (lat: Latest): Promise<boolean> => {
    if (!lat.url || !lat.captured_at) return false;
    try {
      const res = await fetch(lat.url, { cache: 'force-cache' });
      if (!res.ok) return false;
      const u = URL.createObjectURL(await res.blob());
      const img = new window.Image();
      img.src = u;
      try {
        await img.decode();
      } catch {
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
      return false;
    }
  };

  // タブを開いたら始め、離れたら止める
  useEffect(() => {
    setRunning(active && online);
  }, [active, online]);

  useEffect(() => {
    if (!running) return;
    const my = ++gen.current;
    const alive = () => gen.current === my;
    const started = Date.now();
    (async () => {
      try {
        const lat = await api.get<Latest>(`/devices/${deviceId}/screenshot/latest`);
        if (alive() && lat.captured_at !== shownAt.current) await show(lat);
      } catch { /* 次の撮影で出す */ }
      while (alive()) {
        if (Date.now() - started > STOP_AFTER_MS) {
          setRunning(false);
          break;
        }
        const prevAt = shownAt.current;
        try {
          await api.post(`/devices/${deviceId}/screenshot`, {});
        } catch { /* 少し待って次へ */ }
        let got = false;
        for (let i = 0; i < WAIT_MAX_STEPS && alive(); i++) {
          await sleep(WAIT_STEP_MS);
          try {
            const lat = await api.get<Latest>(`/devices/${deviceId}/screenshot/latest`);
            if (lat.captured_at && lat.captured_at !== prevAt && alive()) {
              got = await show(lat);
              if (got) break;
            }
          } catch { /* 待ち続ける */ }
        }
        await sleep(got ? 800 : 2000);
      }
    })();
    return () => { gen.current++; };
  }, [running, deviceId]);

  useEffect(() => () => {
    gen.current++;
    if (objUrl.current) URL.revokeObjectURL(objUrl.current);
  }, []);

  const t = at ? hms(at) : null;
  return (
    <Card className="mb-4">
      <CardContent className="p-4">
        {src ? (
          <div className="mx-auto w-full max-w-[420px] overflow-hidden rounded-md border bg-black">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={tp.screenAlt} className="block h-auto w-full" />
          </div>
        ) : (
          <div className="py-12 text-center text-sm text-muted-foreground">{online ? tp.screenLoading : tp.screenOffline}</div>
        )}
        <div className="mx-auto mt-3 flex w-full max-w-[420px] items-center justify-between gap-2">
          <span className="text-sm tabular-nums">{t ? tp.screenAt(t.h, t.m, t.s) : ''}</span>
          <Button size="sm" variant="outline" disabled={!online} onClick={() => setRunning((r) => !r)}>
            {running ? tp.screenStop : tp.screenResume}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
