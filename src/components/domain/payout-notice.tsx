'use client';

// S408: 売上の画面の上のお知らせ。振込先にまだ答えていない顧客の管理者にだけ出す。
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePageT } from '@/i18n/usePageT';
import { payoutDict } from '@/i18n/ns/payout';
import { payoutApi } from '@/lib/payout';

export function PayoutNotice() {
  const t = usePageT(payoutDict);
  const [show, setShow] = useState(false);
  useEffect(() => {
    let cancelled = false;
    payoutApi.get()
      .then((s) => { if (!cancelled) setShow(s.eligible && s.needs_answer && s.can_edit); })
      .catch(() => { /* 出さないだけ */ });
    return () => { cancelled = true; };
  }, []);
  if (!show) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
      <span className="min-w-0">{t.noticeText}</span>
      <Link href="/settings#payout" className="shrink-0 font-medium text-[#b4472c] hover:underline">{t.noticeLink} →</Link>
    </div>
  );
}
