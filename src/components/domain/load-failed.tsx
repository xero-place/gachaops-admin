'use client';

import { Button } from '@/components/ui/button';
import { tr } from '@/i18n/tr';

/** 読み込めなかったとき。0件と見間違えないように出す */
export function LoadFailed({ plain = false }: { plain?: boolean }) {
  return (
    <div role="alert" className={plain ? 'py-8 text-center' : 'mb-4 rounded-card border bg-card px-6 py-10 text-center'}>
      <p className="text-sm font-bold">{tr('読み込めませんでした。')}</p>
      <Button variant="outline" className="mt-4" onClick={() => window.location.reload()}>{tr('もう一度読み込む')}</Button>
    </div>
  );
}
