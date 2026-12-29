'use client';

/**
 * DrawOrderMappingEditor — 排出順 1〜100 番の演出マッピング編集 共通部品
 *
 * S226 改修:
 *   - 「デフォルト演出(L1)」カードと「演出再生」トグルUIを撤去し、
 *     操作を「一括設定」ダイアログに集約（分かりやすさ優先）。
 *   - 一括設定は3モード:
 *       単一   … 選んだ1演出を範囲へ割当。
 *       ランダム … 選んだ複数演出を範囲の各スロットへランダム割当（設定時にシャッフル。
 *                  端末側の変更＝APK更新は不要。周期内は固定順の擬似ランダム）。
 *       OFF    … 端末の effect_enabled=false（当選演出を流さない。番組・売上は継続）。
 *   - 1つ1つの個別編集・排出順カウンタのリセットは従来どおり。
 *
 * props:
 *   - poolId: 対象プールID（端末の専用プール）。空文字なら何も表示しない。
 *   - deviceId: 排出順カウンタのリセット／演出ON・OFF に使用。省略時は該当UIを出さない。
 *   - packs: 演出パック一覧（親が /gacha/effect-packs で取得して渡す）。
 *   - defaultEffectPackId / onDefaultEffectChange: 後方互換のため受け取るが未使用（L1撤去）。
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useCan } from '@/lib/use-can';
import { api, ApiError } from '@/lib/api';
import type {
  GachaPool,
  GachaEffectPack,
  GachaDrawOrderEffect,
  GachaDrawOrderEffectBulkItem,
  GachaDrawOrderEffectBulkResult,
} from '@/types/domain';
import {
  Loader2,
  Plus,
  Pencil,
  Trash2,
  AlertCircle,
  Save,
  CheckCircle2,
  RotateCcw,
  Shuffle,
  PowerOff,
} from 'lucide-react';
import { usePageT } from '@/i18n/usePageT';
import { drawOrderMappingEditorDict } from '@/i18n/ns/drawOrderMappingEditor';

const MAX_DRAW_ORDER = 100;

// ★S266: 演出名の横の小さな丸の色（バッジは使わない）。1種類なら灰色、複数なら種類ごとに色分け。
const DOT_SINGLE = 'bg-muted-foreground/40 border-border';
const DOT_PALETTE = [
  'bg-rose-500 border-rose-500',
  'bg-sky-500 border-sky-500',
  'bg-amber-500 border-amber-500',
  'bg-emerald-500 border-emerald-500',
  'bg-violet-500 border-violet-500',
  'bg-cyan-500 border-cyan-500',
  'bg-orange-500 border-orange-500',
  'bg-lime-500 border-lime-500',
  'bg-fuchsia-500 border-fuchsia-500',
  'bg-teal-500 border-teal-500',
];

type BulkMode = 'single' | 'random' | 'off';

interface Props {
  poolId: string;
  packs: GachaEffectPack[];
  /** 後方互換のため受け取るが未使用（L1撤去）。 */
  defaultEffectPackId?: string | null;
  /** 後方互換のため受け取るが未使用（L1撤去）。 */
  onDefaultEffectChange?: (pool: GachaPool) => void;
  /** 排出順カウンタのリセット／演出ON・OFF に使用。省略時は該当UIを出さない。 */
  deviceId?: string;
}

export function DrawOrderMappingEditor({ poolId, packs, deviceId }: Props) {
  const t = usePageT(drawOrderMappingEditorDict);
  const can = useCan();
  // ★S197: 排出順カウンタ (gacha_machines.draw_count)
  const [drawCount, setDrawCount] = useState<number | null>(null);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const [effects, setEffects] = useState<GachaDrawOrderEffect[]>([]);
  const [, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // 編集ダイアログ
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editDrawOrder, setEditDrawOrder] = useState<number | null>(null);
  const [editEffectPackId, setEditEffectPackId] = useState<string>('');
  const [editPrizeName, setEditPrizeName] = useState<string>('');
  const [editPrizeValue, setEditPrizeValue] = useState<string>('');
  const [editNotes, setEditNotes] = useState<string>('');
  const [editSaving, setEditSaving] = useState(false);

  // 一括設定ダイアログ
  const [bulkDialogOpen, setBulkDialogOpen] = useState(false);
  const [bulkMode, setBulkMode] = useState<BulkMode>('single');
  const [bulkStart, setBulkStart] = useState<string>('1');
  const [bulkEnd, setBulkEnd] = useState<string>('100');
  const [bulkEffectPackId, setBulkEffectPackId] = useState<string>('');
  const [bulkPackIds, setBulkPackIds] = useState<string[]>([]);
  const [bulkReplaceAll, setBulkReplaceAll] = useState(true);
  const [bulkSaving, setBulkSaving] = useState(false);

  // ★S266: 演出の ON/OFF を画面に常に表示する（サーバーの実際の値）。undefined=未取得
  const [effectEnabled, setEffectEnabled] = useState<boolean | null | undefined>(undefined);
  const [enabledSaving, setEnabledSaving] = useState(false);
  // ★S266: 最後に保存した内容（自動では消さない）
  const [lastSaved, setLastSaved] = useState<string | null>(null);

  const loadEffectEnabled = useCallback(async () => {
    if (!deviceId) return;
    try {
      const d = await api.get<{ effect_enabled?: boolean | null }>(`/devices/${deviceId}`);
      setEffectEnabled(d.effect_enabled ?? null);
    } catch {
      setEffectEnabled(undefined);
    }
  }, [deviceId]);

  useEffect(() => {
    void loadEffectEnabled();
  }, [loadEffectEnabled]);

  const loadDrawCount = useCallback(async () => {
    if (!deviceId) return;
    try {
      const m = await api.get<{ draw_count: number }>(
        `/gacha/devices/${deviceId}/machine`,
      );
      setDrawCount(m.draw_count);
    } catch {
      setDrawCount(null); // machine 未作成などは黙って非表示
    }
  }, [deviceId]);

  useEffect(() => {
    void loadDrawCount();
  }, [loadDrawCount]);

  const handleResetDrawCount = useCallback(async () => {
    if (!deviceId) return;
    setResetting(true);
    setError(null);
    try {
      const m = await api.post<{ draw_count: number }>(
        `/gacha/devices/${deviceId}/machine/reset-draw-count`,
        {},
      );
      setDrawCount(m.draw_count);
      setResetDialogOpen(false);
      setSuccessMsg(t.resetSuccess);
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : String(e);
      setError(t.resetFail(msg));
    } finally {
      setResetting(false);
    }
  }, [deviceId]);

  // ─── マッピング一覧取得 ───
  const reloadEffects = useCallback(async () => {
    if (!poolId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<GachaDrawOrderEffect[]>(
        `/gacha/pools/${poolId}/draw-order-effects`,
      );
      setEffects(data);
    } catch (e) {
      const msg = e instanceof ApiError ? e.problem.detail || e.problem.title : (e as Error).message;
      setError(t.loadFail(msg));
    } finally {
      setLoading(false);
    }
  }, [poolId]);

  useEffect(() => {
    void reloadEffects();
  }, [reloadEffects]);

  const effectsByOrder = useMemo(() => {
    const map = new Map<number, GachaDrawOrderEffect>();
    effects.forEach((e) => map.set(e.draw_order, e));
    return map;
  }, [effects]);

  // mp4 演出のみ（html5 はここでは扱わない・既存踏襲）
  const mp4Packs = useMemo(() => packs.filter((p) => p.effect_type !== 'html5'), [packs]);

  const openEditDialog = (drawOrder: number, existing: GachaDrawOrderEffect | undefined) => {
    setEditDrawOrder(drawOrder);
    setEditEffectPackId(existing?.effect_pack_id ?? 'gep_builtin_normal');
    setEditPrizeName(existing?.prize_name ?? '');
    setEditPrizeValue(existing?.prize_value?.toString() ?? '');
    setEditNotes(existing?.notes ?? '');
    setEditDialogOpen(true);
  };

  const handleEditSave = async () => {
    if (editDrawOrder === null || !poolId) return;
    setEditSaving(true);
    setError(null);
    try {
      const body = {
        effect_pack_id: editEffectPackId,
        prize_name: editPrizeName || null,
        prize_value: editPrizeValue ? parseInt(editPrizeValue, 10) : null,
        notes: editNotes || null,
      };
      const existing = effectsByOrder.get(editDrawOrder);
      if (existing) {
        await api.put(`/gacha/pools/${poolId}/draw-order-effects/${editDrawOrder}`, body);
        setSuccessMsg(t.updated(editDrawOrder));
      } else {
        await api.post(`/gacha/pools/${poolId}/draw-order-effects`, {
          draw_order: editDrawOrder,
          ...body,
        });
        setSuccessMsg(t.added(editDrawOrder));
      }
      setEditDialogOpen(false);
      await reloadEffects();
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (e) {
      const msg = e instanceof ApiError ? e.problem.detail || e.problem.title : (e as Error).message;
      setError(t.saveFail(msg));
    } finally {
      setEditSaving(false);
    }
  };

  const handleEditDelete = async () => {
    if (editDrawOrder === null || !poolId) return;
    if (!confirm(t.confirmDelete(editDrawOrder))) return;
    setEditSaving(true);
    setError(null);
    try {
      await api.delete(`/gacha/pools/${poolId}/draw-order-effects/${editDrawOrder}`);
      setSuccessMsg(t.deleted(editDrawOrder));
      setEditDialogOpen(false);
      await reloadEffects();
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (e) {
      const msg = e instanceof ApiError ? e.problem.detail || e.problem.title : (e as Error).message;
      setError(t.deleteFail(msg));
    } finally {
      setEditSaving(false);
    }
  };

  // 端末の演出ON/OFF（撤去した「演出再生」トグルの代替）。best-effort。
  const setDeviceEffectEnabled = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      if (!deviceId) return false;
      try {
        await api.patch(`/devices/${deviceId}/effect_enabled`, { effect_enabled: enabled });
        return true;
      } catch {
        return false;
      } finally {
        await loadEffectEnabled();  // ★S266: 画面の ON/OFF 表示はサーバーの値で更新する
      }
    },
    [deviceId, loadEffectEnabled],
  );

  const nowHHMM = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  // ★S266: 画面上部の「演出をONにする / OFFにする」ボタン
  const handleSetEnabled = async (enabled: boolean) => {
    setError(null);
    setEnabledSaving(true);
    try {
      const ok = await setDeviceEffectEnabled(enabled);
      if (!ok) throw new Error(t.effectEnabledFail);
      setLastSaved(`${nowHHMM()} ${enabled ? t.savedOn : t.savedOff}`);
    } catch (e) {
      const msg = e instanceof ApiError ? e.problem.detail || e.problem.title : (e as Error).message;
      setError(enabled ? t.onFail(msg) : t.offFail(msg));
    } finally {
      setEnabledSaving(false);
    }
  };

  const toggleBulkPack = (id: string) => {
    setBulkPackIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const openBulkDialog = () => {
    setBulkMode('single');
    setBulkStart('1');
    setBulkEnd('100');
    setBulkEffectPackId('');
    setBulkPackIds([]);
    setBulkReplaceAll(true);
    setError(null);
    setBulkDialogOpen(true);
  };

  const handleBulkSave = async () => {
    if (!poolId) return;
    setError(null);

    // ── OFF: 端末の当選演出を止める（マッピングは保持）──
    if (bulkMode === 'off') {
      if (!deviceId) {
        setError(t.offOnlyDevice);
        return;
      }
      setBulkSaving(true);
      try {
        const ok = await setDeviceEffectEnabled(false);
        if (!ok) throw new Error(t.effectEnabledFail);
        setLastSaved(`${nowHHMM()} ${t.savedOff}`);
        setBulkDialogOpen(false);
      } catch (e) {
        const msg = e instanceof ApiError ? e.problem.detail || e.problem.title : (e as Error).message;
        setError(t.offFail(msg));
      } finally {
        setBulkSaving(false);
      }
      return;
    }

    // ── 単一 / ランダム: 範囲へ割当 ──
    const start = parseInt(bulkStart, 10);
    const end = parseInt(bulkEnd, 10);
    if (isNaN(start) || isNaN(end) || start < 1 || end > MAX_DRAW_ORDER || start > end) {
      setError(t.invalidRange(start, end, MAX_DRAW_ORDER));
      return;
    }

    let chosen: string[];
    if (bulkMode === 'single') {
      if (!bulkEffectPackId) {
        setError(t.selectEffect);
        return;
      }
      chosen = [bulkEffectPackId];
    } else {
      if (bulkPackIds.length < 1) {
        setError(t.selectAtLeastOne);
        return;
      }
      chosen = bulkPackIds;
    }

    setBulkSaving(true);
    try {
      const items: GachaDrawOrderEffectBulkItem[] = [];
      for (let i = start; i <= end; i++) {
        const packId =
          bulkMode === 'random'
            ? chosen[Math.floor(Math.random() * chosen.length)]
            : chosen[0];
        items.push({ draw_order: i, effect_pack_id: packId });
      }
      await api.put<GachaDrawOrderEffectBulkResult>(
        `/gacha/pools/${poolId}/draw-order-effects/bulk`,
        { items, replace_all: bulkReplaceAll },
      );
      // 演出が確実に流れるよう ON にする（撤去した「演出再生」トグルの代替）。
      const turnedOn = deviceId ? await setDeviceEffectEnabled(true) : true;
      const names = chosen.map((id) => packs.find((p) => p.id === id)?.name ?? id).join('・');
      setBulkDialogOpen(false);
      await reloadEffects();
      if (!turnedOn) {
        // ★S266: ON にできなかったのに「成功」と出さない
        setError(t.savedButOnFail(start, end, names));
      } else {
        setLastSaved(`${nowHHMM()} ${t.savedBulk(start, end, names, bulkMode === 'random')}`);
      }
    } catch (e) {
      const msg = e instanceof ApiError ? e.problem.detail || e.problem.title : (e as Error).message;
      setError(t.bulkFail(msg));
    } finally {
      setBulkSaving(false);
    }
  };

  const packById = useMemo(() => {
    const map = new Map<string, GachaEffectPack>();
    packs.forEach((p) => map.set(p.id, p));
    return map;
  }, [packs]);

  const packForEffect = (effect: GachaDrawOrderEffect | undefined) =>
    effect ? packById.get(effect.effect_pack_id) : undefined;

  const stats = useMemo(() => {
    const total = effects.length;
    const tierCount = [0, 0, 0, 0, 0, 0];
    effects.forEach((e) => {
      const pack = packById.get(e.effect_pack_id);
      if (pack) tierCount[pack.tier]++;
    });
    return { total, tierCount };
  }, [effects, packById]);

  // 演出バッジ配色: 動画1種のみ→全て虹色 / 複数→種類ごとに自動で別色（一目で分かるUI）。
  const packColor = useMemo(() => {
    const ids = Array.from(new Set(effects.map((e) => e.effect_pack_id))).sort();
    const m = new Map<string, string>();
    if (ids.length <= 1) {
      ids.forEach((id) => m.set(id, DOT_SINGLE));
    } else {
      ids.forEach((id, i) => m.set(id, DOT_PALETTE[i % DOT_PALETTE.length]));
    }
    return m;
  }, [effects]);

  // ★S266: いまの設定のまとめ（演出ごとの回数と範囲）
  const summary = useMemo(() => {
    const m = new Map<string, { name: string; count: number; min: number; max: number }>();
    effects.forEach((e) => {
      const name = packById.get(e.effect_pack_id)?.name ?? t.notInList;
      const cur = m.get(e.effect_pack_id);
      if (cur) {
        cur.count += 1;
        cur.min = Math.min(cur.min, e.draw_order);
        cur.max = Math.max(cur.max, e.draw_order);
      } else {
        m.set(e.effect_pack_id, { name, count: 1, min: e.draw_order, max: e.draw_order });
      }
    });
    return Array.from(m.values()).sort((a, b) => b.count - a.count);
  }, [effects, packById]);

  const rangeCount = Math.max(0, (parseInt(bulkEnd, 10) || 0) - (parseInt(bulkStart, 10) || 0) + 1) || 0;

  if (!poolId) return null;

  return (
    <div className="space-y-6">
      {/* ─── 排出順マッピング Table ─── */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>{t.cardTitle}</CardTitle>
              {/* ★S197: 次に出る排出順を明示。ここがズレていると設定通りの演出が出ない。 */}
              {deviceId && drawCount !== null && (
                <p className="text-xs text-muted-foreground mt-1">
                  {t.drawnStatPre}{drawCount}{t.drawnStatMid}
                  <span className="font-medium text-foreground">{drawCount + 1}{t.orderUnit}</span>{t.drawnStatPost}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {deviceId && drawCount !== null && (
                <Button data-save onClick={() => setResetDialogOpen(true)} variant="outline" disabled={resetting}>
                  {resetting ? (
                    <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                  ) : (
                    <RotateCcw className="h-4 w-4 mr-1" />
                  )}
                  {t.resetCounter}
                </Button>
              )}
              <Button data-save onClick={openBulkDialog}>
                <Shuffle className="h-4 w-4 mr-1" />
                {t.bulkSet}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {/* ★S266: 演出の ON/OFF と、いまの設定を常に表示 */}
          {deviceId && effectEnabled !== undefined && (
            <div
              className={`mb-4 rounded-[14px] border p-4 ${
                effectEnabled === false ? 'border-destructive/30 bg-destructive/5' : 'border-[#E5E7EB] bg-white'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className={`text-lg font-bold ${effectEnabled === false ? 'text-destructive' : 'text-foreground'}`}>
                    {effectEnabled === false ? t.statusOff : effectEnabled === null ? t.statusFollow : t.statusOn}
                  </div>
                  <div className="text-sm text-muted-foreground mt-1">
                    {effectEnabled === false ? t.statusOffSub : t.statusOnSub}
                  </div>
                </div>
                {!can.manage ? null : effectEnabled === false ? (
                  <Button data-save onClick={() => void handleSetEnabled(true)} disabled={enabledSaving}>
                    {enabledSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                    {t.turnOn}
                  </Button>
                ) : (
                  <Button variant="outline" data-save onClick={() => void handleSetEnabled(false)} disabled={enabledSaving}>
                    {enabledSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                    {t.turnOff}
                  </Button>
                )}
              </div>
              <div className="mt-3 text-sm">
                <span className="text-muted-foreground">{t.currentSetting}</span>
                {summary.length === 0 ? (
                  <span>{t.noneSet}</span>
                ) : (
                  <span>
                    {summary
                      .map((x) =>
                        x.count === x.max - x.min + 1
                          ? t.summaryRange(x.name, x.min, x.max)
                          : t.summaryCount(x.name, x.count),
                      )
                      .join(' ／ ')}
                    {stats.total < MAX_DRAW_ORDER && t.summaryUnset(MAX_DRAW_ORDER - stats.total)}
                  </span>
                )}
              </div>
              {lastSaved && (
                <div className="mt-2 text-sm text-foreground">
                  <CheckCircle2 className="inline h-4 w-4 mr-1 text-ok align-text-bottom" />
                  {lastSaved}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="mb-3 p-3 rounded bg-destructive/5 border border-destructive/30 text-destructive text-sm flex items-start gap-2">
              <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <div className="flex-1">{error}</div>
              <button onClick={() => setError(null)} className="text-destructive hover:text-destructive">
                ×
              </button>
            </div>
          )}
          {successMsg && (
            <div className="mb-3 p-3 rounded bg-ok/5 border border-border text-ok text-sm flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" />
              {successMsg}
            </div>
          )}

          {deviceId && effectEnabled === false && (
            <p className="mb-2 text-sm text-destructive">{t.tableOffNote}</p>
          )}
          <div
            className={`border rounded-md max-h-[600px] overflow-y-auto max-w-2xl ${
              deviceId && effectEnabled === false ? 'opacity-50' : ''
            }`}
          >
            <table className="w-full text-sm">
              <thead className="bg-muted/50 sticky top-0 z-10">
                <tr>
                  <th className="w-14 whitespace-nowrap px-1.5 sm:px-3 py-2 text-left sm:w-20">{t.colDrawOrder}</th>
                  <th className="px-1.5 sm:px-3 py-2 text-left">{t.colEffect}</th>
                  <th className="w-14 whitespace-nowrap px-1.5 sm:px-3 py-2 text-right sm:w-24">{t.colAction}</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: MAX_DRAW_ORDER }, (_, i) => i + 1).map((order) => {
                  const effect = effectsByOrder.get(order);
                  const pack = packForEffect(effect);
                  const isUnset = !effect;
                  return (
                    <tr
                      key={order}
                      className={`border-t ${isUnset ? 'bg-muted/10 text-muted-foreground' : ''}`}
                    >
                      <td className="px-1.5 sm:px-3 py-1.5">{order}</td>
                      <td className="px-1.5 sm:px-3 py-1.5">
                        {pack ? (
                          <span className="inline-flex items-center gap-2">
                            <span
                              aria-hidden
                              className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full border ${packColor.get(pack.id) ?? ''}`}
                            />
                            {pack.name}
                          </span>
                        ) : effect ? (
                          <span className="text-xs">{t.notInList}</span>
                        ) : (
                          <span className="text-xs italic">{t.unset}</span>
                        )}
                      </td>
                      <td className="px-1.5 sm:px-3 py-1.5 text-right">
                        <Button
                          data-save
                          size="sm"
                          className="relative max-sm:w-11 max-sm:px-0"
                          variant={isUnset ? 'outline' : 'ghost'}
                          onClick={() => openEditDialog(order, effect)}
                        >
                          {isUnset ? (
                            <>
                              <Plus className="h-3 w-3" />
                              <span className="ml-1 text-xs max-sm:sr-only">{t.add}</span>
                            </>
                          ) : (
                            <>
                              <Pencil className="h-3 w-3" />
                              <span className="ml-1 text-xs max-sm:sr-only">{t.edit}</span>
                            </>
                          )}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* ─── 編集ダイアログ ─── */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.editTitle(editDrawOrder)}</DialogTitle>
            <DialogDescription>
              {t.editDesc}
            </DialogDescription>
          </DialogHeader>
          <div className="min-w-0 space-y-3">
            <div>
              <Label>{t.effectPack}</Label>
              <Select value={editEffectPackId} onValueChange={setEditEffectPackId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {mp4Packs.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{t.prizeValueLabel}</Label>
              <Input
                type="number"
                value={editPrizeValue}
                onChange={(e) => setEditPrizeValue(e.target.value)}
                placeholder={t.prizePlaceholder}
              />
            </div>
          </div>
          <DialogFooter>
            {editDrawOrder !== null && effectsByOrder.has(editDrawOrder) && (
              <Button variant="destructive" onClick={handleEditDelete} disabled={editSaving}>
                <Trash2 className="h-4 w-4 mr-1" />
                {t.deleteBtn}
              </Button>
            )}
            <Button variant="outline" onClick={() => setEditDialogOpen(false)} disabled={editSaving}>
              {t.cancel}
            </Button>
            <Button onClick={handleEditSave} disabled={editSaving}>
              {editSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span className="ml-2">{t.save}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── ★S197: 排出順カウンタ リセット確認ダイアログ ─── */}
      <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.resetTitle}</DialogTitle>
            <DialogDescription>
              {t.resetDesc}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            <p>
              {t.resetBodyPre}<span className="font-medium">{drawCount ?? 0}</span>{t.resetBodyMid}<span className="font-medium">{t.resetBodyOne}</span>{t.resetBodyPost}
            </p>
            <p className="text-muted-foreground">
              {t.resetNote}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetDialogOpen(false)}>
              {t.cancel}
            </Button>
            <Button onClick={() => void handleResetDrawCount()} disabled={resetting}>
              {resetting && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
              {t.doReset}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── 一括設定ダイアログ（単一 / 複数ランダム / OFF）─── */}
      <Dialog open={bulkDialogOpen} onOpenChange={setBulkDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.bulkTitle}</DialogTitle>
            <DialogDescription>
              {t.bulkDesc}
            </DialogDescription>
          </DialogHeader>

          {/* モード選択 */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setBulkMode('single')}
              className={`rounded-md border p-2 text-xs text-center ${
                bulkMode === 'single' ? 'border-primary bg-primary/10 font-medium' : 'border-muted'
              }`}
            >
              <Save className="h-4 w-4 mx-auto mb-1" />
              {t.modeSingle}
            </button>
            <button
              type="button"
              onClick={() => setBulkMode('random')}
              className={`rounded-md border p-2 text-xs text-center ${
                bulkMode === 'random' ? 'border-primary bg-primary/10 font-medium' : 'border-muted'
              }`}
            >
              <Shuffle className="h-4 w-4 mx-auto mb-1" />
              {t.modeRandom}
            </button>
            <button
              type="button"
              onClick={() => setBulkMode('off')}
              className={`rounded-md border p-2 text-xs text-center ${
                bulkMode === 'off' ? 'border-primary bg-primary/10 font-medium' : 'border-muted'
              }`}
            >
              <PowerOff className="h-4 w-4 mx-auto mb-1" />
              {t.modeOff}
            </button>
          </div>

          {bulkMode === 'off' ? (
            <div className="space-y-2 text-sm">
              <p>{t.offBodyPre}<strong>{t.offBodyStrong}</strong>{t.offBodyPost}</p>
              <p className="text-muted-foreground">
                {t.offBody2}
              </p>
              {!deviceId && (
                <p className="text-destructive">{t.offUnavailable}</p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>{t.startLabel} {t.rangeHint(MAX_DRAW_ORDER)}</Label>
                  <Input
                    type="number"
                    min={1}
                    max={MAX_DRAW_ORDER}
                    value={bulkStart}
                    onChange={(e) => setBulkStart(e.target.value)}
                  />
                </div>
                <div>
                  <Label>{t.endLabel} {t.rangeHint(MAX_DRAW_ORDER)}</Label>
                  <Input
                    type="number"
                    min={1}
                    max={MAX_DRAW_ORDER}
                    value={bulkEnd}
                    onChange={(e) => setBulkEnd(e.target.value)}
                  />
                </div>
              </div>

              {bulkMode === 'single' ? (
                <div>
                  <Label>{t.applyEffect}</Label>
                  <Select value={bulkEffectPackId} onValueChange={setBulkEffectPackId}>
                    <SelectTrigger>
                      <SelectValue placeholder={t.selectEffectPlaceholder} />
                    </SelectTrigger>
                    <SelectContent>
                      {mp4Packs.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div>
                  <Label>{t.randomEffectsLabel}</Label>
                  <div className="mt-1 border rounded-md max-h-52 overflow-y-auto divide-y">
                    {mp4Packs.map((p) => (
                      <label
                        key={p.id}
                        className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-muted/40"
                      >
                        <input
                          type="checkbox"
                          checked={bulkPackIds.includes(p.id)}
                          onChange={() => toggleBulkPack(p.id)}
                        />
                        <span>{p.name}</span>
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t.selectedCountHint(bulkPackIds.length, bulkStart, bulkEnd)}
                  </p>
                </div>
              )}

              {deviceId && effectEnabled === false && (
                <p className="text-sm text-destructive">{t.willTurnOn}</p>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={bulkReplaceAll}
                  onChange={(e) => setBulkReplaceAll(e.target.checked)}
                />
                <span>{t.replaceAllLabel}</span>
              </label>
              <div className="text-xs text-muted-foreground">
                {t.previewText(bulkStart, bulkEnd, rangeCount)}
                {bulkMode === 'random' ? t.previewRandom : ''}
                {bulkReplaceAll && t.previewReplaceAll}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkDialogOpen(false)} disabled={bulkSaving}>
              {t.cancel}
            </Button>
            <Button
              onClick={handleBulkSave}
              disabled={
                bulkSaving ||
                (bulkMode === 'single' && !bulkEffectPackId) ||
                (bulkMode === 'random' && bulkPackIds.length < 1) ||
                (bulkMode === 'off' && !deviceId)
              }
              variant={bulkMode === 'off' ? 'destructive' : 'default'}
            >
              {bulkSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span className="ml-2">{bulkMode === 'off' ? t.offApply : t.apply}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
