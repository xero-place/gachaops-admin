'use client';

// スマホだけに出す、画面の下のメニュー。
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useCurrentUser } from '@/lib/use-current-user';
import { useLocale } from '@/store/useLocale';
import { useMobileMenu } from '@/store/useMobileMenu';
import { SHELL_NAV_EN, activeHref, navFor } from '@/components/layout/nav-config';
import { MenuIcon, NAV_ICONS } from '@/components/layout/nav-icons';

const TABS = ['/', '/devices', '/device-groups', '/sales-events'];

export function BottomBar() {
  const pathname = usePathname();
  const { ready, isStaff, user } = useCurrentUser();
  const locale = useLocale((s) => s.locale);
  const menuOpen = useMobileMenu((s) => s.open);
  const setMenuOpen = useMobileMenu((s) => s.setOpen);
  const tr = (ja: string) => (locale === 'en' ? (SHELL_NAV_EN[ja] ?? ja) : ja);

  const nav = navFor(isStaff, user?.customer_id);
  const current = activeHref(nav, pathname);
  const items = TABS.flatMap((href) => nav.main.filter((i) => i.href === href));
  const look = (on: boolean) =>
    cn(
      'flex h-[60px] w-full flex-col items-center justify-center gap-1 text-[11px] leading-none',
      on ? 'font-bold text-primary' : 'text-muted-foreground',
    );

  return (
    <nav
      aria-label={tr('メニュー')}
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-card pb-[env(safe-area-inset-bottom)] sm:hidden print:hidden"
    >
      {ready && (
        <ul className="grid grid-cols-5">
          {items.map((it) => {
            const Icon = NAV_ICONS[it.href];
            const on = it.href === current;
            return (
              <li key={it.href}>
                <Link href={it.href} aria-current={on ? 'page' : undefined} className={look(on)}>
                  <Icon className="h-[22px] w-[22px]" aria-hidden="true" />
                  {tr(it.label)}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
              className={look(!!current && !TABS.includes(current))}
            >
              <MenuIcon className="h-[22px] w-[22px]" aria-hidden="true" />
              {tr('メニュー')}
            </button>
          </li>
        </ul>
      )}
    </nav>
  );
}
