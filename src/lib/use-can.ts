'use client';

import { useCurrentUser } from '@/lib/use-current-user';

const RANK: Record<string, number> = { lv4_viewer: 1, lv3_operator: 2, lv2_admin: 3, lv1_super: 4 };

/** サーバーの権限と同じ区切り。operate=担当者以上、manage=管理者以上、company=会社全体の管理者 */
export function useCan() {
  const me = useCurrentUser();
  const rank = RANK[me.role ?? ''] ?? 0;
  return {
    ready: me.ready,
    operate: rank >= RANK.lv3_operator,
    manage: rank >= RANK.lv2_admin,
    company: rank === RANK.lv1_super || (rank >= RANK.lv2_admin && !me.user?.store_id),
  };
}
