import { api } from '@/lib/api';
import type { Device } from '@/types/domain';

interface Page { items?: Device[]; data?: Device[]; pagination?: { next_cursor?: string | null } }

/** マシンを全部読む。1回で読みきれない台数のときは続きも読む */
export async function fetchAllDevices(): Promise<Device[]> {
  const out = new Map<string, Device>();
  let cursor: string | null = null;
  for (let i = 0; i < 20; i++) {
    const r: Page | Device[] = await api.get<Page | Device[]>(
      `/devices?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    const list = Array.isArray(r) ? r : (r.items ?? r.data ?? []);
    list.forEach((d) => out.set(d.id, d));
    cursor = Array.isArray(r) ? null : (r.pagination?.next_cursor ?? null);
    if (!cursor) break;
  }
  return Array.from(out.values());
}

/** つながっていないマシン。まだ一度もつながっていないものも含む */
export const isOffline = (d: Pick<Device, 'status'>) => d.status === 'offline' || d.status === 'never_connected';
