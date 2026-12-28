'use client';

import { AppShell } from '@/components/layout/app-shell';
import { LoadFailed } from '@/components/domain/load-failed';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { useState, useEffect, useCallback, useRef } from 'react';
import type { ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';

/** S238: サーバーが返した理由をそのまま画面に出す（失敗が握りつぶされないように） */
function apiMessage(e: unknown, fallback: string): string {
  if (e instanceof ApiError) return e.problem.detail || e.problem.title || fallback;
  return e instanceof Error && e.message ? e.message : fallback;
}
import { AlertTriangle, ChevronDown, Loader2, Package, Play, Plus, PowerOff, Save, Search, Shuffle, PartyPopper, Volume2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCurrentUser } from '@/lib/use-current-user';
import VideoWallPreviewModal from '@/components/videowall/VideoWallPreviewModal';
import { usePageT } from '@/i18n/usePageT';
import { deviceGroupsDict } from '@/i18n/ns/deviceGroups';
import { GroupPayDone } from './GroupPayDone';
import { GroupScreenExtras } from './GroupScreenExtras';
import { MachinePicker } from './MachinePicker';
import { tr } from '@/i18n/tr';

type GroupMember = { device_id: string; is_master: boolean };

type DeviceGroup = {
  id: string;
  customer_id?: string;
  name: string;
  parent_id: string | null;
  linked: boolean;
  effect_enabled_default: boolean;
  rest_program_id?: string | null;  // S145: グループ別箸休め（lv1_superのみ設定可）
  device_count: number;
  child_group_count: number;
  members: GroupMember[];
  created_at?: string;
};

type DeviceLite = {
  id: string; name?: string; status?: string; customer_id?: string; current_program_id?: string | null; current_program_name?: string | null; volume?: number;
  effect_on?: boolean; effect_names?: string[] | null; effect_name?: string | null;  // S416: 台の一覧が返す演出の名前
  qr_enabled?: boolean;  // S425b
};
type EffectPackLite = { id: string; name: string; effect_type?: string; is_active?: boolean };
type CustomerLite = { id: string; name?: string };  // ★uiGrp: 顧客ごとに束ねる見出し名の解決用
type VwAssetLite = { id: string; name: string; type?: string; url?: string | null };
type VwTile = { id: string; row: number; col: number; position_index: number; tile_asset_id?: string | null; device_id?: string | null; tile_asset_url?: string | null };
type VideoWall = { id: string; name: string; rows: number; cols: number; bezel?: boolean; bezel_px: number; status: string; source_asset_id?: string | null; tiles: VwTile[] };
// S289: ベゼル補正の固定値（実機: 横27cm×縦33cm、隙間 横15cm/縦35cm、タイル1024×1280）
const BEZEL_X_PX = Math.round(15 / 27 * 1024);  // ≒569
const BEZEL_Y_PX = Math.round(35 / 33 * 1280);  // ≒1358
type ProgramLite = { id: string; name: string; scene_previews?: { thumbnail_url: string | null }[]; published?: boolean; has_media?: boolean; processing?: boolean };  // S145: 箸休めセレクタ用
// ★S272: 流せない映像（作成中・中身が空・準備中）は箸休めに選べないようにする
const unplayable = (p: ProgramLite): string | null =>
  p.published === false ? tr('作成中') : p.has_media === false ? tr('映像が入っていません') : p.processing ? tr('準備中') : null;

const COLS = 'grid items-center gap-x-5 xl:grid-cols-[minmax(0,1.5fr)_110px_110px_90px_minmax(0,1fr)]';
// 行の右端（ボタンと開くしるし）の幅。見出しと列をそろえる
const TAIL = (edit: boolean, wall: boolean) => cn('shrink-0', edit ? 'xl:w-[96px]' : wall ? 'xl:w-[162px]' : 'xl:w-[18px]');

export default function DeviceGroupsPage() {
  const t = usePageT(deviceGroupsDict);
  const [deviceGroups, setDeviceGroups] = useState<DeviceGroup[]>([]);
  const [devices, setDevices] = useState<DeviceLite[]>([]);
  const [programs, setPrograms] = useState<ProgramLite[]>([]);  // S145: 箸休めセレクタ用
  const [customers, setCustomers] = useState<CustomerLite[]>([]);  // ★uiGrp: 顧客名で束ねる
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<DeviceGroup | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');
  const [failed, setFailed] = useState(false);
  const [custFilter, setCustFilter] = useState('all');
  const [deleting, setDeleting] = useState<DeviceGroup | null>(null);
  // S414: グループの音量をまとめて変えられるのは、1台ずつ変えられる人（担当者以上）と同じ
  const me = useCurrentUser();
  const canVolume = me.ready && (me.role === 'lv1_super' || me.role === 'lv2_admin' || me.role === 'lv3_operator');
  const storeLimited = Boolean(me.user?.store_id) && me.role !== 'lv1_super';  // 運営は店舗で絞られない
  // S416: 演出の ON/OFF を変えられるのは、1台ずつのときと同じく管理者以上
  const canEffectOff = me.ready && (me.role === 'lv1_super' || me.role === 'lv2_admin');
  const isSuper = me.role === 'lv1_super';

  // 続けて変えたとき、先に頼んだ取り直しの返事が後から届いても、新しい表示を古い値で上書きしない
  const volumeSeq = useRef(0);
  const applyGroupVolume = useCallback(async (ids: string[], volume: number) => {
    const seq = ++volumeSeq.current;
    const changed = new Set(ids);
    setDevices((prev) => prev.map((d) => (changed.has(d.id) ? { ...d, volume } : d)));
    try {
      const res = await api.get<{ items?: DeviceLite[] } | DeviceLite[]>('/devices?limit=200');
      if (seq !== volumeSeq.current) return;
      setDevices(Array.isArray(res) ? res : (res.items ?? []));
    } catch {
      // 取り直せなくても、変えた音量はもう画面に出ている
    }
  }, []);

  // S424: 台ごとの在庫（グループの「在庫」の行に出す）。取れなければ行の数字だけ出さない
  const [stocks, setStocks] = useState<Record<string, StockLite>>({});
  const reloadStocks = useCallback(async () => {
    try {
      const res = await api.get<StockLite[]>('/gacha/machines');
      const m: Record<string, StockLite> = {};
      for (const r of res ?? []) m[r.device_id] = r;
      setStocks(m);
    } catch {
      // 取り直せなくても、結果の文は出ている
    }
  }, []);

  // S425b: 台ごとの「決済が終わった画面」を出すか（グループの行に出す）。取れなければ数だけ出さない
  const [payDoneOn, setPayDoneOn] = useState<Record<string, boolean> | null>(null);
  const reloadPayDone = useCallback(async () => {
    try {
      const res = await api.get<{ device_id: string; enabled: boolean }[]>('/pay-done/summary');
      const m: Record<string, boolean> = {};
      for (const r of res ?? []) m[r.device_id] = r.enabled;
      setPayDoneOn(m);
    } catch {
      // 取り直せなくても、結果の文は出ている
    }
  }, []);
  const canPayDoneCustomer = me.ready && (me.role === 'lv1_super' || me.role === 'lv2_admin');

  // S426: 台の画面の「残りの数」「QR」を出しているか（グループの行に出す）。P&P のグループには行を出さない
  const [screenOn, setScreenOn] = useState<Record<string, { remain: boolean; card: boolean }> | null>(null);
  const [screenExcluded, setScreenExcluded] = useState<string[] | null>(null);
  const reloadScreen = useCallback(async () => {
    try {
      const res = await api.get<{ device_id: string; remain_on: boolean; card_on: boolean }[]>('/screen-extras/summary');
      const m: Record<string, { remain: boolean; card: boolean }> = {};
      for (const r of res ?? []) m[r.device_id] = { remain: r.remain_on, card: r.card_on };
      setScreenOn(m);
    } catch {
      // 取り直せなくても、結果の文は出ている
    }
  }, []);

  // S416: 演出を変えた後、台の一覧（演出の名前）を取り直す
  const reloadDevices = useCallback(async () => {
    const seq = ++volumeSeq.current;  // 音量の取り直しと同じ番号（後から届いた古い返事で上書きしない）
    try {
      const res = await api.get<{ items?: DeviceLite[] } | DeviceLite[]>('/devices?limit=200');
      if (seq !== volumeSeq.current) return;
      setDevices(Array.isArray(res) ? res : (res.items ?? []));
    } catch {
      // 取り直せなくても、結果の文は出ている
    }
  }, []);

  const reload = useCallback(async () => {
    const res = await api.get<{ items?: DeviceGroup[] } | DeviceGroup[]>('/device-groups?limit=200');
    const arr = Array.isArray(res) ? res : (res.items ?? []);
    setDeviceGroups(arr.map((g) => ({ ...g, members: g.members ?? [] })));
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [groupsRes, devRes, progRes, custRes] = await Promise.all([
          api.get<{ items?: DeviceGroup[] } | DeviceGroup[]>('/device-groups?limit=200'),
          api.get<{ items?: DeviceLite[] } | DeviceLite[]>('/devices?limit=200'),
          api.get<{ items?: ProgramLite[] } | ProgramLite[]>('/programs?limit=500'),  // S145
          api.get<{ items?: CustomerLite[] } | CustomerLite[]>('/customers?limit=200').catch(() => []),  // ★uiGrp
        ]);
        if (cancelled) return;
        const groups = Array.isArray(groupsRes) ? groupsRes : (groupsRes.items ?? []);
        const devs = Array.isArray(devRes) ? devRes : (devRes.items ?? []);
        const progs = Array.isArray(progRes) ? progRes : (progRes.items ?? []);  // S145
        const custs = Array.isArray(custRes) ? custRes : (custRes.items ?? []);  // ★uiGrp
        setDeviceGroups(groups.map((g) => ({ ...g, members: g.members ?? [] })));
        setDevices(devs);
        setPrograms(progs);  // S145
        setCustomers(custs);  // ★uiGrp
        void reloadStocks();  // S424
        void reloadPayDone();  // S425b
        void reloadScreen();  // S426
        void api.get<{ excluded_customers: string[] }>('/screen-extras/config')
          .then((c) => { if (!cancelled) setScreenExcluded(c.excluded_customers ?? []); })
          .catch(() => undefined);  // 読めないときは行を出さない
      } catch (e) {
        console.error('[device-groups] fetch failed:', e);
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [reloadStocks, reloadPayDone, reloadScreen]);

  if (loading) {
    return (
      <AppShell title={t.title} breadcrumb={[t.home, t.groups]}>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </AppShell>
    );
  }

  if (failed) return <AppShell title={t.title}><LoadFailed /></AppShell>;

  const roots = deviceGroups.filter((g) => g.parent_id === null);
  const childrenOf = (id: string) => deviceGroups.filter((g) => g.parent_id === id);

  // 新しく作ったグループが上、いちばん古いグループが下
  const custName = (id?: string) => customers.find((c) => c.id === id)?.name ?? t.custUnset;
  roots.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
  // 顧客が1件だけ（顧客アカウントでの閲覧など）のときは、顧客の名前も絞り込みも出さない
  const custIds = Array.from(new Set(roots.map((r) => r.customer_id ?? '')));
  const manyCustomers = custIds.length > 1;
  const word = search.trim().toLowerCase();
  const hit = (g: DeviceGroup): boolean =>
    g.name.toLowerCase().includes(word)
    || g.members.some((m) => (devices.find((d) => d.id === m.device_id)?.name ?? '').toLowerCase() === word)
    || childrenOf(g.id).some(hit);
  const shownRoots = roots.filter((g) => (custFilter === 'all' || (g.customer_id ?? '') === custFilter) && (!word || hit(g)));

  // S262r: 同じマシンが2つ以上のグループに入っていないか（表示のみ・取得済みデータから計算）
  const groupsByDevice = new Map<string, DeviceGroup[]>();
  for (const g of deviceGroups) {
    for (const m of g.members) {
      if (!groupsByDevice.has(m.device_id)) groupsByDevice.set(m.device_id, []);
      groupsByDevice.get(m.device_id)!.push(g);
    }
  }
  const dupEntries = Array.from(groupsByDevice.entries()).filter(([, gs]) => gs.length >= 2);
  const dupIds = new Set(dupEntries.map(([id]) => id));

  return (
    <AppShell
      title={t.title}
      breadcrumb={[t.home, t.groups]}
      actions={canEffectOff && <Button className="max-sm:h-10 max-sm:px-3" onClick={() => setCreating(true)}><Plus /><span className="max-[359px]:sr-only">{t.newGroup}</span></Button>}
    >
      <div className="flex flex-col gap-4">
        {(roots.length > 5 || manyCustomers) && (
          <div className="flex flex-wrap gap-2.5">
            <div className="relative w-full sm:w-[260px]">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t.searchPh} aria-label={t.searchPh} className="pl-9" />
            </div>
            {manyCustomers && (
              <Select value={custFilter} onValueChange={setCustFilter}>
                <SelectTrigger className="w-full sm:w-[200px]" aria-label={t.allCustomers}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t.allCustomers}</SelectItem>
                  {custIds.filter(Boolean).map((id) => <SelectItem key={id} value={id}>{custName(id)}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>
        )}

        {dupEntries.length > 0 && (
          <section role="alert" className="flex flex-col gap-3 rounded-card border bg-card p-5 sm:px-6">
            <p className="text-sm font-bold leading-relaxed text-warn">{t.dupTitle}</p>
            <ul className="flex flex-col gap-2">
              {dupEntries.map(([did, gs]) => {
                const dname = devices.find((d) => d.id === did)?.name ?? did;
                return (
                  <li key={did} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="font-bold">
                      {dname}：{gs.map((g) => g.name).join('／')}
                      {manyCustomers && gs[0]?.customer_id ? `（${custName(gs[0].customer_id)}）` : ''}
                    </span>
                    {canEffectOff && gs.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setEditing(g)}
                        className="text-[13px] font-bold text-foreground underline underline-offset-4 hover:text-primary"
                      >
                        {t.dupEdit(g.name)}
                      </button>
                    ))}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {roots.length === 0 && (
          <div className="rounded-card border bg-card px-6 py-10 text-center text-sm text-muted-foreground">
            {t.noGroups}
            {/* S422: グループが無くても、マシンごとに演出を変えられる入口（お客様の管理者・担当者） */}
            {(me.role === 'lv2_admin' || me.role === 'lv3_operator') && (
              <div className="mt-3.5">
                <Link href="/choose-machine?tab=effects" className="text-sm font-bold text-foreground hover:text-primary">{t.effectByMachine}</Link>
              </div>
            )}
          </div>
        )}
        {roots.length > 0 && shownRoots.length === 0 && (
          <div className="rounded-card border bg-card px-6 py-10 text-center text-sm text-muted-foreground">{t.noMatch}</div>
        )}
        {shownRoots.length > 0 && (
          <div>
            <div aria-hidden="true" className="hidden h-10 items-center gap-5 border-b border-input px-4 text-[13px] text-muted-foreground xl:flex">
              <span className={cn('min-w-0 flex-1', COLS)}><span>{t.title}</span><span>{t.colMachines}</span><span>{t.colPlay}</span><span>{t.volume}</span><span>{t.effect}</span></span>
              <span className={TAIL(canEffectOff, canVolume)} />
            </div>
          <ul className="max-xl:border-t">
            {shownRoots.map((root) => (
                <GroupNode
                  key={root.id}
                  group={root}
                  childrenList={childrenOf(root.id)}
                  depth={0}
                  allGroups={deviceGroups}
                  canEdit={canEffectOff}
                  canWall={canVolume}
                  onEdit={setEditing}
                  onDelete={setDeleting}
                  devices={devices}
                  programs={programs}
                  dupIds={dupIds}
                  canVolume={canVolume}
                  storeLimited={storeLimited}
                  onVolumeChanged={applyGroupVolume}
                  canEffectOff={canEffectOff}
                  isSuper={isSuper}
                  onEffectsChanged={reloadDevices}
                  stocks={stocks}
                  onStockChanged={reloadStocks}
                  payDoneOn={payDoneOn}
                  canPayDoneCustomer={canPayDoneCustomer}
                  onPayDoneChanged={reloadPayDone}
                  screenOn={screenOn}
                  screenExcluded={screenExcluded}
                  onScreenChanged={reloadScreen}
                  custName={manyCustomers ? custName(root.customer_id) : null}
                  startOpen={roots.length <= 2}
                />
            ))}
          </ul>
          </div>
        )}
      </div>

      {editing && (
        <EditGroupDialog
          group={editing}
          wallOnly={!canEffectOff}
          devices={devices}
          customers={customers}
          programs={programs}
          onClose={() => setEditing(null)}
          onSaved={async () => { await reload(); setEditing(null); }}
        />
      )}
      {creating && (
        <CreateGroupDialog
          devices={devices}
          customers={customers}
          onClose={() => setCreating(false)}
          onSaved={async () => { await reload(); setCreating(false); }}
        />
      )}
      {deleting && (
        <DeleteGroupDialog
          group={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={async () => { await reload(); setDeleting(null); }}
        />
      )}
    </AppShell>
  );
}

function GroupNode({
  group, childrenList, depth, allGroups, canEdit, canWall, onEdit, onDelete, devices, programs, dupIds, canVolume, storeLimited, onVolumeChanged,
  canEffectOff, isSuper, onEffectsChanged, stocks, onStockChanged, payDoneOn, canPayDoneCustomer, onPayDoneChanged,
  screenOn, screenExcluded, onScreenChanged, custName, startOpen,
}: {
  custName: string | null;
  startOpen: boolean;
  group: DeviceGroup;
  childrenList: DeviceGroup[];
  depth: number;
  allGroups: DeviceGroup[];
  canEdit: boolean;
  canWall: boolean;
  onEdit: (g: DeviceGroup) => void;
  onDelete: (g: DeviceGroup) => void;
  devices: DeviceLite[];
  programs: ProgramLite[];
  dupIds: Set<string>;
  canVolume: boolean;
  storeLimited: boolean;
  onVolumeChanged: (ids: string[], volume: number) => Promise<void>;
  canEffectOff: boolean;
  isSuper: boolean;
  onEffectsChanged: () => Promise<void>;
  stocks: Record<string, StockLite>;
  onStockChanged: () => Promise<void>;
  payDoneOn: Record<string, boolean> | null;
  canPayDoneCustomer: boolean;
  onPayDoneChanged: () => Promise<void>;
  screenOn: Record<string, { remain: boolean; card: boolean }> | null;
  screenExcluded: string[] | null;
  onScreenChanged: () => Promise<void>;
}) {
  const t = usePageT(deviceGroupsDict);
  // S145: メンバー端末の状態表示。restProgram名解決（NULL=既定の箸休め）。
  const restName = group.rest_program_id
    ? (programs.find((p) => p.id === group.rest_program_id)?.name ?? group.rest_program_id)
    : t.defaultRest;
  const memberDevices = group.members.map((m) => ({
    m,
    d: devices.find((x) => x.id === m.device_id),
  }));
  const onlineCount = memberDevices.filter(({ d }) => d?.status === 'online').length;
  const offlineCount = memberDevices.length - onlineCount;
  const [open, setOpen] = useState(startOpen);
  // 台が多いグループは、最初の8台だけ出す
  const FIRST_ROW = 8;
  const [expanded, setExpanded] = useState(memberDevices.length <= 12);
  const shown = expanded ? memberDevices : memberDevices.slice(0, FIRST_ROW);
  const masterEntry = memberDevices.find(({ m }) => m.is_master);
  const masterName = masterEntry ? (masterEntry.d?.name ?? masterEntry.m.device_id) : null;
  const vols = memberDevices.map(({ d }) => d?.volume).filter((v): v is number => typeof v === 'number');
  const volText = vols.length === 0 ? '—' : Math.min(...vols) === Math.max(...vols) ? String(vols[0]) : t.volRange(Math.min(...vols), Math.max(...vols));
  const effs = Array.from(new Set(memberDevices.filter(({ d }) => d).map(({ d }) => effectLabel(d as DeviceLite, t))));
  const effText = effs.length === 0 ? '—' : effs.length === 1 ? effs[0] : t.effMixed;
  const thumbOf = (d?: DeviceLite) =>
    programs.find((p) => p.id === d?.current_program_id)?.scene_previews?.find((x) => x.thumbnail_url)?.thumbnail_url ?? null;
  const restLabel = group.rest_program_id ? restName : t.restNone;
  // S414: 店舗が限られた人は、その店舗の台（台の一覧に出ている台）だけが変わる。
  //   それ以外の人はグループの全台が変わる（台の一覧は200台までなので、一覧に無い台も数える）。
  const volumeIds = memberDevices.filter(({ d }) => d).map(({ m }) => m.device_id);
  const volumeCount = storeLimited ? volumeIds.length : memberDevices.length;
  // S425b: キャッシュレス決済を受け付けている台だけが「決済が終わった画面」の対象
  const qrIds = memberDevices.filter(({ d }) => d?.qr_enabled).map(({ m }) => m.device_id);
  const payDoneCount = payDoneOn ? qrIds.filter((id) => payDoneOn[id]).length : null;
  const payDoneSample = payDoneOn
    ? (qrIds.find((id) => payDoneOn[id]) ?? qrIds.find((id) => id in payDoneOn) ?? null)
    : (qrIds[0] ?? null);
  // S426: 台の画面の残りの数・QR（P&P のグループでは行を出さない）
  const screenRows = screenExcluded !== null && !screenExcluded.includes(group.customer_id ?? '');
  const screenIds = storeLimited ? volumeIds : memberDevices.map(({ m }) => m.device_id);
  const remainOnCount = screenOn ? screenIds.filter((id) => screenOn[id]?.remain).length : null;
  const cardOnCount = screenOn ? screenIds.filter((id) => screenOn[id]?.card).length : null;

  return (
    <li className={cn(depth === 0 && 'border-b', depth === 0 && open && '-mt-px border-y-2 border-foreground bg-secondary max-sm:-mx-5')}>
      <div className={cn('relative flex items-center gap-3 py-3.5 transition-colors sm:gap-5 sm:px-4', depth > 0 && 'max-sm:pr-0', open ? depth === 0 ? 'max-sm:px-5' : '' : 'hover:bg-accent/60')}>
        <button type="button" aria-expanded={open} aria-label={group.name} onClick={() => setOpen((v) => !v)} className="absolute inset-0 focus-visible:outline-offset-[-2px]" />
        <div className={cn('min-w-0 flex-1 gap-y-1', COLS)}>
          <div className="min-w-0">
            <h3 className="text-[15px] font-bold leading-snug [overflow-wrap:anywhere]">{group.name}</h3>
            {(custName || childrenList.length > 0) && (
              <p className="text-[13px] text-muted-foreground">{[custName, childrenList.length > 0 ? t.subGroups(childrenList.length) : null].filter(Boolean).join(' ・ ')}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm xl:contents">
            <span className="flex items-center gap-2 whitespace-nowrap tabular-nums">
              <span className={`h-2 w-2 shrink-0 rounded-full ${memberDevices.length === 0 ? 'bg-muted-foreground/40' : offlineCount === 0 ? 'bg-ok' : 'border-2 border-destructive'}`} aria-hidden="true" />
              <span><b className={offlineCount > 0 ? 'text-destructive' : ''}>{onlineCount.toLocaleString('ja-JP')}</b> / {t.unitCount(memberDevices.length)}</span>
              <span className="sr-only">{t.statusLine(onlineCount, offlineCount)}</span>
            </span>
            <span className={group.linked ? '' : 'text-muted-foreground'}>{group.linked ? t.playTogether : t.playApart}</span>
            <span className="whitespace-nowrap max-sm:hidden"><span className="mr-1.5 text-muted-foreground xl:sr-only">{t.volume}</span>{volText}</span>
            <span className="min-w-0 truncate max-sm:hidden"><span className="mr-1.5 text-muted-foreground xl:sr-only">{t.effect}</span>{effText}</span>
          </div>
        </div>
        <div className={cn('flex items-center justify-end gap-3 sm:gap-5', TAIL(canEdit, canWall))}>
        {canEdit && <Button variant="outline" size="sm" className="relative bg-card" onClick={() => onEdit(group)}>{t.edit}</Button>}
        {!canEdit && canWall && <Button variant="outline" size="sm" className="relative bg-card" onClick={() => onEdit(group)}>{tr('ビデオウォール')}</Button>}
        <ChevronDown className={`h-[18px] w-[18px] shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </div>
      </div>

      {open && (
      <div className={cn('pb-5 sm:px-4', depth === 0 && 'max-sm:px-5')}>
        <ul className="border-t">
          {shown.map(({ m, d }) => {
            const online = d?.status === 'online';
            const src = thumbOf(d);
            return (
              <li key={m.device_id} className="border-b">
                <Link href={`/devices/${encodeURIComponent(m.device_id)}`} className="group flex min-h-[56px] items-center gap-3 py-2 text-sm sm:gap-5">
                  <span className={cn('min-w-0 flex-1 gap-y-0.5 max-xl:grid-cols-[minmax(0,1fr)_auto]', COLS)}>
                    <span className="flex min-w-0 items-center gap-3 max-xl:row-span-2 sm:pl-6">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {src ? <img src={src} alt="" loading="lazy" className="h-9 w-6 shrink-0 rounded-[4px] object-cover" /> : <span className="h-9 w-6 shrink-0 rounded-[4px] bg-foreground/10" />}
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-baseline gap-x-2.5">
                          <b className="[overflow-wrap:anywhere] group-hover:underline">{d?.name ?? t.unknownMachine}</b>
                          {m.is_master && <span className="text-xs text-muted-foreground">{t.master}</span>}
                        </span>
                        <span className="line-clamp-2 text-[13px] text-muted-foreground [overflow-wrap:anywhere] xl:hidden">{d?.current_program_name ?? '—'}</span>
                        {dupIds.has(m.device_id) && <span className="block text-xs font-bold text-warn">{t.inManyGroups}</span>}
                      </span>
                    </span>
                    <span className={cn('flex items-center gap-2 whitespace-nowrap max-xl:justify-end', !online && 'font-bold text-destructive')}>
                      <span className={`h-2 w-2 shrink-0 rounded-full ${online ? 'bg-ok' : 'border-2 border-destructive'}`} aria-hidden="true" />
                      {online ? t.online : t.offline}
                    </span>
                    <span className="min-w-0 truncate max-xl:hidden" title={d?.current_program_name ?? undefined}>{d?.current_program_name ?? '—'}</span>
                    <span className="tabular-nums max-xl:hidden"><span className="sr-only">{t.volume} </span>{typeof d?.volume === 'number' ? d.volume : '—'}</span>
                    <span className="min-w-0 truncate max-xl:hidden"><span className="sr-only">{t.effect} </span>{d ? effectLabel(d, t) : '—'}</span>
                    {d && <span className="col-start-2 max-w-[46vw] truncate text-right text-[13px] text-muted-foreground xl:hidden">{typeof d.volume === 'number' && <>{t.volTile(d.volume)}　</>}{t.effTile(effectLabel(d, t))}</span>}
                  </span>
                  <span className={cn('hidden xl:block', TAIL(canEdit, canWall))} />
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center gap-x-7">
          {memberDevices.length > 12 && (
            <button type="button" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} className="min-h-[44px] text-[13px] font-bold underline-offset-4 hover:underline">
              {expanded ? t.showLess : t.showAll(memberDevices.length)}
            </button>
          )}
          {canEdit && (
            <button type="button" onClick={() => onEdit(group)} className="inline-flex min-h-[44px] items-center gap-1.5 text-[13px] font-bold underline-offset-4 hover:underline">
              <Plus className="h-4 w-4" />{t.addMachines}
            </button>
          )}
        </div>

        <div className="grid items-start gap-x-14 border-b lg:grid-cols-2">
        <div>
        {canVolume && volumeCount > 0 && (
          <GroupVolume
            groupId={group.id}
            groupName={group.name}
            volumes={memberDevices.map(({ d }) => d?.volume).filter((v): v is number => typeof v === 'number')}
            count={volumeCount}
            onChanged={(v) => onVolumeChanged(volumeIds, v)}
          />
        )}

        {canVolume && volumeCount > 0 && (
          <GroupEffects
            groupId={group.id}
            groupName={group.name}
            customerId={group.customer_id}
            labels={memberDevices.filter(({ d }) => d).map(({ d }) => effectLabel(d as DeviceLite, t))}
            count={volumeCount}
            canOff={canEffectOff}
            isSuper={isSuper}
            onChanged={onEffectsChanged}
          />
        )}

        {canVolume && volumeCount > 0 && (
          <GroupStock
            groupId={group.id}
            groupName={group.name}
            stocks={memberDevices.map(({ m }) => stocks[m.device_id]).filter((x): x is StockLite => Boolean(x))}
            count={volumeCount}
            onChanged={onStockChanged}
          />
        )}

        </div>
        <div>
        {canVolume && qrIds.length > 0 && (
          <GroupPayDone
            groupId={group.id}
            groupName={group.name}
            qrCount={qrIds.length}
            onCount={payDoneCount}
            sampleDeviceId={payDoneSample}
            canCustomer={canPayDoneCustomer}
            onChanged={onPayDoneChanged}
          />
        )}

        {canVolume && volumeCount > 0 && screenRows && (
          <GroupScreenExtras
            part="remain"
            groupId={group.id}
            groupName={group.name}
            count={screenIds.length}
            onCount={remainOnCount}
            canCustomer={canPayDoneCustomer}
            onChanged={onScreenChanged}
          />
        )}

        {canVolume && volumeCount > 0 && screenRows && (
          <GroupScreenExtras
            part="card"
            groupId={group.id}
            groupName={group.name}
            count={screenIds.length}
            onCount={cardOnCount}
            canCustomer={canPayDoneCustomer}
            onChanged={onScreenChanged}
          />
        )}

        </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
          <p className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
            {group.linked && masterName && <span><span className="mr-2 text-muted-foreground">{t.masterMachine}</span>{masterName}</span>}
            <span><span className="mr-2 text-muted-foreground">{t.restVideo}</span>{restLabel}</span>
          </p>
          {canEdit && (
            <button type="button" onClick={() => onDelete(group)} className="min-h-[44px] text-[13px] text-muted-foreground hover:text-destructive">{t.deleteTitle}</button>
          )}
        </div>
      </div>
      )}

      {/* 子グループ：左罫線で入れ子を表現 */}
      {childrenList.length > 0 && (
        <ul className="ml-4 divide-y border-l border-t pl-3 sm:ml-8 sm:pl-0">
          {childrenList.map((c) => (
            <GroupNode
              key={c.id}
              group={c}
              childrenList={allGroups.filter((x) => x.parent_id === c.id)}
              depth={depth + 1}
              allGroups={allGroups}
              canEdit={canEdit}
              canWall={canWall}
              onEdit={onEdit}
              onDelete={onDelete}
              devices={devices}
              programs={programs}
              dupIds={dupIds}
              canVolume={canVolume}
              storeLimited={storeLimited}
              onVolumeChanged={onVolumeChanged}
              canEffectOff={canEffectOff}
              isSuper={isSuper}
              onEffectsChanged={onEffectsChanged}
              stocks={stocks}
              onStockChanged={onStockChanged}
              payDoneOn={payDoneOn}
              canPayDoneCustomer={canPayDoneCustomer}
              onPayDoneChanged={onPayDoneChanged}
              screenOn={screenOn}
              screenExcluded={screenExcluded}
              onScreenChanged={onScreenChanged}
              custName={null}
              startOpen={false}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

// S414: グループに入っている台の音量をまとめて変える。変える前に一度だけ確かめる。
function GroupVolume({
  groupId, groupName, volumes, count, onChanged,
}: {
  groupId: string;
  groupName: string;
  volumes: number[];
  count: number;
  onChanged: (volume: number) => Promise<void>;
}) {
  const t = usePageT(deviceGroupsDict);
  // 一覧に出ている台が無いとき（運営で台が多い場合）は、最後に変えた音量を出す
  const [lastSet, setLastSet] = useState<number | null>(null);
  const lo = volumes.length ? Math.min(...volumes) : lastSet;
  const hi = volumes.length ? Math.max(...volumes) : lastSet;
  const same = lo !== null && lo === hi;
  const base = lo === null || hi === null ? 50 : Math.round((lo + hi) / 2);
  const [local, setLocal] = useState(base);
  const [dragging, setDragging] = useState(false);
  const [target, setTarget] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<{ total: number; offline: number; volume: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!dragging && target === null) setLocal(base);
  }, [base, dragging, target]);

  const ask = (v: number) => {
    setDragging(false);
    setError(null);
    setTarget(v);
  };
  const release = () => {
    if (!dragging) return;
    ask(local);
  };
  const dropDrag = () => {
    if (!dragging) return;
    setDragging(false);
    setLocal(base);
  };
  const cancel = () => {
    setTarget(null);
    setLocal(base);
  };
  const apply = async () => {
    if (target === null) return;
    setSaving(true);
    setError(null);
    try {
      const r = await api.post<{ volume: number; total: number; online: number; offline: number }>(
        `/device-groups/${encodeURIComponent(groupId)}/volume`, { volume: target },
      );
      setDone({ total: r.total, offline: r.offline, volume: r.volume });
      setLastSet(r.volume);
      setLocal(r.volume);
      // 台の音量を先に書き換えてから確認を閉じる（閉じた瞬間に前の数字へ戻らないように）
      void onChanged(r.volume).catch(() => undefined);
      setTarget(null);
    } catch (e) {
      setError(apiMessage(e, t.volFailed));
      setTarget(null);
      setLocal(base);
    } finally {
      setSaving(false);
    }
  };

  const shown = dragging || target !== null ? String(target ?? local) : same ? String(lo) : lo !== null ? t.volRange(lo, hi as number) : '';

  return (
    <div className="border-t">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 min-h-[64px] py-3 max-sm:gap-x-3">
        <span className="flex min-w-[96px] items-center gap-2.5 text-[13px] font-bold text-foreground">
          <Volume2 className="h-[18px] w-[18px] text-muted-foreground" aria-hidden="true" />
          {t.volume}
        </span>
        <div className="order-last flex min-w-0 basis-full items-center gap-3 sm:order-none sm:flex-[1_1_140px]">
          <input
            type="range"
            min={0}
            max={100}
            value={target ?? local}
            disabled={saving}
            aria-label={t.volume}
            onChange={(e) => { setDragging(true); setDone(null); setLocal(Number(e.target.value)); }}
            onPointerUp={release}
            onTouchEnd={release}
            onMouseUp={release}
            onPointerCancel={dropDrag}
            onTouchCancel={dropDrag}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); release(); } }}
            onBlur={release}
            className="h-7 min-w-0 flex-1 cursor-pointer accent-foreground disabled:opacity-50"
          />
          <span className={`shrink-0 text-right tabular-nums ${same || dragging || target !== null ? 'min-w-[2.5rem] font-bold text-foreground' : 'text-sm text-muted-foreground'}`}>
            {shown}
          </span>
        </div>
        <div className="ml-auto flex gap-2 sm:ml-0">
          <Button variant="outline" size="sm" disabled={saving} onClick={() => { setDone(null); ask(0); }}>{t.volZero}</Button>
          <Button variant="outline" size="sm" disabled={saving} onClick={() => { setDone(null); ask(100); }}>{t.volMax}</Button>
        </div>
      </div>
      {(done || error) && (
        <div className="pb-3 text-[13px]" role="status">
          {error ? (
            <span className="text-destructive">{error}</span>
          ) : done ? (
            <>
              <span className="text-foreground">{t.volDone(done.total, done.volume)}</span>
              {done.offline > 0 && (
                <span className="block text-[13px] text-muted-foreground">{t.volDoneOffline(done.offline, done.volume)}</span>
              )}
            </>
          ) : null}
        </div>
      )}

      {target !== null && (
        <Dialog open onOpenChange={(o) => { if (!o && !saving) cancel(); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t.volConfirmTitle}</DialogTitle>
              <DialogDescription>{t.volConfirmBody(groupName, count, target)}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" disabled={saving} onClick={cancel}>{t.volCancel}</Button>
              <Button disabled={saving} onClick={() => void apply()}>
                {saving && <Loader2 className="animate-spin" />}
                {t.volApply}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// S424: 台ごとの在庫（/gacha/machines の1行）
type StockLite = { device_id: string; total_balls: number; remaining_balls: number; free_mode?: boolean };
type GroupStockResult = { total: number; changed: number; skipped: { name: string; reason: string }[] };

// S424: グループの台の在庫をまとめて「満タン（100個）」か「フリー」にする
function GroupStock({
  groupId, groupName, stocks, count, onChanged,
}: {
  groupId: string;
  groupName: string;
  stocks: StockLite[];
  count: number;
  onChanged: () => Promise<void>;
}) {
  const t = usePageT(deviceGroupsDict);
  const free = stocks.filter((s) => s.free_mode).length;
  const parts: string[] = [];
  const counted = stocks.filter((s) => !s.free_mode);
  if (counted.length > 0) {
    parts.push(t.stockLeft(counted.reduce((n, s) => n + s.remaining_balls, 0), counted.reduce((n, s) => n + s.total_balls, 0)));
  }
  if (free > 0) parts.push(t.stockFree(free));
  const [target, setTarget] = useState<'full' | 'free' | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<GroupStockResult & { mode: 'full' | 'free' } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apply = async () => {
    if (!target) return;
    setSaving(true);
    setError(null);
    try {
      const r = await api.post<GroupStockResult>(`/device-groups/${encodeURIComponent(groupId)}/stock`, { mode: target });
      setDone({ ...r, mode: target });
      void onChanged().catch(() => undefined);
      setTarget(null);
    } catch (e) {
      setError(apiMessage(e, t.stockFailed));
      setTarget(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border-t">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 min-h-[64px] py-3 max-sm:gap-x-3">
        <span className="flex min-w-[96px] items-center gap-2.5 text-[13px] font-bold text-foreground">
          <Package className="h-[18px] w-[18px] text-muted-foreground" aria-hidden="true" />
          {t.stock}
        </span>
        <span className="min-w-0 flex-[1_1_60px] text-[13px] text-foreground">
          {parts.length > 0 && (
            <>
              {parts[0]}
              {parts.length > 1 && <span className="ml-2.5 text-[13px] text-muted-foreground">{parts.slice(1).join(t.sep)}</span>}
            </>
          )}
        </span>
        <div className="ml-auto flex flex-wrap gap-2 sm:ml-0">
          <Button variant="outline" size="sm" disabled={saving} onClick={() => { setDone(null); setError(null); setTarget('full'); }}>{t.stockMakeFull}</Button>
          <Button variant="outline" size="sm" disabled={saving} onClick={() => { setDone(null); setError(null); setTarget('free'); }}>{t.stockMakeFree}</Button>
        </div>
      </div>
      {(done || error) && (
        <div className="pb-3 text-[13px]" role="status">
          {error ? (
            <span className="text-destructive">{error}</span>
          ) : done ? (
            <>
              {done.changed > 0 && (
                <span className="text-foreground">{done.mode === 'full' ? t.stockDoneFull(done.changed) : t.stockDoneFree(done.changed)}</span>
              )}
              {done.skipped.length > 0 && (
                <span className={done.changed > 0 ? 'block text-[13px] text-muted-foreground' : 'block text-foreground'}>{t.stockSkipped(done.skipped.map((x) => x.name).join(t.sep))}</span>
              )}
            </>
          ) : null}
        </div>
      )}

      {target !== null && (
        <Dialog open onOpenChange={(o) => { if (!o && !saving) setTarget(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{target === 'full' ? t.stockFullTitle : t.stockFreeTitle}</DialogTitle>
              <DialogDescription>{target === 'full' ? t.stockFullBody(groupName, count) : t.stockFreeBody(groupName, count)}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" disabled={saving} onClick={() => setTarget(null)}>{t.volCancel}</Button>
              <Button disabled={saving} onClick={() => void apply()}>
                {saving && <Loader2 className="animate-spin" />}
                {target === 'full' ? t.stockFullApply(count) : t.stockFreeApply(count)}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// S416: 台の一覧が返す演出の名前から、欄に出す言葉を決める（マシン一覧の「演出」列と同じ出どころ）
function effectLabel(d: DeviceLite, t: { effOff: string; effUnset: string; effMulti: string }): string {
  if (d.effect_on === false) return t.effOff;
  const names = d.effect_names ?? (d.effect_name ? [d.effect_name] : []);
  if (names.length === 0) return t.effUnset;
  if (names.length === 1) return names[0];
  return t.effMulti;
}

type GroupEffectsResult = {
  total: number;
  changed: number;
  skipped: { device_id: string; name: string; reason: 'no_settings' | 'shared' }[];
  left_off: number;
};

// S416: グループに入っている台の演出をまとめて変える。マシンの画面の「演出の一括設定」と同じ選び方。
function GroupEffects({
  groupId, groupName, customerId, labels, count, canOff, isSuper, onChanged,
}: {
  groupId: string;
  groupName: string;
  customerId?: string;
  labels: string[];
  count: number;
  canOff: boolean;
  isSuper: boolean;
  onChanged: () => Promise<void>;
}) {
  const t = usePageT(deviceGroupsDict);
  const uniq = Array.from(new Set(labels));
  const current = uniq.length === 1 ? uniq[0] : uniq.length > 1 ? t.effMixed : '';
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'edit' | 'confirm'>('edit');
  const [mode, setMode] = useState<'single' | 'random' | 'off'>('single');
  const [start, setStart] = useState('1');
  const [end, setEnd] = useState('100');
  const [packId, setPackId] = useState('');
  const [packIds, setPackIds] = useState<string[]>([]);
  const [replaceAll, setReplaceAll] = useState(true);
  const [packs, setPacks] = useState<EffectPackLite[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<GroupEffectsResult & { mode: 'single' | 'random' | 'off' } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const openDialog = async () => {
    setMode('single'); setStart('1'); setEnd('100'); setPackId(''); setPackIds([]); setReplaceAll(true);
    setStep('edit'); setFormError(null); setLoadError(null); setDone(null); setError(null);
    setOpen(true);
    setPacks(null);
    try {
      const q = isSuper && customerId ? `?customer_id=${encodeURIComponent(customerId)}` : '';
      const res = await api.post<EffectPackLite[]>(`/gacha/program-effect-packs/ensure${q}`, {});
      setPacks((res ?? []).filter((p) => p.is_active !== false && p.effect_type !== 'html5'));
    } catch (e) {
      setLoadError(apiMessage(e, t.effLoadFailed));
    }
  };

  const nameOf = (id: string) => packs?.find((p) => p.id === id)?.name ?? id;
  const s = parseInt(start, 10);
  const e2 = parseInt(end, 10);
  const rangeOk = Number.isInteger(s) && Number.isInteger(e2) && s >= 1 && e2 <= 100 && s <= e2;
  const ready = mode === 'off' ? canOff : mode === 'single' ? Boolean(packId) : packIds.length > 0;

  const next = () => {
    if (mode !== 'off' && !rangeOk) { setFormError(t.effBadRange); return; }
    setFormError(null);
    setStep('confirm');
  };
  const close = () => { if (!saving) setOpen(false); };

  const apply = async () => {
    setSaving(true);
    setError(null);
    try {
      const body = mode === 'off'
        ? { mode }
        : { mode, start: s, end: e2, replace_all: replaceAll, effect_pack_ids: mode === 'single' ? [packId] : packIds };
      const r = await api.post<GroupEffectsResult>(`/device-groups/${encodeURIComponent(groupId)}/effects`, body);
      setDone({ ...r, mode });
      setOpen(false);
      void onChanged().catch(() => undefined);
    } catch (err) {
      setError(apiMessage(err, t.effFailed));
      setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const confirmText = mode === 'off'
    ? t.effConfirmOff(groupName, count)
    : t.effConfirmBody(groupName, count, s, e2, mode === 'single' ? nameOf(packId) : packIds.map(nameOf).join('・'), mode === 'random');
  const modeBtn = (m: 'single' | 'random' | 'off', icon: ReactNode, label: string) => (
    <button
      type="button"
      onClick={() => { setMode(m); setFormError(null); }}
      aria-pressed={mode === m}
      className={`flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-[10px] border px-1.5 py-2.5 text-center text-[13px] ${
        mode === m ? 'border-primary bg-primary/10 font-bold text-primary' : 'border-border text-foreground'
      }`}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <div className="border-t">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 min-h-[64px] py-3 max-sm:gap-x-3">
        <span className="flex min-w-[96px] items-center gap-2.5 text-[13px] font-bold text-foreground">
          <PartyPopper className="h-[18px] w-[18px] text-muted-foreground" aria-hidden="true" />
          {t.effect}
        </span>
        <span className={`min-w-0 flex-[1_1_60px] truncate text-[13px] ${uniq.length === 1 ? 'text-foreground' : 'text-muted-foreground'}`}>
          {current}
        </span>
        <Button variant="outline" size="sm" className="ml-auto sm:ml-0" onClick={() => void openDialog()}>{t.change}</Button>
      </div>
      {(done || error) && (
        <div className="pb-3 text-[13px]" role="status">
          {error ? (
            <span className="text-destructive">{error}</span>
          ) : done ? (
            <>
              <span className="text-foreground">
                {done.changed === done.total ? t.effDone(done.changed, done.mode === 'off') : t.effDonePart(done.total, done.changed)}
              </span>
              {done.skipped.some((x) => x.reason === 'no_settings') && (
                <span className="block text-[13px] text-muted-foreground">
                  {t.effSkippedNone(done.skipped.filter((x) => x.reason === 'no_settings').map((x) => x.name).join('、'))}
                </span>
              )}
              {done.skipped.some((x) => x.reason === 'shared') && (
                <span className="block text-[13px] text-muted-foreground">
                  {t.effSkippedShared(done.skipped.filter((x) => x.reason === 'shared').map((x) => x.name).join('、'))}
                </span>
              )}
              {done.left_off > 0 && (
                <span className="block text-[13px] text-muted-foreground">{t.effLeftOff(done.left_off)}</span>
              )}
            </>
          ) : null}
        </div>
      )}

      {open && (
        <Dialog open onOpenChange={(o) => { if (!o) close(); }}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            {step === 'edit' ? (
              <>
                <DialogHeader>
                  <DialogTitle>{t.effChange}</DialogTitle>
                  <DialogDescription>{t.effTarget(groupName, count)}</DialogDescription>
                </DialogHeader>
                <div className={`grid gap-2 ${canOff ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  {modeBtn('single', <Save className="h-[18px] w-[18px]" aria-hidden="true" />, t.effModeSingle)}
                  {modeBtn('random', <Shuffle className="h-[18px] w-[18px]" aria-hidden="true" />, t.effModeRandom)}
                  {canOff && modeBtn('off', <PowerOff className="h-[18px] w-[18px]" aria-hidden="true" />, t.effModeOff)}
                </div>
                {mode === 'off' ? (
                  <p className="text-sm text-foreground">{t.effOffBody}</p>
                ) : (
                  <div className="flex flex-col gap-4">
                    <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`eff-start-${groupId}`}>{t.effStart}</Label>
                        <Input id={`eff-start-${groupId}`} type="number" inputMode="numeric" min={1} max={100} value={start}
                          onChange={(ev) => setStart(ev.target.value)} className="text-base" />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`eff-end-${groupId}`}>{t.effEnd}</Label>
                        <Input id={`eff-end-${groupId}`} type="number" inputMode="numeric" min={1} max={100} value={end}
                          onChange={(ev) => setEnd(ev.target.value)} className="text-base" />
                      </div>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label>{t.effPacks}</Label>
                      {loadError ? (
                        <p className="text-sm text-destructive">{loadError}</p>
                      ) : packs === null ? (
                        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                      ) : packs.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{t.effNoPacks}</p>
                      ) : mode === 'single' ? (
                        <Select value={packId} onValueChange={setPackId}>
                          <SelectTrigger className="text-base"><SelectValue placeholder={t.effSelect} /></SelectTrigger>
                          <SelectContent>
                            {packs.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      ) : (
                        <div className="max-h-52 divide-y overflow-y-auto rounded-[10px] border">
                          {packs.map((p) => (
                            <label key={p.id} className="flex min-h-[44px] cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-muted/40">
                              <input
                                type="checkbox"
                                className="accent-primary"
                                checked={packIds.includes(p.id)}
                                onChange={() => setPackIds((prev) => (prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]))}
                              />
                              <span className="min-w-0 break-words">{p.name}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                    <label className="flex items-start gap-2 text-sm">
                      <input type="checkbox" className="mt-1 accent-primary" checked={replaceAll} onChange={(ev) => setReplaceAll(ev.target.checked)} />
                      <span>{t.effReplaceAll}</span>
                    </label>
                    {formError && <p className="text-sm text-destructive">{formError}</p>}
                  </div>
                )}
                <DialogFooter>
                  <Button variant="outline" onClick={close}>{t.volCancel}</Button>
                  <Button disabled={!ready} onClick={next}>{t.effNext}</Button>
                </DialogFooter>
              </>
            ) : (
              <>
                <DialogHeader>
                  <DialogTitle>{t.effConfirmTitle}</DialogTitle>
                  <DialogDescription>{confirmText}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <Button variant="outline" disabled={saving} onClick={() => setStep('edit')}>{t.effBack}</Button>
                  <Button disabled={saving} onClick={() => void apply()}>
                    {saving && <Loader2 className="animate-spin" />}
                    {t.volApply}
                  </Button>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function EditGroupDialog({
  group, wallOnly, devices, customers, programs, onClose, onSaved,
}: {
  group: DeviceGroup;
  wallOnly: boolean;  // 担当者。グループは変えられないが、ビデオウォールは使える
  devices: DeviceLite[];
  customers: CustomerLite[];
  programs: ProgramLite[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = usePageT(deviceGroupsDict);
  const [name, setName] = useState(group.name);
  const [linked, setLinked] = useState(group.linked);
  // S145: 演出ON/OFFは端末タブで制御。グループ既定は常にtrue固定（三値フォールバックの参照先を維持）。UIは非表示。
  const [effectDefault, setEffectDefault] = useState(true);
  const initialMemberIds = group.members.map((m) => m.device_id);
  const [memberIds, setMemberIds] = useState<string[]>(initialMemberIds);
  const initialMaster = group.members.find((m) => m.is_master)?.device_id ?? '';
  const [masterId, setMasterId] = useState<string>(initialMaster);
  const initialRest = group.rest_program_id ?? '';  // S145: '' = 既定箸休め
  const [restProgramId, setRestProgramId] = useState<string>(initialRest);  // S145
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // S148: ビデオウォール分割
  const [vwEnabled, setVwEnabled] = useState(wallOnly);
  const [vwAssets, setVwAssets] = useState<VwAssetLite[]>([]);
  const [vwSourceId, setVwSourceId] = useState<string>('');
  const [vwRows, setVwRows] = useState<number>(1);
  const [vwCols, setVwCols] = useState<number>(group.members.length || 2);
  const [vwBezelOn, setVwBezelOn] = useState<boolean>(true);  // S289: ベゼル補正ON/OFF（既定ON）
  const [vw, setVw] = useState<VideoWall | null>(null);
  const [vwBusy, setVwBusy] = useState(false);
  const [vwPreview, setVwPreview] = useState(0);  // 0=閉じている。押すたびに増やし、見える所まで送り直す
  const [vwSplitSec, setVwSplitSec] = useState(0); // S149: 分割の経過秒数表示用
  const [vwErr, setVwErr] = useState<string | null>(null);

  useEffect(() => {
    if (!vwEnabled || vwAssets.length) return;
    api.get<{ items?: VwAssetLite[] } | VwAssetLite[]>('/assets?limit=500')
      .then((r) => {
        const list = Array.isArray(r) ? r : (r.items ?? []);
        setVwAssets(list.filter((a) => (a.type ?? 'video') === 'video'));
      })
      .catch(() => setVwErr(t.assetFetchFailed));
  }, [vwEnabled, vwAssets.length]);

  // S148: グループを開いたとき、保存済みビデオウォールを復元（チェック・行列・分割状態も保持）
  useEffect(() => {
    let cancelled = false;
    api.get<{ items?: VideoWall[] } | VideoWall[]>(`/videowalls?group_id=${group.id}`)
      .then((r) => {
        if (cancelled) return;
        const list = Array.isArray(r) ? r : (r.items ?? []);
        if (list.length > 0) {
          const latest = list[0];  // backendはcreated_at降順
          setVw(latest);
          setVwEnabled(true);
          setVwRows(latest.rows);
          setVwCols(latest.cols);
          // S289: ベゼル補正はON/OFFのみになったので、保存値を復元してよい。
          setVwBezelOn(latest.bezel ?? (latest.bezel_px > 0));
        }
      })
      .catch(() => { /* 無ければ何もしない */ });
    return () => { cancelled = true; };
  }, [group.id]);

  const vwCreate = async () => {
    if (!vwSourceId) { setVwErr(t.selectSource); return; }
    const n = vwRows * vwCols;
    if (n < 2 || n > 48) { setVwErr(t.countRange); return; }  // S355: 上限 20→48
    setVwBusy(true); setVwErr(null);
    try {
      const created = await api.post<VideoWall>('/videowalls', {
        name: `${name}_wall`, source_asset_id: vwSourceId,
        rows: vwRows, cols: vwCols, bezel: vwBezelOn, device_group_id: group.id,
      });
      setVw(created);
    } catch { setVwErr(t.createFailedVw); }
    finally { setVwBusy(false); }
  };
  // S149: split開始→ready/failedまでポーリング。経過秒数を表示し、
  //       ready到達時に auto-assign まで自動実行（分割→反映の2ステップ化）。
  const vwSplit = async () => {
    if (!vw) return;
    const wallId = vw.id;
    setVwBusy(true); setVwErr(null); setVwSplitSec(0);
    try {
      const started = await api.post<VideoWall>(`/videowalls/${wallId}/split`, {});
      setVw(started);
      const t0 = Date.now();
      const TIMEOUT_MS = 7200000; // S356: 24台(8x3・約3分の動画)は分割に約40分。待ち時間の上限を30分→2時間に（サーバー側の分割は画面と無関係に続く）
      // 1秒ごとに経過秒数を更新、3秒ごとに状態を取得
      // eslint-disable-next-line no-constant-condition
      while (true) {
        await new Promise((res) => setTimeout(res, 1000));
        const sec = Math.floor((Date.now() - t0) / 1000);
        setVwSplitSec(sec);
        if (Date.now() - t0 > TIMEOUT_MS) {
          setVwErr(t.splitSlow);
          break;
        }
        if (sec % 3 !== 0) continue;
        let latest: VideoWall | null = null;
        try {
          const list = await api.get<{ items?: VideoWall[] } | VideoWall[]>(`/videowalls?group_id=${group.id}`);
          const arr = Array.isArray(list) ? list : (list.items ?? []);
          latest = arr.find((w) => w.id === wallId) ?? null;
        } catch { /* 一時的な失敗は無視して継続 */ }
        if (!latest) continue;
        if (latest.status === 'ready') {
          // ★S227: 自動割当は行わない。既存の割り当て(R0C0=140 等)を保持したまま完了。
          setVw(latest);
          setVwErr(t.splitDone);
          break;
        }
        if (latest.status === 'failed') {
          setVw(latest);
          setVwErr(t.splitFailed);
          break;
        }
        setVw(latest); // splitting中も状態を反映
      }
    } catch {
      setVwErr(t.splitStartFailed);
    } finally {
      setVwBusy(false); setVwSplitSec(0);
    }
  };
  // ★S227: 自動割当は廃止（手動割り当てを尊重するためボタン・自動実行とも撤去）。
  const vwAssignTile = async (tileId: string, deviceId: string) => {
    if (!vw) return;
    try { const r = await api.patch<VideoWall>(`/videowalls/${vw.id}/tiles/${tileId}`, { device_id: deviceId || null }); setVw(r); }
    catch { setVwErr(t.assignFailed); }
  };
  // ★S357: 並び順でまとめて割り当てる。入力はマシン番号（名前の先頭の番号、例「199_左下」は 199）。
  const [vwBulk, setVwBulk] = useState('');
  const memberDevs = devices.filter((d) => memberIds.includes(d.id));
  const devNo = (name: string | null | undefined) => ((name ?? '').match(/^\d+/) || [''])[0];
  const vwBulkAssign = async () => {
    if (!vw) return;
    const tokens = vwBulk.split(/[\s,、，]+/).map((x) => x.trim()).filter(Boolean);
    const tiles = [...vw.tiles].sort((a, b) => a.position_index - b.position_index);
    if (tokens.length !== tiles.length) { setVwErr(t.bulkCount(tokens.length, tiles.length)); return; }
    const dup = tokens.filter((x, i) => tokens.indexOf(x) !== i);
    if (dup.length) { setVwErr(t.bulkDup(Array.from(new Set(dup)).join(', '))); return; }
    const ids: string[] = []; const missing: string[] = [];
    for (const tok of tokens) {
      const hit = memberDevs.filter((d) => (d.name ?? '') === tok || devNo(d.name) === tok);
      if (hit.length !== 1) missing.push(tok); else ids.push(hit[0].id);
    }
    if (missing.length) { setVwErr(t.bulkNotFound(missing.join(', '))); return; }
    setVwBusy(true); setVwErr(null);
    try {
      let last: VideoWall | null = null;
      for (let i = 0; i < tiles.length; i++) {
        setVwErr(t.bulkProgress(i, tiles.length));
        last = await api.patch<VideoWall>(`/videowalls/${vw.id}/tiles/${tiles[i].id}`, { device_id: ids[i] });
      }
      if (last) setVw(last);
      setVwErr(t.bulkDone(tiles.length));
    } catch { setVwErr(t.assignFailed); }
    finally { setVwBusy(false); }
  };
  // S148: 実機に反映（各タイルをProgram化→担当端末へ同期配信）
  const vwDeploy = async () => {
    if (!vw) return;
    // ★S357: 割り当てのない画面があると、その画面には何も送られない。反映前に止める。
    const unassigned = vw.tiles.filter((x) => !x.device_id).length;
    if (unassigned > 0) { setVwErr(t.unassignedBlock(unassigned)); return; }
    const used = vw.tiles.map((x) => x.device_id as string);
    const dupIds = used.filter((x, i) => used.indexOf(x) !== i);
    if (dupIds.length) {
      setVwErr(t.duplicateBlock(Array.from(new Set(dupIds)).map((id) => devices.find((d) => d.id === id)?.name ?? id).join(', ')));
      return;
    }
    setVwBusy(true); setVwErr(null);
    try {
      await api.post(`/videowalls/${vw.id}/deploy`, {});
      setVwErr(t.deployed);
    } catch { setVwErr(t.deployFailed); }
    finally { setVwBusy(false); }
  };

  const toggleMember = (id: string) => {
    setMemberIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      if (!next.includes(masterId)) setMasterId('');
      return next;
    });
  };

  // マシンが入っているグループは、そのお客様のマシンだけ足せる
  const lockedCustomer = (initialMemberIds.length > 0 ? group.customer_id : devices.find((d) => memberIds.includes(d.id))?.customer_id) ?? null;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const add = memberIds.filter((id) => !initialMemberIds.includes(id));
      const remove = initialMemberIds.filter((id) => !memberIds.includes(id));
      const body: Record<string, unknown> = {
        name,
        linked,
        effect_enabled_default: effectDefault,
        add_device_ids: add,
        remove_device_ids: remove,
      };
      if (masterId) body.master_device_id = masterId;
      await api.patch(`/device-groups/${group.id}`, body);
      // S145/S150: 箸休めは lv2_admin 以上に開放済み。変更された時だけ叩く。
      if (restProgramId !== initialRest) {
        await api.put(`/device-groups/${group.id}/rest-program`, {
          rest_program_id: restProgramId || null,  // '' は「既定に戻す」
        });
      }
      onSaved();
    } catch (e) {
      console.error('[device-groups] save failed:', e);
      setError(apiMessage(e, t.saveFailed));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className={`${vwPreview ? "max-w-5xl" : "max-w-xl"} flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0`}>
        <DialogHeader className="shrink-0 px-5 pb-4 pt-6 pr-14 sm:px-7">
          <DialogTitle>{wallOnly ? tr('{0}のビデオウォール', group.name) : t.editTitle(group.name)}</DialogTitle>
          <DialogDescription className="sr-only">
            {wallOnly ? tr('1つの映像を、グループのマシンに分けて流します。') : t.editDesc}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-5 sm:px-7">
          {!wallOnly && (
          <>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">{t.groupName}</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-11 w-full rounded-[10px] border border-input bg-card px-3.5 text-base outline-none focus-visible:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring/30"
            />
          </div>

          <div className="flex items-center">
            <Checkbox id="edit-linked" className="h-6 w-6 rounded-[7px] border-2 [&_svg]:h-4 [&_svg]:w-4" checked={linked} onCheckedChange={(c) => setLinked(c === true)} />
            <label htmlFor="edit-linked" className="cursor-pointer py-2 pl-3 text-[15px]">{t.linkedCheckbox}</label>
          </div>

          {/* S145: 演出ON/OFFは端末タブで制御するため非表示。値は常にtrue固定。 */}
          {false && (
          <div className="flex items-center gap-2">
            <Checkbox id="edit-effect" checked={effectDefault} onCheckedChange={(c) => setEffectDefault(c === true)} />
            <label htmlFor="edit-effect" className="text-xs">{t.effectDefaultCheckbox}</label>
          </div>
          )}

          {/* S145/S150: 箸休め番組（全アカウントで設定可。backendがcustomer_id絞り込みで自顧客のみ保証） */}
          {true && (
            <div className="space-y-1.5">
              <label htmlFor="edit-rest" className="block text-sm font-medium">{t.restProgramLabel}</label>
              <select
                id="edit-rest"
                value={restProgramId}
                onChange={(e) => setRestProgramId(e.target.value)}
                className="h-11 w-full rounded-[10px] border border-input bg-card px-3 text-base"
              >
                <option value="">{t.useDefaultRest}</option>
                {programs.map((p) => (
                  <option key={p.id} value={p.id} disabled={!!unplayable(p) && p.id !== restProgramId}>
                    {unplayable(p) ? tr('{0}（{1}・選べません）', p.name, unplayable(p)) : p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="text-sm font-medium">{t.membersMaster}</div>
            <MachinePicker
              devices={devices}
              customers={customers}
              selected={memberIds}
              lockedCustomer={lockedCustomer}
              firstCustomer={initialMemberIds.length > 0 ? group.customer_id : undefined}
              onToggle={toggleMember}
            />
          </div>
          </>
          )}

          {/* S148: ビデオウォール分割 */}
          <div className={cn('space-y-3', !wallOnly && 'rounded-[10px] border p-4')}>
            {!wallOnly && (
            <label className="flex cursor-pointer items-center gap-3 text-[15px]">
              <Checkbox className="h-6 w-6 rounded-[7px] border-2 [&_svg]:h-4 [&_svg]:w-4" checked={vwEnabled} onCheckedChange={() => setVwEnabled((v) => !v)} />
              {t.vwSplit}
            </label>
            )}
            {vwEnabled && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <label htmlFor="vw-sourceVideo" className="mb-1.5 block text-sm font-medium">{t.sourceVideo}</label>
                    <select id="vw-sourceVideo" className="h-11 w-full rounded-[10px] border border-input bg-card px-3 text-base"
                      value={vwSourceId} onChange={(e) => setVwSourceId(e.target.value)}>
                      <option value="">{t.pleaseSelect}</option>
                      {vwAssets.map((a) => (<option key={a.id} value={a.id}>{a.name}</option>))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="vw-rows" className="mb-1.5 block text-sm font-medium">{t.rows}</label>
                    <input id="vw-rows" type="number" inputMode="numeric" min={1} max={48} value={vwRows}
                      onChange={(e) => setVwRows(Math.max(1, Number(e.target.value)))}
                      className="h-11 w-full rounded-[10px] border border-input bg-card px-3 text-base" />
                  </div>
                  <div>
                    <label htmlFor="vw-cols" className="mb-1.5 block text-sm font-medium">{t.cols}</label>
                    <input id="vw-cols" type="number" inputMode="numeric" min={1} max={48} value={vwCols}
                      onChange={(e) => setVwCols(Math.max(1, Number(e.target.value)))}
                      className="h-11 w-full rounded-[10px] border border-input bg-card px-3 text-base" />
                  </div>
                  <div className="col-span-2 text-sm text-muted-foreground">
                    {t.splitInto(vwRows * vwCols)}
                  </div>
                </div>
                {/* S289: ベゼル補正はON/OFFのみ。ONで横15cm・縦35cmぶんを台数に応じ自動補正。 */}
                <label className="flex cursor-pointer items-start gap-3">
                  <Checkbox className="h-6 w-6 rounded-[7px] border-2 [&_svg]:h-4 [&_svg]:w-4" checked={vwBezelOn} onCheckedChange={(c) => setVwBezelOn(c === true)} />
                  <span className="text-[15px] leading-snug">
                    {t.bezelCorrection}
                    <span className="mt-1 block text-[13px] text-muted-foreground">{t.bezelAutoNote}</span>
                  </span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={vwCreate} disabled={vwBusy || !vwSourceId}>
                    {vwBusy && <Loader2 className="h-4 w-4 animate-spin" />}{t.create}
                  </Button>
                  <Button variant="outline" onClick={vwSplit} disabled={vwBusy || !vw}>
                    {vwBusy ? (<><Loader2 className="h-4 w-4 animate-spin" />{t.splitting(vwSplitSec)}</>) : t.splitRun}
                  </Button>
                  {/* ★S227: 自動割当ボタンは非表示（手動割り当てのみ） */}
                  <Button variant="outline" onClick={() => setVwPreview((n) => n + 1)} disabled={!vw}>
                    <Play className="h-4 w-4" />{t.preview}
                  </Button>
                  <Button onClick={vwDeploy} disabled={vwBusy || !vw || vw.status !== 'ready'}>
                    {t.deploy}
                  </Button>
                </div>
                {vw && (
                  <div className="text-[13px] text-muted-foreground">
                    {t.statusTiles(vw.status, vw.tiles.length)}
                  </div>
                )}
                {vw && vw.tiles.length > 0 && (
                  <div className="space-y-1.5">
                    <label htmlFor="vw-bulk" className="block text-sm font-medium">{t.bulkLabel}</label>
                    <div className="flex flex-wrap gap-2">
                      <input id="vw-bulk" className="h-11 min-w-[180px] flex-1 rounded-[10px] border border-input bg-card px-3 text-base"
                        value={vwBulk} placeholder={t.bulkPlaceholder}
                        onChange={(e) => setVwBulk(e.target.value)} />
                      <Button variant="outline" onClick={vwBulkAssign} disabled={vwBusy || !vwBulk.trim()}>
                        {t.bulkRun}
                      </Button>
                    </div>
                  </div>
                )}
                {vw && vw.tiles.length > 0 && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {vw.tiles.map((tile) => (
                      <div key={tile.id} className="flex min-w-0 items-center gap-2">
                        <span className="w-[92px] shrink-0 whitespace-nowrap text-sm tabular-nums text-muted-foreground">{t.tilePos(tile.row + 1, tile.col + 1)}</span>
                        <select aria-label={t.tilePos(tile.row + 1, tile.col + 1)} className="h-11 min-w-0 flex-1 rounded-[10px] border border-input bg-card px-3 text-base"
                          value={tile.device_id ?? ''} onChange={(e) => vwAssignTile(tile.id, e.target.value)}>
                          <option value="">{t.unassigned}</option>
                          {devices.filter((d) => memberIds.includes(d.id)).map((d) => (
                            <option key={d.id} value={d.id}>{d.name ?? d.id}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
                {vwErr && <p role="alert" className="text-sm font-medium text-destructive">{vwErr}</p>}
                {vwPreview > 0 && vw && (
                  <VideoWallPreviewModal
                    rows={vw.rows}
                    cols={vw.cols}
                    bezelPx={0}
                    sourceUrl={vwAssets.find((a) => a.id === (vwSourceId || vw.source_asset_id))?.url ?? null}
                    bezelXPx={vwBezelOn ? BEZEL_X_PX : 0}
                    bezelYPx={vwBezelOn ? BEZEL_Y_PX : 0}
                    tiles={vw.tiles.map((t) => ({
                      position_index: t.position_index, row: t.row, col: t.col,
                      tile_asset_url: t.tile_asset_url ?? null,
                      device_name: devices.find((d) => d.id === t.device_id)?.name ?? null,
                    }))}
                    shown={vwPreview}
                    onClose={() => setVwPreview(0)}
                  />
                )}
              </div>
            )}
          </div>

        </div>

        {error && <p role="alert" className="shrink-0 border-t bg-destructive/5 px-5 py-3 text-sm font-medium text-destructive sm:px-7">{error}</p>}
        <DialogFooter className="shrink-0 flex-row items-center justify-between gap-2 border-t px-5 py-4 sm:justify-between sm:px-7">
          {wallOnly ? <Button variant="outline" className="ml-auto" onClick={onClose}>{tr('閉じる')}</Button> : (
          <>
          <span className="whitespace-nowrap text-[15px] font-bold tabular-nums" aria-live="polite">{t.pickCount(memberIds.length)}</span>
          <span className="flex shrink-0 items-center gap-1 sm:gap-2">
          <Button variant="ghost" className="px-3 sm:px-4" onClick={onClose} disabled={saving}>{t.cancel}</Button>
          <Button onClick={handleSave} disabled={saving || !name.trim()}>
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}{t.save}
          </Button>
          </span>
          </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateGroupDialog({
  devices, customers, onClose, onSaved,
}: {
  devices: DeviceLite[];
  customers: CustomerLite[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = usePageT(deviceGroupsDict);
  const [name, setName] = useState('');
  const [linked, setLinked] = useState(false);
  const [effectDefault, setEffectDefault] = useState(true);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [masterId, setMasterId] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleMember = (id: string) => {
    setMemberIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      if (!next.includes(masterId)) setMasterId('');
      return next;
    });
  };

  const lockedCustomer = devices.find((d) => memberIds.includes(d.id))?.customer_id ?? null;

  const handleCreate = async () => {
    setSaving(true);
    setError(null);
    try {
      const created = await api.post<{ id: string }>('/device-groups', {
        name,
        parent_id: null,
        linked,
        ...(lockedCustomer ? { customer_id: lockedCustomer } : {}),
      });
      const needsPatch = effectDefault === false || memberIds.length > 0 || !!masterId;
      if (created?.id && needsPatch) {
        const body: Record<string, unknown> = {
          effect_enabled_default: effectDefault,
          add_device_ids: memberIds,
        };
        if (masterId) body.master_device_id = masterId;
        try {
          await api.patch(`/device-groups/${created.id}`, body);
        } catch (e) {
          // マシンを入れられなかったら、名前だけのグループを残さない
          await api.delete(`/device-groups/${created.id}`).catch(() => undefined);
          throw e;
        }
      }
      onSaved();
    } catch (e) {
      console.error('[device-groups] create failed:', e);
      setError(apiMessage(e, t.createFailed));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 max-w-xl">
        <DialogHeader className="shrink-0 px-5 pb-4 pt-6 pr-14 sm:px-7">
          <DialogTitle>{t.createTitle}</DialogTitle>
          <DialogDescription className="sr-only">
            {t.createDesc}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-5 sm:px-7">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">{t.groupName}</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.namePlaceholder}
              className="h-11 w-full rounded-[10px] border border-input bg-card px-3.5 text-base outline-none focus-visible:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring/30"
            />
          </div>

          <div className="flex items-center">
            <Checkbox id="new-linked" className="h-6 w-6 rounded-[7px] border-2 [&_svg]:h-4 [&_svg]:w-4" checked={linked} onCheckedChange={(c) => setLinked(c === true)} />
            <label htmlFor="new-linked" className="cursor-pointer py-2 pl-3 text-[15px]">{t.linkedCheckbox}</label>
          </div>

          {/* S145: 演出ON/OFFは端末タブで制御するため非表示。値は常にtrue固定。 */}
          {false && (
          <div className="flex items-center gap-2">
            <Checkbox id="new-effect" checked={effectDefault} onCheckedChange={(c) => setEffectDefault(c === true)} />
            <label htmlFor="new-effect" className="text-xs">{t.effectDefaultCheckbox}</label>
          </div>
          )}

          <div className="space-y-1.5">
            <div className="text-sm font-medium">{t.membersMaster}</div>
            <MachinePicker
              devices={devices}
              customers={customers}
              selected={memberIds}
              lockedCustomer={lockedCustomer}
              onToggle={toggleMember}
            />
          </div>

        </div>

        {error && <p role="alert" className="shrink-0 border-t bg-destructive/5 px-5 py-3 text-sm font-medium text-destructive sm:px-7">{error}</p>}
        <DialogFooter className="shrink-0 flex-row items-center justify-between gap-2 border-t px-5 py-4 sm:justify-between sm:px-7">
          <span className="whitespace-nowrap text-[15px] font-bold tabular-nums" aria-live="polite">{t.pickCount(memberIds.length)}</span>
          <span className="flex shrink-0 items-center gap-1 sm:gap-2">
          <Button variant="ghost" className="px-3 sm:px-4" onClick={onClose} disabled={saving}>{t.cancel}</Button>
          <Button onClick={handleCreate} disabled={saving || !name.trim()}>
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}{t.create}
          </Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteGroupDialog({
  group, onClose, onDeleted,
}: {
  group: DeviceGroup;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const t = usePageT(deviceGroupsDict);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasMembers = group.device_count > 0;
  const hasChildren = group.child_group_count > 0;
  const hasContent = hasMembers || hasChildren;

  const handleDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      await api.delete(`/device-groups/${group.id}`);
      onDeleted();
    } catch (e) {
      console.error('[device-groups] delete failed:', e);
      setError(apiMessage(e, t.deleteFailed));
      setDeleting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-sm flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-destructive" />
            {t.deleteTitle}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t.irreversible}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <p className="text-sm">
            {t.deletePre}<span className="font-medium">{group.name}</span>{t.deletePost}
          </p>

          {hasContent && (
            <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 space-y-1">
              <p className="text-xs font-medium text-destructive flex items-center gap-1.5">
                <AlertTriangle className="h-3 w-3" />
                {t.containsFollowing}
              </p>
              <ul className="text-xs text-muted-foreground list-disc list-inside">
                {hasMembers && <li>{t.memberCount(group.device_count)}</li>}
                {hasChildren && <li>{t.childCount(group.child_group_count)}</li>}
              </ul>
              <p className="text-xs text-muted-foreground">
                {t.deleteWarn}
              </p>
            </div>
          )}

          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={deleting}>{t.cancel}</Button>
          <Button
            size="sm"
            className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
            onClick={handleDelete}
            disabled={deleting}
          >
            {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}{t.doDelete}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
