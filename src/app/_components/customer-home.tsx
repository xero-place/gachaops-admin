'use client';

// S262: 顧客のホーム。「はじめての方へ」3ステップ＋「やりたいこと」＋マシンの様子。
// 各カードは、その作業ができる既存の画面へつなぐ。
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { ActionCard, ICONS, Panel, StatTile } from './home-parts';
import { ManualButton } from '@/components/domain/manual-button';
import { useCurrentUser } from '@/lib/use-current-user';
import { fmtUsdCents, useUsCustomers } from '@/lib/market';
import { usePageT } from '@/i18n/usePageT';
import { customerHomeDict } from '@/i18n/ns/customerHome';

interface Overview {
  device_total?: number;
  device_online?: number;
  device_offline?: number;
  revenue_today_yen?: number;
  qr_revenue_today_usd_minor?: number;  // S409d
}

const FIRST_STEPS = [
  { href: '/programs', key: 'step1' },
  { href: '/devices', key: 'step2' },
  { href: '/choose-machine?tab=settings', key: 'step3' },
] as const;

export function CustomerHome() {
  const t = usePageT(customerHomeDict);
  const [ov, setOv] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  // ★S273: メンバーを追加できるのは顧客の管理者だけ（設定画面の「メンバー」と同じ条件）
  const { ready, isCustomerAdmin, role } = useCurrentUser();
  // S418b: 演出を変えられるのは担当者以上（見るだけの人には出さない）
  const canEffect = role === 'lv2_admin' || role === 'lv3_operator';

  useEffect(() => {
    let alive = true;
    api
      .get<Overview>('/dashboard/overview')
      .then((r) => { if (alive) setOv(r); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, []);

  const online = typeof ov?.device_online === 'number' ? ov.device_online : null;
  const offline =
    typeof ov?.device_offline === 'number'
      ? ov.device_offline
      : typeof ov?.device_total === 'number' && online !== null
        ? Math.max(0, ov.device_total - online)
        : null;
  const revenue = typeof ov?.revenue_today_yen === 'number' ? ov.revenue_today_yen.toLocaleString('ja-JP') : null;
  // S409d: 米国の顧客は今日の売上をドルで
  const usc = useUsCustomers();
  const usCustomer = usc.ready && !usc.failed && usc.ids.size > 0;

  return (
    <div className="flex w-full max-w-[1200px] flex-col gap-7">
      <section className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <h2 className="text-[22px] font-bold leading-snug sm:text-[26px]">{t.welcome}</h2>
          <p className="text-[15px] text-muted-foreground">{t.welcomeSub}</p>
        </div>
        <ManualButton />
      </section>

      <section aria-label={t.firstAria} className="flex flex-col gap-4 rounded-card border bg-card p-[22px]">
        <h2 className="text-[17px] font-bold">{t.firstTitle}</h2>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-3">
          {FIRST_STEPS.map((s, i) => (
            <Link
              key={s.key}
              href={s.href}
              className="flex min-h-[44px] items-center gap-3 rounded-[10px] bg-secondary p-4 text-foreground transition-colors hover:bg-accent"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-foreground font-bold text-background">
                {i + 1}
              </span>
              <span className="text-[15px] font-bold">{t[s.key]}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* S422: だれがログインしているかを読み終えてから出す（途中でカードが割り込まないように） */}
      {ready && (
      <section aria-label={t.actionsAria} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-4">
        <ActionCard href="/play" icon={ICONS.play} title={t.aPlayT} desc={t.aPlayD} />
        <ActionCard href="/programs" icon={ICONS.upload} title={t.aUploadT} desc={t.aUploadD} />
        <ActionCard href="/plan-schedules" icon={ICONS.calendar} title={t.aCalT} desc={t.aCalD} />
        <ActionCard href="/choose-machine?tab=settings" icon={ICONS.tag} title={t.aPriceT} desc={t.aPriceD} />
        {canEffect && (
          <ActionCard href="/device-groups" icon={ICONS.film} title={t.aEffectT} desc={t.aEffectD} />
        )}
        <ActionCard href="/sales-events" icon={ICONS.chart} title={t.aSalesT} desc={t.aSalesD} />
        <ActionCard href="/choose-machine?tab=stock" icon={ICONS.refill} title={t.aRefillT} desc={t.aRefillD} />
        <ActionCard href="/devices" icon={ICONS.clock} title={t.aHoursT} desc={t.aHoursD} />
        {isCustomerAdmin && (
          <ActionCard href="/settings?add=member#members" icon={ICONS.addUser} title={t.aMemberT} desc={t.aMemberD} />
        )}
      </section>
      )}

      {/* S422: カードと一緒に出す（下の段だけ先に出てずれないように） */}
      {ready && !failed && (
        <Panel title={t.machines}>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,200px),1fr))] gap-3">
            <StatTile label={t.online} value={online} unit={t.unitMachine} href="/devices" />
            <StatTile label={t.offline} value={offline} unit={t.unitMachine} href="/devices" />
            {usCustomer
              ? <StatTile label={t.salesToday} value={ov ? fmtUsdCents(ov.qr_revenue_today_usd_minor ?? 0) : null} unit="" href="/sales-events" />
              : <StatTile label={t.salesToday} value={revenue !== null && t.yenBefore ? `¥${revenue}` : revenue} unit={t.unitYen} href="/sales-events" />}
          </div>
        </Panel>
      )}
    </div>
  );
}
