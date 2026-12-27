'use client';

/**
 * S262m: マシンで映像を流す・止める（案内つきの手順画面）。
 * ★S271: 手順の中身は components/domain/play-wizard.tsx に移した（映像の画面からも同じ手順で流せるように）。
 */
import { AppShell } from '@/components/layout/app-shell';
import { PlayWizard } from '@/components/domain/play-wizard';
import { tr } from '@/i18n/tr';
import { useLocale } from '@/store/useLocale';

export default function PlayPage() {
  useLocale((s) => s.locale);
  return (
    <AppShell title={tr('マシンで映像を流す・止める')} back={{ href: '/', label: tr('ホームに戻る') }}>
      <PlayWizard />
    </AppShell>
  );
}

