import { Sidebar } from '@/components/layout/sidebar';
import { Header } from '@/components/layout/header';
import { BottomBar } from '@/components/layout/bottom-bar';
import { AuthGate } from '@/components/layout/auth-gate';
import { ImpersonationBanner } from '@/components/layout/impersonation-banner';
import { RallyIntroHost } from '@/components/layout/rally-intro-host';

interface ShellProps {
  title: string;
  breadcrumb?: string[];
  /** S262: ヘッダーに「← 戻る」リンクを出す */
  back?: { href: string; label: string };
  meta?: React.ReactNode;
  /** その画面でいちばん大事なボタン。見出しの右に出す */
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function AppShell({ title, breadcrumb, back, meta, actions, children }: ShellProps) {
  return (
    <AuthGate>
      <div className="flex min-h-screen bg-background">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Header title={title} breadcrumb={breadcrumb} back={back} meta={meta} actions={actions} />
          <ImpersonationBanner />
          <main className="min-w-0 flex-1 overflow-x-clip px-5 pb-6 pt-2 max-sm:pb-[calc(84px+env(safe-area-inset-bottom))] sm:pt-3 lg:px-8 lg:pb-12 min-[1400px]:px-10">
            {meta && <div className="mb-3 text-[13px] xl:hidden">{meta}</div>}
            {children}
          </main>
        </div>
      </div>
      <BottomBar />
      <RallyIntroHost />
    </AuthGate>
  );
}
