'use client';

/**
 * /gacha/draw-effects - device-first effect mapping (Session 126 refactor)
 * Select device -> ensure dedicated pool -> edit draw-order mapping.
 * Mapping editor is extracted to DrawOrderMappingEditor (shared with device detail tab).
 * engine.py is untouched (pool-based API reused).
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api, ApiError } from '@/lib/api';
import { DrawOrderMappingEditor } from '@/components/domain/draw-order-mapping-editor';
import type { GachaPool, GachaEffectPack, Device } from '@/types/domain';
import { Sparkles, AlertCircle } from 'lucide-react';
import { usePageT } from '@/i18n/usePageT';
import { useT } from '@/i18n/useT';
import { gachaDrawEffectsDict } from '@/i18n/ns/gachaDrawEffects';

interface ListResponse<T> {
  items?: T[];
  data?: T[];
  total?: number;
}

export default function GachaDrawEffectsPage() {
  const t = usePageT(gachaDrawEffectsDict);
  const { formatPrice, locale } = useT();
  const [pools, setPools] = useState<GachaPool[]>([]);
  const [selectedPoolId, setSelectedPoolId] = useState<string>('');
  const [packs, setPacks] = useState<GachaEffectPack[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [ensuring, setEnsuring] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedPool = useMemo(
    () => pools.find((p) => p.id === selectedPoolId) ?? null,
    [pools, selectedPoolId],
  );
  const selectedDevice = useMemo(
    () => devices.find((d) => d.id === selectedDeviceId) ?? null,
    [devices, selectedDeviceId],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get<ListResponse<GachaEffectPack> | GachaEffectPack[]>(
          '/gacha/effect-packs',
        );
        const list = Array.isArray(res) ? res : res.items ?? res.data ?? [];
        if (cancelled) return;
        setPacks([...list].sort((a, b) => a.tier - b.tier));
      } catch (e) {
        if (!cancelled) setError(t.packLoadFailed((e as Error).message));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const selectDevice = useCallback(async (deviceId: string) => {
    setSelectedDeviceId(deviceId);
    setEnsuring(true);
    setError(null);
    try {
      const machine = await api.post<{ device_id: string; pool_id: string | null }>(
        `/gacha/devices/${deviceId}/machine/ensure`,
        {},
      );
      if (machine.pool_id) {
        setSelectedPoolId(machine.pool_id);
        try {
          const poolsRes = await api.get<ListResponse<GachaPool> | GachaPool[]>('/gacha/pools');
          const poolList = Array.isArray(poolsRes) ? poolsRes : poolsRes.items ?? poolsRes.data ?? [];
          setPools(poolList);
        } catch {
          /* ignore pools refetch failure */
        }
      } else {
        setSelectedPoolId('');
        setError(t.ensureFailed);
      }
    } catch (e) {
      const msg = e instanceof ApiError ? e.problem.detail || e.problem.title : (e as Error).message;
      setError(t.ensureError(msg));
    } finally {
      setEnsuring(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get<ListResponse<Device> | Device[]>('/devices?limit=200');
        const list = Array.isArray(res) ? res : res.items ?? res.data ?? [];
        if (cancelled) return;
        setDevices(list);
        if (list.length > 0) {
          void selectDevice(list[0].id);
        }
      } catch (e) {
        if (!cancelled) setError(t.deviceLoadFailed((e as Error).message));
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDefaultEffectChange = useCallback((updated: GachaPool) => {
    setPools((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }, []);

  return (
    <AppShell title={t.title} breadcrumb={[t.bcGacha, t.bcMapping]}>
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-foreground" />
              {t.selectDevice}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-4">
              <div className="min-w-0 max-w-md flex-1">
                <Label className="text-xs text-muted-foreground">{t.device}</Label>
                <Select value={selectedDeviceId} onValueChange={(v) => void selectDevice(v)}>
                  <SelectTrigger>
                    <SelectValue placeholder={t.devicePlaceholder} />
                  </SelectTrigger>
                  <SelectContent>
                    {devices.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}{d.store_name ? ' (' + d.store_name + ')' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded bg-destructive/5 border border-destructive/30 text-destructive text-sm flex items-start gap-2">
                <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <div className="flex-1">{error}</div>
                <button onClick={() => setError(null)} className="text-destructive hover:text-destructive">
                  ×
                </button>
              </div>
            )}

            {selectedPool && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                <div>
                  <div className="text-xs text-muted-foreground">{t.device}</div>
                  <div className="font-medium">{selectedDevice?.name ?? '—'}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">{t.customerId}</div>
                  <div className="font-mono">{selectedPool.customer_id}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">{t.maxBalls}</div>
                  <div>{selectedPool.max_ball_number}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">{t.pricePerDraw}</div>
                  <div>{locale === 'en' ? formatPrice(selectedPool.price_per_draw) : `¥${selectedPool.price_per_draw}`}</div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {selectedPool && !ensuring && (
          <DrawOrderMappingEditor
            poolId={selectedPoolId}
            deviceId={selectedDeviceId}
            packs={packs}
            defaultEffectPackId={selectedPool.default_effect_pack_id}
            onDefaultEffectChange={handleDefaultEffectChange}
          />
        )}
      </div>
    </AppShell>
  );
}
