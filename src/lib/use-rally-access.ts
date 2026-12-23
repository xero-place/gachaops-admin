'use client';

// S440: このアカウントでスタンプラリーを使えるか。弊社の人はいつでも使える
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useCurrentUser } from '@/lib/use-current-user';
import { NO_RALLY_CUSTOMERS } from '@/components/layout/nav-config';

/** loading = 聞いている途中、unknown = 聞けなかった（電波が切れているなど） */
export type RallyAccess = 'loading' | 'yes' | 'no' | 'unknown';

const FRESH_MS = 60_000;
const WAIT_MS = 8_000;
let known: { customer: string; access: 'yes' | 'no'; at: number } | null = null;

export function useRallyAccess(): RallyAccess {
  const { ready, isStaff, user } = useCurrentUser();
  const customer = user?.customer_id ?? '';
  const [access, setAccess] = useState<RallyAccess>('loading');

  useEffect(() => {
    if (!ready) return;
    if (!user) { setAccess('unknown'); return; }
    if (isStaff) { setAccess('yes'); return; }
    if (NO_RALLY_CUSTOMERS.includes(customer)) { setAccess('no'); return; }
    const last = known?.customer === customer ? known : null;
    if (last) setAccess(last.access);
    if (last && Date.now() - last.at < FRESH_MS) return;
    let live = true;
    // 返事が遅いときは、待たせずに今までの画面を出す
    const slow = window.setTimeout(() => setAccess((a) => (a === 'loading' ? 'unknown' : a)), WAIT_MS);
    api.get<{ enabled: boolean }>('/rallies/access')
      .then((r) => {
        const next = r.enabled ? 'yes' : 'no';
        known = { customer, access: next, at: Date.now() };
        if (live) setAccess(next);
      })
      .catch(() => { if (live && !last) setAccess('unknown'); })
      .finally(() => window.clearTimeout(slow));
    return () => { live = false; window.clearTimeout(slow); };
  }, [ready, isStaff, user, customer]);

  return access;
}
