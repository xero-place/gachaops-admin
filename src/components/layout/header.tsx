'use client';

// 画面の上の見出し。左にページ名（必要なら「← 戻る」リンク）、右に利用者名とメニュー。
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronDown, Languages, LogOut, Settings as SettingsIcon, UserRound } from 'lucide-react';
import { useLocale } from '@/store/useLocale';
import { AlertCenter } from '@/components/domain/alert-center';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { tokenStore, type StoredUser } from '@/lib/token-store';
import { auth } from '@/lib/api';
import { MobileNav } from '@/components/layout/mobile-nav';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { LocaleBootstrap } from '@/components/LocaleBootstrap';
import { usePageT } from '@/i18n/usePageT';
import { headerDict } from '@/i18n/ns/header';

export interface HeaderProps {
  title: string;
  /** 互換のため受け取るが、S262 では表示しない（戻り先は back で示す） */
  breadcrumb?: string[];
  back?: { href: string; label: string };
  /** 見出しの右に添える状態など */
  meta?: React.ReactNode;
  actions?: React.ReactNode;
}

export function Header({ title, back, meta, actions }: HeaderProps) {
  const router = useRouter();
  const [user, setUser] = useState<StoredUser | null>(null);
  const t = usePageT(headerDict);
  const locale = useLocale((s) => s.locale);
  const setLocale = useLocale((s) => s.setLocale);

  // 下へ送ったときだけ、見出しの下に線を出す
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const u = tokenStore.getUser();
    setUser(u);
    // S216: user欠落時、または顧客名未取得の既存セッション時のみ /auth/me で復元。
    if (tokenStore.isAuthenticated() && (!u || (!!u.customer_id && !u.customer_name))) {
      auth.me()
        .then((fresh) => { tokenStore.setUser(fresh); setUser(fresh); })
        .catch(() => { /* 本物の認証切れは api 側で /login にリダイレクトされる */ });
    }
    // 別タブでのログイン/ログアウト/成り代わりに追従。
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'gachaops_user') setUser(tokenStore.getUser());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const onLogout = async () => {
    await auth.logout();
    router.replace('/login');
  };

  const isStaff = user?.role === 'lv1_super';
  const personName = user?.name || user?.email || t.guest;
  const displayName =
    !isStaff && user?.customer_name && user.customer_name !== personName
      ? `${user.customer_name}　${personName}`
      : personName;

  return (
    <header
      className={cn(
        'sticky top-0 z-30 flex min-h-[56px] items-center gap-3 border-b bg-background px-5 py-1.5 transition-colors max-sm:pr-3 sm:min-h-[72px] sm:py-3 lg:px-8 min-[1400px]:px-10',
        !scrolled && 'border-transparent',
      )}
    >
      <MobileNav />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {back && (
          <Link href={back.href} className="self-start whitespace-nowrap text-xs text-muted-foreground hover:text-primary">
            ← {back.label}
          </Link>
        )}
        <div className="flex min-w-0 items-center gap-4">
          <h1 className={cn('line-clamp-2 min-w-0 text-lg font-bold leading-snug [overflow-wrap:anywhere] [text-wrap:balance] sm:text-xl lg:text-[21px]', meta ? 'xl:max-w-[60%] xl:shrink-0' : 'lg:truncate')}>{title}</h1>
          {meta && <div className="hidden min-w-0 flex-1 text-xs leading-normal xl:block">{meta}</div>}
        </div>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
        {actions && <div className="flex items-center gap-2 sm:mr-2">{actions}</div>}
        <LocaleBootstrap userId={user?.id ?? null} />
        <div className="hidden md:block">
          <LanguageSwitcher />
        </div>
        <AlertCenter />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-sm text-muted-foreground hover:bg-accent sm:-mr-2.5 hover:text-foreground"
            >
              <span className="hidden max-w-[132px] truncate lg:inline xl:max-w-[260px]">{displayName}</span>
              <UserRound className="h-5 w-5 lg:hidden" aria-label={displayName} />
              <ChevronDown className="hidden h-4 w-4 opacity-60 lg:block" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel>
              <div className="text-sm">{displayName}</div>
              {user && (
                <div className="mt-0.5 text-xs font-normal text-muted-foreground [overflow-wrap:anywhere]">{user.email}</div>
              )}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => router.push('/settings')}>
              <SettingsIcon className="mr-2 h-4 w-4" />
              {t.settings}
            </DropdownMenuItem>
            {/* スマホではヘッダーに言語切り替えを置かないので、ここから切り替える */}
            <DropdownMenuItem className="md:hidden" onClick={() => setLocale(locale === 'ja' ? 'en' : 'ja')}>
              <Languages className="mr-2 h-4 w-4" />
              {locale === 'ja' ? 'English' : '日本語'}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onLogout} className="text-destructive">
              <LogOut className="mr-2 h-4 w-4" />
              {t.logout}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
