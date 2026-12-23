'use client';

import { useEffect } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useRallyIntro } from '@/store/useRallyIntro';

const RallyIntro = dynamic(() => import('@/app/rallies/Intro'), { ssr: false });

/** メニューから開いた案内を、今いる画面の上に出す */
export function RallyIntroHost() {
  const { open, setOpen } = useRallyIntro();
  const pathname = usePathname();

  // ブラウザの「戻る」などで画面が変わったら閉じる
  useEffect(() => { setOpen(false); }, [pathname, setOpen]);

  return open ? <RallyIntro open onClose={() => setOpen(false)} /> : null;
}
