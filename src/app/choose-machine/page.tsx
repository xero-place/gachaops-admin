'use client';

// S262: ホームの「1回の価格を変える」「カプセルを補充した」から来たときに、どのマシンかを選ぶ画面。
// 選ぶと、そのマシンの詳細画面の該当タブ（価格 / 在庫）が開く。マシンが1台だけなら自動で移る。
// S422: グループの画面（グループが無いとき）の「マシンごとに演出を変える」からも来る（演出タブ）。
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { AppShell } from '@/components/layout/app-shell';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { tr } from '@/i18n/tr';
import { useLocale } from '@/store/useLocale';

interface MachineRow {
  id: string;
  name: string;
  store_name?: string | null;
  serial?: string | null;
}

const PURPOSE: Record<string, { title: string; lead: string }> = {
  settings: { get title() { return tr('1回の価格を変える'); }, get lead() { return tr('価格を変えるマシンを選んでください。'); } },
  stock: { get title() { return tr('カプセルを補充した'); }, get lead() { return tr('補充したマシンを選んでください。'); } },
  effects: { get title() { return tr('演出を変える'); }, get lead() { return tr('演出を変えるマシンを選んでください。'); } },
};

export default function ChooseMachinePage() {
  useLocale((s) => s.locale);
  const router = useRouter();
  const [tab, setTab] = useState<'settings' | 'stock' | 'effects'>('settings');
  const [rows, setRows] = useState<MachineRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('tab');
    const t = q === 'stock' ? 'stock' : q === 'effects' ? 'effects' : 'settings';
    setTab(t);
    let alive = true;
    api
      .get<{ items?: MachineRow[] } | MachineRow[]>('/devices?limit=200')
      .then((r) => {
        if (!alive) return;
        const list = Array.isArray(r) ? r : (r.items ?? []);
        if (list.length === 1) {
          router.replace(`/devices/${encodeURIComponent(list[0].id)}?tab=${t}`);
          return;
        }
        setRows(list);
      })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [router]);

  const p = PURPOSE[tab];

  return (
    <AppShell title={p.title} back={{ href: '/', label: tr('ホームに戻る') }}>
      <div className="flex w-full max-w-[760px] flex-col gap-5">
        <p className="text-[15px] text-muted-foreground">{p.lead}</p>
        {failed ? (
          <div className="flex flex-col items-start gap-3 rounded-card border bg-card p-5 text-sm">
            {tr('マシンの一覧を読み込めませんでした。')}
            <Button asChild variant="outline">
              <Link href="/devices">{tr('マシンの一覧を開く')}</Link>
            </Button>
          </div>
        ) : rows === null ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {tr('読み込んでいます…')}
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-card border bg-card p-5 text-sm text-foreground/80">
            {tr('まだマシンがありません。マシンが届いたら、ここから設定できます。')}
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {rows.map((m) => (
              <li key={m.id}>
                <Link
                  href={`/devices/${encodeURIComponent(m.id)}?tab=${tab}`}
                  className="flex min-h-[60px] items-center justify-between gap-3 rounded-[12px] border bg-card px-5 py-3.5 transition-colors hover:bg-accent"
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-base font-bold">{m.name}</span>
                    {(m.store_name || m.serial) && (
                      <span className="text-[13px] text-muted-foreground">
                        {[m.store_name, m.serial ? tr('番号 {0}', m.serial) : null].filter(Boolean).join('・')}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-sm font-bold">{tr('選ぶ →')}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
