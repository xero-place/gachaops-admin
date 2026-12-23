'use client';

// S440: お客様がスタンプラリーを使えるかの切り替え（運営だけ）
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { usePageT } from '@/i18n/usePageT';
import { customersDict } from '@/i18n/ns/customers';
import { NO_RALLY_CUSTOMERS } from '@/components/layout/nav-config';

export function CustomerRallySection({ customerId }: { customerId: string }) {
  const t = usePageT(customersDict);
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const hidden = NO_RALLY_CUSTOMERS.includes(customerId);
  const path = `/customers/${encodeURIComponent(customerId)}/rally`;

  useEffect(() => {
    if (hidden) return;
    api.get<{ enabled: boolean }>(path).then((r) => setOn(r.enabled)).catch(() => setMsg({ ok: false, text: t.rallyLoadFailed }));
  }, [path, hidden, t.rallyLoadFailed]);

  if (hidden) return null;

  const change = async (v: boolean) => {
    if (busy || v === on) return;
    setBusy(true);
    setMsg(null);
    try {
      setOn((await api.put<{ enabled: boolean }>(path, { enabled: v })).enabled);
      setMsg({ ok: true, text: t.rallySaved });
    } catch {
      setMsg({ ok: false, text: t.rallySaveFailed });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 border-t pt-4">
      <p className="text-sm font-medium">{t.rallyTitle}</p>
      {on === null && !msg && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      {on !== null && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t.rallyTitle}>
          {([[false, t.rallyOff], [true, t.rallyOn]] as const).map(([v, label]) => (
            <Button key={label} type="button" size="sm" variant={on === v ? 'default' : 'outline'} aria-pressed={on === v}
              disabled={busy} onClick={() => void change(v)}>{label}</Button>
          ))}
        </div>
      )}
      {msg && <p role="status" className={msg.ok ? 'text-sm text-muted-foreground' : 'text-sm text-destructive'}>{msg.text}</p>}
    </div>
  );
}
