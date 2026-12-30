'use client';

/**
 * LiveControlSheet — the central reusable dialog for "change what's playing
 * on these devices, right now".
 *
 * Used from:
 *   - device detail page (single device scope)
 *   - device list page (multi-device, after row selection)
 *   - /live-control center page (any scope)
 *
 * Two modes: immediate (swap and stay until restored), or time-limited
 * (auto-revert to plan mode after a duration).
 */

import { useState, useMemo, useEffect, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { tokenStore } from '@/lib/token-store';
import { useLiveStore } from '@/stores/live-control-store';
import { fmtDuration } from '@/lib/format';
import { Search, Zap, Clock, AlertCircle, ChevronRight, Film, Image as ImageIcon, CheckCircle2, Loader2, AlertTriangle, RotateCw } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import type { Device } from '@/types/domain';
import { usePageT } from '@/i18n/usePageT';
import { liveControlSheetDict } from '@/i18n/ns/liveControlSheet';
import { useCurrentUser } from '@/lib/use-current-user';

// /devices のレスポンス形（このファイル内ローカル定義）
interface DeviceListResp { items?: Device[]; data?: Device[]; total?: number }
import type { Program } from '@/types/domain';
import { tr } from '@/i18n/tr';
import { useLocale } from '@/store/useLocale';

export interface LiveControlScope {
  /** Device IDs that will receive the command */
  device_ids: string[];
  /** Human-readable label, e.g. "渋谷スクランブル店 (8台)" */
  label: string;
}

export function LiveControlSheet({
  open,
  onOpenChange,
  scope,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope: LiveControlScope | null;
}) {
  const t = usePageT(liveControlSheetDict);
  const ja = useLocale((s) => s.locale) !== 'en';
  // ★assetowner: 弊社スタッフは「本社／顧客」で映像を分けて表示（既定は本社）
  const { isStaff, user } = useCurrentUser();
  const ownCid = user?.customer_id ?? null;
  const [ownerTab, setOwnerTab] = useState<'self' | 'customer'>('self');
  const [step, setStep] = useState<'pick' | 'confirm' | 'confirming'>('pick');
  // 配信後の到達確認: device_id -> 'pending' | 'ok' | 'unconfirmed'
  const [deliveryStatus, setDeliveryStatus] = useState<Record<string, 'pending' | 'ok' | 'unconfirmed'>>({});
  const [refused, setRefused] = useState<string | null>(null);
  const round = useRef(0);  // 窓を閉じたら進める。前の回の結果を次の回に出さない
  const [selectedProgramId, setSelectedProgramId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<'immediate' | 'expiring'>('immediate');
  const [duration, setDuration] = useState('30');
  const applySwitch = useLiveStore((s) => s.applySwitch);
  // 結果の一覧に出すマシンの番号
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    let dead = false;
    api.get<DeviceListResp | Device[]>('/devices?limit=200')
      .then((r) => {
        const list = Array.isArray(r) ? r : (r.items ?? r.data ?? []);
        if (!dead) setNames((prev) => ({ ...prev, ...Object.fromEntries(list.map((d) => [d.id, d.name])) }));
      })
      .catch(() => undefined);
    return () => { dead = true; };
  }, [open]);

  // Fetch programs from API when dialog opens
  const [programs, setPrograms] = useState<Program[]>([]);
  const [, setLoadingPrograms] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingPrograms(true);
    (async () => {
      try {
        const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'https://api.xero-place.com/v1';
        const token = tokenStore.getAccess();
        const res = await fetch(`${apiBase}/programs?limit=500`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!cancelled) setPrograms((data.items ?? data ?? []) as Program[]);
      } catch (err) {
        console.error('[live-control-sheet] failed to fetch programs:', err);
        if (!cancelled) setPrograms([]);
      } finally {
        if (!cancelled) setLoadingPrograms(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open]);

  // ★assetowner: 本社=自社の映像 / 顧客=他社の映像（スタッフのみ分ける。顧客は従来どおり自分の映像だけ）
  const isCustomerProgram = (p: Program) => isStaff && ownCid != null && p.customer_id !== ownCid;

  // Only published programs can be sent live
  const eligible = useMemo(() => {
    return programs.filter((p) => {
      if (!p.published) return false;
      // スタッフは本社/顧客タブで絞り込む（顧客アカウントは全部自分のものなので絞らない）
      if (isStaff && ownCid != null) {
        const isCust = p.customer_id !== ownCid;
        if (ownerTab === 'self' && isCust) return false;
        if (ownerTab === 'customer' && !isCust) return false;
      }
      if (search) {
        const s = search.normalize('NFKC').toLowerCase();
        const name = p.name.normalize('NFKC').toLowerCase();
        const cust = (p.customer_name ?? '').normalize('NFKC').toLowerCase();
        if (!name.includes(s) && !cust.includes(s)) return false;
      }
      return true;
    });
  }, [programs, search, isStaff, ownCid, ownerTab]);

  const selected = selectedProgramId ? programs.find((p) => p.id === selectedProgramId) : null;

  const reset = () => {
    setStep('pick');
    setSelectedProgramId(null);
    setSearch('');
    setOwnerTab('self');  // ★assetowner: 開き直すと既定は本社
    setMode('immediate');
    setDuration('30');
    setDeliveryStatus({});
    setRefused(null);
  };

  const close = () => {
    round.current += 1;
    onOpenChange(false);
    setTimeout(reset, 200);
  };

  // 配信後、各端末が実際に配信プログラムを再生中になったかを照合する。
  // /devices の current_program_id === 配信した program_id なら「切替成功」。
  // 2.5秒間隔で最大6回(=15秒)ポーリングし、未一致のまま終わった端末は「未確認」。
  const verifyDelivery = async (deviceIds: string[], programId: string, stop: { now: boolean }) => {
    const mine = round.current;
    const over = () => stop.now || round.current !== mine;
    const remaining = new Set(deviceIds);
    const ATTEMPTS = 6;
    const INTERVAL_MS = 2500;
    for (let i = 0; i < ATTEMPTS && remaining.size > 0; i++) {
      await new Promise((r) => setTimeout(r, INTERVAL_MS));
      if (over()) return;
      try {
        const res = await api.get<DeviceListResp | Device[]>('/devices?limit=200');
        if (over()) return;
        const list = Array.isArray(res) ? res : (res.items ?? res.data ?? []);
        const byId = new Map(list.map((d) => [d.id, d]));
        setNames((prev) => ({ ...prev, ...Object.fromEntries(list.map((d) => [d.id, d.name])) }));
        for (const id of Array.from(remaining)) {
          const d = byId.get(id);
          if (d && d.current_program_id === programId) {
            remaining.delete(id);
            setDeliveryStatus((prev) => ({ ...prev, [id]: 'ok' }));
          }
        }
      } catch (e) {
        console.error('[live-control] verify poll failed', e);
      }
    }
    if (remaining.size > 0) {
      setDeliveryStatus((prev) => {
        const next = { ...prev };
        for (const id of remaining) next[id] = 'unconfirmed';
        return next;
      });
    }
  };

  const startDelivery = (deviceIds: string[]) => {
    if (!selected) return;
    let expires_at: string | null = null;
    if (mode === 'expiring') {
      const minutes = parseInt(duration, 10) || 30;
      expires_at = new Date(Date.now() + minutes * 60 * 1000).toISOString();
    }
    // 既存の配信(楽観的override + bulk play_program)はそのまま使う
    setRefused(null);
    const stop = { now: false };
    const mine = round.current;
    void applySwitch({
      device_ids: deviceIds,
      program_id: selected.id,
      program_name: selected.name,
      expires_at,
      scope_label: scope?.label ?? '',
      applied_by: 'admin@gachaops.example',
    }).then((e) => {
      // サーバーが断った時は、待っても流れない
      if (!(e instanceof ApiError) || e.status >= 500) return;
      stop.now = true;
      if (round.current !== mine) return;
      const why = e.problem.detail ?? '';
      setRefused(
        e.status === 403 ? tr('この操作をする権限がありません。')
          : e.status === 422 && /online/.test(why) ? tr('オンラインのマシンがありませんでした。')
            : ja && /[ぁ-ん]/.test(why) ? why
              : tr('うまく送れませんでした。時間をおいてもう一度お試しください。'),
      );
      setDeliveryStatus((prev) => ({ ...prev, ...Object.fromEntries(deviceIds.map((id) => [id, 'unconfirmed' as const])) }));
    });
    setDeliveryStatus((prev) => {
      const next = { ...prev };
      for (const id of deviceIds) next[id] = 'pending';
      return next;
    });
    void verifyDelivery(deviceIds, selected.id, stop);
  };

  const onConfirm = () => {
    if (!scope || !selected) return;
    setStep('confirming');
    startDelivery(scope.device_ids);
  };

  const onRetry = (deviceId: string) => {
    setDeliveryStatus((prev) => ({ ...prev, [deviceId]: 'pending' }));
    startDelivery([deviceId]);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(o) : close())}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-primary" />{t.title}
          </DialogTitle>
          <DialogDescription>
            {t.descLine1}<br />
            <span className="text-foreground">{scope?.label ?? ''}</span> {t.descMid} <strong>{scope?.device_ids.length ?? 0} {t.unitDevices}</strong> {t.descTail}
          </DialogDescription>
        </DialogHeader>

        {step === 'pick' && (
          <div className="space-y-4">
            {/* ★assetowner: 弊社スタッフは本社／顧客で切り替え（既定は本社） */}
            {isStaff && (
              <div className="inline-flex rounded-[10px] border bg-card p-1" role="group" aria-label={t.ownerGroupLabel}>
                {(['self', 'customer'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => { setOwnerTab(k); setSelectedProgramId(null); }}
                    aria-pressed={ownerTab === k}
                    className={`min-h-[36px] rounded-lg px-4 text-sm font-bold transition-colors ${
                      ownerTab === k ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {k === 'self' ? t.ownerSelf : t.ownerCustomer}
                  </button>
                ))}
              </div>
            )}
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder={isStaff && ownerTab === 'customer' ? t.searchPlaceholderCustomer : t.searchPlaceholder}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 h-9"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[320px] overflow-y-auto pr-1">
              {eligible.map((p) => (
                <ProgramOption
                  key={p.id}
                  program={p}
                  ownerName={isCustomerProgram(p) ? (p.customer_name || p.customer_id) : null}
                  selected={selectedProgramId === p.id}
                  onSelect={() => setSelectedProgramId(p.id)}
                />
              ))}
              {eligible.length === 0 && (
                <div className="col-span-full text-center text-sm text-muted-foreground py-8">
                  {t.noEligible}
                </div>
              )}
            </div>

            <div className="rounded-md bg-muted/40 border p-2 text-xs text-muted-foreground">
              {t.draftNotice}
            </div>
          </div>
        )}

        {step === 'confirm' && selected && scope && (
          <div className="space-y-4">
            <div className="rounded-md border bg-card p-3 flex gap-3">
              {selected.thumbnail_url && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={selected.thumbnail_url} alt="" className="h-16 w-28 rounded object-cover shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{selected.name}</div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {selected.scene_count} {t.sceneUnit} · {fmtDuration(getProgramTotalSec((selected as Program & { scene_previews?: Array<{ asset_type: string | null; duration_sec: number; asset_duration_ms?: number | null }> }).scene_previews, selected.total_duration_sec) * 1000)}
                </div>
              </div>
              <Button variant="ghost" size="sm" className="shrink-0" onClick={() => setStep('pick')}>
                {t.change}
              </Button>
            </div>

            <Tabs value={mode} onValueChange={(v) => setMode(v as 'immediate' | 'expiring')}>
              {/* S296: 即時切替のみの運用になり、単一タブの見出しボタンは不要なので非表示にした。 */}
              <TabsContent value="immediate" className="mt-3">
                <div className="rounded-md border bg-card p-3 text-xs space-y-1.5">
                  <div className="font-medium text-sm flex items-center gap-2">
                    <Zap className="h-3.5 w-3.5 text-primary" />{t.immediateTitle}
                  </div>
                  <p className="text-muted-foreground">
                    {t.immediateDescPre}<strong>{t.immediateDescStrong}</strong>{t.immediateDescPost}
                  </p>
                </div>
              </TabsContent>
              <TabsContent value="expiring" className="mt-3 space-y-3">
                <div className="rounded-md border bg-card p-3 text-xs space-y-1.5">
                  <div className="font-medium text-sm flex items-center gap-2">
                    <Clock className="h-3.5 w-3.5 text-primary" />{t.expiringTitle}
                  </div>
                  <p className="text-muted-foreground">
                    {t.expiringDesc}
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="duration">{t.durationLabel}</Label>
                  <div className="flex gap-2">
                    <Input
                      id="duration"
                      type="number"
                      min="1"
                      max="1440"
                      value={duration}
                      onChange={(e) => setDuration(e.target.value)}
                      className="w-32"
                    />
                    <div className="flex gap-1">
                      {[15, 30, 60, 120].map((m) => (
                        <Button
                          key={m}
                          type="button"
                          variant={duration === String(m) ? 'secondary' : 'outline'}
                          size="sm"
                          className="h-9 px-2.5 text-xs"
                          onClick={() => setDuration(String(m))}
                        >
                          {m}{t.minuteUnit}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t.endsAt}<span className="font-mono">
                      {new Date(Date.now() + (parseInt(duration) || 0) * 60 * 1000).toLocaleString(t.dateLocale, { hour: '2-digit', minute: '2-digit', month: '2-digit', day: '2-digit' })}
                    </span>
                  </p>
                </div>
              </TabsContent>
            </Tabs>

            {scope.device_ids.length > 5 && (
              <div className="rounded-md bg-warn/10 border border-warn/30 p-2.5 flex items-start gap-2 text-xs">
                <AlertCircle className="h-4 w-4 text-warn shrink-0 mt-0.5" />
                <span>
                  <strong>{scope.device_ids.length} {t.unitDevices}</strong> {t.bulkWarn}
                </span>
              </div>
            )}
          </div>
        )}

        {step === 'confirming' && scope && selected && (
          <div className="space-y-3">
            {(() => {
              const ids = [...scope.device_ids].sort((a, b) => (names[a] ?? '').localeCompare(names[b] ?? '', 'ja', { numeric: true }));
              const okCount = ids.filter((id) => deliveryStatus[id] === 'ok').length;
              const pendingCount = ids.filter((id) => deliveryStatus[id] === 'pending').length;
              const unconfirmedCount = ids.filter((id) => deliveryStatus[id] === 'unconfirmed').length;
              const allDone = pendingCount === 0;
              return (
                <>
                  <div className="rounded-md border bg-card p-3">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      {!allDone ? (
                        <><Loader2 className="h-4 w-4 animate-spin text-primary" />{t.verifying}</>
                      ) : unconfirmedCount === 0 ? (
                        <><CheckCircle2 className="h-4 w-4 text-ok" />{t.switchSuccess(ids.length, okCount)}</>
                      ) : (
                        <><AlertTriangle className="h-4 w-4 text-warn" />{t.switchPartial(ids.length, okCount, unconfirmedCount)}</>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {t.deliveringCheck(selected.name)}
                    </p>
                  </div>

                  <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-1">
                    {ids.map((id) => {
                      const st = deliveryStatus[id] ?? 'pending';
                      return (
                        <div key={id} className="flex items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-xs max-[319px]:flex-wrap">
                          <span className="min-w-0 truncate text-[15px] font-bold">{names[id] ?? '…'}</span>
                          {st === 'ok' && (
                            <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-ok"><CheckCircle2 className="h-3.5 w-3.5" />{t.statusOk}</span>
                          )}
                          {st === 'pending' && (
                            <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />{t.statusPending}</span>
                          )}
                          {st === 'unconfirmed' && (
                            <span className="flex shrink-0 items-center gap-2 whitespace-nowrap max-[319px]:ml-auto">
                              <span className="flex items-center gap-1 text-warn"><AlertTriangle className="h-3.5 w-3.5" />{t.statusUnconfirmed}</span>
                              <Button variant="outline" size="sm" className="gap-1" onClick={() => onRetry(id)}>
                                <RotateCw className="h-3 w-3" />{t.retry}
                              </Button>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {allDone && unconfirmedCount > 0 && (
                    <div className="rounded-md bg-warn/10 border border-warn/30 p-2.5 flex items-start gap-2 text-xs">
                      <AlertCircle className="h-4 w-4 text-warn shrink-0 mt-0.5" />
                      <span>{refused ?? t.unconfirmedNotice}</span>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        )}

        <DialogFooter>
          {step === 'confirming' ? (
            <Button onClick={close}>{t.close}</Button>
          ) : (
            <>
              <Button variant="outline" onClick={close}>{t.cancel}</Button>
              {step === 'pick' ? (
                <Button onClick={() => setStep('confirm')} disabled={!selectedProgramId}>
                  {t.next}
                </Button>
              ) : (
                <Button onClick={onConfirm} className="gap-1.5">
                  <Zap className="h-3.5 w-3.5" />
                  {t.sendTo(scope?.device_ids.length ?? 0)}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Session 13: 表示用の秒数を取得 (動画は実長、画像/gif は duration_sec)
function getDisplayDurationSec(sp: { asset_type: string | null; duration_sec: number; asset_duration_ms?: number | null }): number {
  if (sp.asset_type === 'video' && sp.asset_duration_ms && sp.asset_duration_ms > 0) {
    return Math.ceil(sp.asset_duration_ms / 1000);
  }
  return sp.duration_sec;
}

// Session 13: プログラム全体の合計秒数 (動画は実長、画像/gif は duration_sec)
function getProgramTotalSec(scenePreviews: Array<{ asset_type: string | null; duration_sec: number; asset_duration_ms?: number | null }> | undefined, fallback: number): number {
  if (!scenePreviews || scenePreviews.length === 0) return fallback;
  return scenePreviews.reduce((sum, sp) => sum + getDisplayDurationSec(sp), 0);
}

function ProgramOption({
  program,
  ownerName,
  selected,
  onSelect,
}: {
  program: Program & { scene_previews?: Array<{ scene_id: string; order_index: number; duration_sec: number; asset_type: string | null; thumbnail_url: string | null; asset_duration_ms?: number | null }> };
  ownerName?: string | null;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = usePageT(liveControlSheetDict);
  const previews = program.scene_previews ?? [];
  const n = previews.length;
  const cfg =
    n <= 2 ? { thumb: 'w-16 h-16', icon: 'h-5 w-5', badge: 'w-4 h-4 text-xs', dur: 'text-xs', arrow: 'h-3 w-3' }
  : n <= 4 ? { thumb: 'w-12 h-12', icon: 'h-4 w-4', badge: 'w-3.5 h-3.5 text-xs', dur: 'text-[8px]', arrow: 'h-3 w-3' }
  : n <= 6 ? { thumb: 'w-10 h-10', icon: 'h-3.5 w-3.5', badge: 'w-3.5 h-3.5 text-[8px]', dur: 'text-[7px]', arrow: 'h-2.5 w-2.5' }
  :          { thumb: 'w-8 h-8', icon: 'h-3 w-3', badge: 'w-3 h-3 text-[7px]', dur: 'text-[7px]', arrow: 'h-2 w-2' };

  return (
    <button
      onClick={program.processing || program.has_media === false ? undefined : onSelect}
      disabled={!!program.processing || program.has_media === false}
      className={`text-left rounded-md border bg-card p-3 transition-all flex flex-col gap-2 ${
        program.processing || program.has_media === false ? 'opacity-60 cursor-not-allowed' : selected ? 'border-primary ring-2 ring-primary/30' : 'hover:bg-accent'
      }`}
    >
      <div className="min-w-0 flex-1">
        {ownerName && (
          <Badge variant="secondary" className="mb-1 max-w-full truncate text-xs h-4 px-1.5 font-semibold">
            {ownerName}
          </Badge>
        )}
        <div className="text-sm font-medium truncate">{program.name}</div>
        {program.has_media === false && (
          <div className="text-xs font-bold text-destructive mt-0.5">{tr('映像が入っていません（流せません）')}</div>
        )}
        {program.processing && (
          <div className="text-xs font-bold text-warn mt-0.5">{tr('準備中（30秒ほど）・少し待ってから開き直してください')}</div>
        )}
        <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-2">
          <span>{program.scene_count} {t.sceneUnit}</span>
          <span>·</span>
          <span>{fmtDuration(getProgramTotalSec(previews, program.total_duration_sec) * 1000)}</span>
        </div>
        {selected && (
          <Badge variant="default" className="mt-1.5 text-xs h-4 px-1.5">{t.selectedBadge}</Badge>
        )}
      </div>
      {previews.length > 0 && (
        <div className="flex items-center gap-1 overflow-x-auto">
          {previews.map((scene, i) => (
            <div key={scene.scene_id} className="flex items-center gap-1 flex-shrink-0">
              <div className={`relative ${cfg.thumb} rounded overflow-hidden bg-black/60 flex-shrink-0`}>
                {scene.thumbnail_url ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={scene.thumbnail_url} alt={t.sceneAlt(i + 1)} className="w-full h-full object-contain" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    {scene.asset_type === 'video' ? (
                      <Film className={`${cfg.icon} text-muted-foreground`} />
                    ) : (
                      <ImageIcon className={`${cfg.icon} text-muted-foreground`} />
                    )}
                  </div>
                )}
                <div className={`absolute top-0 left-0 bg-primary text-primary-foreground font-bold ${cfg.badge} flex items-center justify-center rounded-br`}>
                  {i + 1}
                </div>
                <div className={`absolute bottom-0 left-0 right-0 bg-black/75 text-white ${cfg.dur} text-center px-0.5 leading-tight`}>
                  {getDisplayDurationSec(scene)}s
                </div>
              </div>
              {i < previews.length - 1 && (
                <ChevronRight className={`${cfg.arrow} text-muted-foreground flex-shrink-0`} />
              )}
            </div>
          ))}
        </div>
      )}
    </button>
  );
}
