'use client';

// S440: まだ使っていないお客様に見せる案内。流れとデモだけで、ラリーは作れない
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { usePageT } from '@/i18n/usePageT';
import { ralliesDict } from '@/i18n/ns/rallies';
import { DemoBody, FlowSteps } from './Demo';
import s from './Demo.module.css';

const MAIL = 'gtchax@xeroplace.jp';

export default function RallyIntro({ open, onClose }: { open: boolean; onClose: () => void }) {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent aria-describedby={undefined}
        onOpenAutoFocus={() => { opener.current = document.activeElement as HTMLElement | null; }}
        onCloseAutoFocus={(e) => { e.preventDefault(); if (opener.current?.isConnected) opener.current.focus(); }}
        className={cn(s.intro, 'h-[100dvh] max-w-[1060px] gap-0 overflow-hidden border-0 p-0 sm:rounded-none md:h-auto md:max-h-[calc(100dvh-32px)] md:w-[calc(100%-48px)] md:rounded-card [@media(max-height:639px)_and_(orientation:landscape)]:!h-[100dvh] [@media(max-height:639px)_and_(orientation:landscape)]:!max-h-none [&>button]:hidden')}>
        {open && <IntroBody onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function IntroBody({ onClose }: { onClose: () => void }) {
  const t = usePageT(ralliesDict);
  const [demo, setDemo] = useState<{ start: number; auto: boolean } | null>(null);
  const href = `mailto:${MAIL}?subject=${encodeURIComponent(t.introSubject)}`;
  return (
    <>
      <div className={cn(s.introMain, demo && s.introDemo)}>
        {demo ? (
          <DemoBody rally={null} start={demo.start} auto={demo.auto} t={t} onClose={onClose} onBack={() => setDemo(null)} />
        ) : (
          <>
            <div className={s.head}>
              <DialogTitle className={cn(s.title, 'pr-0 text-lg')}>{t.title}</DialogTitle>
              <Button variant="secondary" className="shrink-0" onClick={() => setDemo({ start: 0, auto: true })}>{t.demoOpen}</Button>
              <Button variant="outline" className="shrink-0" onClick={onClose}>{t.close}</Button>
            </div>
            <div className={s.introFlow}><FlowSteps t={t} onDemo={(start) => setDemo({ start, auto: false })} /></div>
          </>
        )}
      </div>
      <div className={s.contact}>
        <p><span>{t.introAsk1}</span><span>{t.introAsk2}</span></p>
        <Button asChild className="h-12 text-base"><a href={href}>{MAIL}</a></Button>
      </div>
    </>
  );
}
