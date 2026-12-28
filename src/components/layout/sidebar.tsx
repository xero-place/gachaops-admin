'use client';

// S262: 黒いサイドバー（#111111）。メニューはロール別（nav-config.ts）。
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLocale } from '@/store/useLocale';
import { EXTERNAL, MANUAL_URL } from '@/lib/manual-links';
import { ManualIcon, MoreIcon, NAV_ICONS } from '@/components/layout/nav-icons';
import { useCurrentUser } from '@/lib/use-current-user';
import { useRallyAccess } from '@/lib/use-rally-access';
import { useRallyIntro } from '@/store/useRallyIntro';
import {
  SHELL_NAV_EN,
  activeHref,
  navFor,
  type ShellNavItem,
} from '@/components/layout/nav-config';
import { tr as text } from '@/i18n/tr';

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { ready, isStaff, user } = useCurrentUser();
  const locale = useLocale((s) => s.locale);
  const tr = (ja: string) => (locale === 'en' ? (SHELL_NAV_EN[ja] ?? text(ja)) : ja);
  const nav = navFor(isStaff, user?.customer_id);
  const current = activeHref(nav, pathname);
  const rallyAccess = useRallyAccess();
  const openRallyIntro = useRallyIntro((s) => s.setOpen);
  const moreActive = !!current && nav.more.some((i) => i.href === current);
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => {
    if (moreActive) setMoreOpen(true);
  }, [moreActive]);

  const item = (it: ShellNavItem, small = false) => {
    const active = it.href === current;
    const look = cn(
      'flex items-center gap-3 rounded-lg px-3 transition-colors',
      small ? 'min-h-[44px] pl-[42px] text-[13px] lg:min-h-[32px]' : 'min-h-[44px] text-sm lg:min-h-[36px]',
      active
        ? 'bg-[#2A2A2A] font-semibold text-white'
        : 'text-[#D1D5DB] hover:bg-[#1C1C1C] hover:text-white',
    );
    const Icon = NAV_ICONS[it.href];
    const inner = (
      <>
        {Icon && !small && <Icon className={cn('h-[18px] w-[18px] shrink-0', !active && 'opacity-75')} aria-hidden="true" />}
        <span className="min-w-0">{tr(it.label)}</span>
      </>
    );
    // まだ使っていないお客様には、画面を移らずに案内を出す
    if (it.href === '/rallies' && rallyAccess === 'no') {
      return (
        <li key={it.href} className={it.gap ? 'mt-5' : undefined}>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => { onNavigate?.(); openRallyIntro(true); }}
            className={cn(look, 'w-full text-left')}
          >
            {inner}
          </button>
        </li>
      );
    }
    return (
      <li key={it.href} className={it.gap ? 'mt-5' : undefined}>
        <Link
          href={it.href}
          onClick={onNavigate}
          aria-current={active ? 'page' : undefined}
          className={look}
        >
          {inner}
        </Link>
      </li>
    );
  };

  return (
    <div className="flex flex-col">
      <div className="flex items-center px-3 pb-7 pt-1 text-white">
        {/* S262d: 正式ロゴ（白） / S262f: 「運営」はロゴの縦中央に区切り線つきで揃える */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/gtchax-logo-white.png" alt="GTCHA X" className="h-[20px] w-auto" />
        {ready && isStaff && (
          <>
            <span aria-hidden="true" className="mx-3 h-4 w-px bg-white/25" />
            <span className="text-[12px] font-medium leading-none tracking-[0.12em] text-[#9CA3AF]">{tr('運営')}</span>
          </>
        )}
      </div>
      {ready && (
        <nav aria-label={tr('メインメニュー')} className="flex flex-col">
          <ul className="flex flex-col">{nav.main.map((it) => item(it))}</ul>
          <ul className="mt-5 flex flex-col">
            {nav.bottom.map((it) => item(it))}
            <li>
              <a
                href={MANUAL_URL}
                {...EXTERNAL}
                onClick={onNavigate}
                className="flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm text-[#D1D5DB] transition-colors lg:min-h-[36px] hover:bg-[#1C1C1C] hover:text-white"
              >
                <ManualIcon className="h-[18px] w-[18px] shrink-0 opacity-75" aria-hidden="true" />
                {tr('WEBマニュアル')}
                <ExternalLink className="ml-auto h-3.5 w-3.5 opacity-50" aria-label={tr('（新しいタブで開きます）')} />
              </a>
            </li>
          </ul>
          {nav.more.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                aria-expanded={moreOpen}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-sm lg:min-h-[36px] text-[#D1D5DB] hover:bg-[#1C1C1C] hover:text-white"
              >
                <MoreIcon className="h-[18px] w-[18px] shrink-0 opacity-75" aria-hidden="true" />
                {tr('その他')}
                <ChevronDown
                  className={cn('ml-auto h-4 w-4 transition-transform', moreOpen && 'rotate-180')}
                />
              </button>
              {moreOpen && (
                <ul className="mt-1 flex flex-col">
                  {nav.more.map((it) => item(it, true))}
                </ul>
              )}
            </div>
          )}
        </nav>
      )}
    </div>
  );
}

export function Sidebar() {
  return (
    // 黒い帯はページの高さいっぱいに伸ばし、メニュー自体は画面上部に固定する
    <aside className="hidden w-[232px] shrink-0 bg-[#111111] lg:block">
      <div className="sticky top-0 h-screen overflow-y-auto px-3 py-5">
        <SidebarNav />
      </div>
    </aside>
  );
}
