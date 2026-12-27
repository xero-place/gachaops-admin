'use client';

import { useState, useEffect, type ReactNode } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api, ApiError } from '@/lib/api';
import { tokenStore } from '@/lib/token-store';
import { Loader2 } from 'lucide-react';
import { fmtBytes, fmtRelative } from '@/lib/format';
import {
  Smartphone,
  Send,
  Upload,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import type { ApkRelease } from '@/types/domain';
import { usePageT } from '@/i18n/usePageT';
import { apkDict } from '@/i18n/ns/apk';

const CHANNEL_VARIANT: Record<string, 'ok' | 'warn' | 'muted'> = {
  Production: 'ok',
  Beta: 'warn',
  Dev: 'muted',
};

// app_version 文字列(例 "0.3.97-v44 (vc358)")から versionCode を数値抽出(最大)。
function apkVcOf(appver?: string | null): number | null {
  const nums = [...(appver ?? '').matchAll(/\(vc(\d+)\)/g)].map((x) => Number(x[1]));
  return nums.length ? Math.max(...nums) : null;
}

type ApkDevice = {
  id: string; name?: string; status?: string; app_version?: string | null;
  customer_id?: string; customer_name?: string; group_names?: string[]; serial?: string;
};

const DEVICE_COLS = 'sm:grid-cols-[172px_minmax(0,1fr)_104px] sm:gap-x-3';
const DEVICE_ROW = `grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-0.5 px-3 py-2.5 text-xs sm:min-h-[46px] sm:px-3.5 sm:py-1.5 ${DEVICE_COLS}`;
const DEVICE_LIST = 'max-h-[min(372px,40dvh)] overflow-y-auto divide-y';

function DeviceListHead() {
  const t = usePageT(apkDict);
  return (
    <div className={`sticky top-0 z-10 hidden h-9 items-center bg-muted px-3.5 text-[11px] text-muted-foreground sm:grid ${DEVICE_COLS}`}>
      <span>{t.colMachine}</span>
      <span>{t.colGroup}</span>
      <span className="whitespace-nowrap text-right">{t.colLastSent}</span>
    </div>
  );
}

// 番号・グループ・会社が同じ台が並んだ時だけ、製造番号を添えて見分ける
const lookOf = (d: ApkDevice) => [d.name, d.customer_name, ...[...(d.group_names ?? [])].sort()].join('\n');

function DeviceCells({ device: d, outdated, sentAt, twin, children }: {
  device: ApkDevice; outdated: boolean; sentAt?: string; twin?: boolean; children?: ReactNode;
}) {
  const t = usePageT(apkDict);
  const groups = d.group_names ?? [];
  return (
    <>
      <span className="flex min-w-0 items-center gap-2">
        {children}
        <span className={`h-2 w-2 shrink-0 rounded-full ${d.status === 'online' ? 'bg-emerald-500' : 'border-[1.5px] border-muted-foreground/60'}`} />
        <span className="min-w-0 text-[13px] font-semibold [overflow-wrap:anywhere]">{d.name || '-'}</span>
        <span className={`shrink-0 text-[11px] ${outdated ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}>
          {outdated ? t.needsUpdate : t.upToDate}
        </span>
      </span>
      <span className={`col-span-2 row-start-2 min-w-0 leading-snug [overflow-wrap:anywhere] sm:col-span-1 sm:row-start-auto sm:pl-0 ${children ? 'pl-[39px]' : 'pl-4'}`}>
        <span className={`block ${groups.length ? '' : 'text-muted-foreground/70'}`}>{groups.length ? groups.join(' / ') : t.noGroup}</span>
        {d.customer_name && <span className="block text-[11px] text-muted-foreground">{d.customer_name}</span>}
        {twin && d.serial && <span className="block text-[11px] text-muted-foreground">{t.serialNo(d.serial)}</span>}
      </span>
      <span className="col-start-2 row-start-1 whitespace-nowrap text-right sm:col-start-auto sm:row-start-auto">
        {sentAt && <><span className="mr-1.5 text-[11px] text-muted-foreground sm:hidden">{t.sentShort}</span>{t.sentOn(sentAt)}</>}
      </span>
    </>
  );
}

function LoadFailed() {
  const t = usePageT(apkDict);
  return (
    <div role="alert" className="py-10 text-center">
      <p className="text-sm font-medium">{t.loadFailed}</p>
      <Button variant="outline" size="sm" className="mt-4 h-10 px-5" onClick={() => window.location.reload()}>{t.reload}</Button>
    </div>
  );
}

export default function ApkPage() {
  const t = usePageT(apkDict);
  // S225: OTA配信は運営(lv1_super)専用。顧客アカウントは直リンクでも閲覧不可。
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => { setRole(tokenStore.getUser()?.role ?? null); }, []);
  const isSuper = role === 'lv1_super';
  const [apkReleases, setApkReleases] = useState<ApkRelease[]>([]);
  const [loading, setLoading] = useState(true);
  const [distributeTarget, setDistributeTarget] = useState<ApkRelease | null>(null);
  const [distributeMode, setDistributeMode] = useState('device');
  const [groupIdInput, setGroupIdInput] = useState('');
  // S146: 配信先をチェックボックス/グループ選択で選べるように
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<string[]>([]);
  const [apkDevices, setApkDevices] = useState<ApkDevice[]>([]);
  const [lastSent, setLastSent] = useState<Record<string, string>>({});  // 台ごとの、配信が最後に成功した日時
  const [apkGroups, setApkGroups] = useState<{id:string; name:string; customer_id?:string; members?:{device_id:string}[]}[]>([]);
  const [distributing, setDistributing] = useState(false);
  const [releasesFailed, setReleasesFailed] = useState(false);
  const [targetsFailed, setTargetsFailed] = useState(false);
  const [distributeError, setDistributeError] = useState<string | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [upFile, setUpFile] = useState<File | null>(null);
  const [upVersionName, setUpVersionName] = useState('');
  const [upVersionCode, setUpVersionCode] = useState('');
  const [upChannel, setUpChannel] = useState('staging');
  const [upNotes, setUpNotes] = useState('');
  const [upSigned, setUpSigned] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function handleUpload() {
    if (!upFile) { setUploadError(t.selectApkFile); return; }
    const vname = upVersionName.trim();
    const vcodeNum = parseInt(upVersionCode.trim(), 10);
    if (!vname) { setUploadError(t.enterVersionName); return; }
    if (!Number.isInteger(vcodeNum) || vcodeNum < 1) { setUploadError(t.enterVersionCode); return; }
    const fd = new FormData();
    fd.append('file', upFile);
    fd.append('version_name', vname);
    fd.append('version_code', String(vcodeNum));
    fd.append('channel', upChannel);
    if (upNotes.trim()) fd.append('notes', upNotes.trim());
    fd.append('signed', String(upSigned));
    setUploading(true);
    setUploadError(null);
    try {
      await api.post('/apk/releases/upload', fd);
      alert(t.uploadedMsg(vname, vcodeNum, upChannel));
      window.location.reload();
    } catch (e) {
      const msg = e instanceof ApiError ? (e.problem.detail || e.problem.title) : String(e);
      setUploadError(t.uploadFailedMsg(msg));
      setUploading(false);
    }
  }

  // 前に選んだ配信のしかた・台・グループは持ち越さない
  function openDistribute(apk: ApkRelease) {
    setDistributeMode('device');
    setSelectedDeviceIds([]);
    setGroupIdInput('');
    setDistributeError(null);
    setDistributeTarget(apk);
  }

  async function handleDistribute() {
    if (!distributeTarget) return;
    let target: Record<string, unknown>;
    if (distributeMode === 'all') {
      target = { all: true };
    } else if (distributeMode === 'group') {
      const gid = groupIdInput.trim();
      if (!gid) { setDistributeError(t.enterGroupId); return; }
      target = { group_id: gid };
    } else if (distributeMode === 'online_outdated') {
      // オンライン かつ このAPK未適用(versionCode未満 or 不明)の端末に一括
      const tvc = distributeTarget.version_code;
      const ids = apkDevices
        .filter((d) => d.status === 'online')
        .filter((d) => { const vc = apkVcOf(d.app_version); return vc === null || vc < tvc; })
        .map((d) => d.id);
      if (ids.length === 0) { setDistributeError(t.noOnlineOutdated); return; }
      target = { device_ids: ids };
    } else {
      if (selectedDeviceIds.length === 0) { setDistributeError(t.selectAtLeastOne); return; }
      target = { device_ids: selectedDeviceIds };
    }
    setDistributing(true);
    setDistributeError(null);
    try {
      const res = await api.post<{ task_id: string; target_count: number }>(
        `/apk/releases/${distributeTarget.id}/distribute`,
        { target },
      );
      alert(t.distributeCreated(res.target_count));
      setDistributeTarget(null);
    } catch (e) {
      const msg = e instanceof ApiError ? (e.problem.detail || e.problem.title) : String(e);
      setDistributeError(t.distributeFailed(msg));
    } finally {
      setDistributing(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get<{items?: ApkRelease[]} | ApkRelease[]>('/apk/releases?limit=100');
        if (cancelled) return;
        const arr = Array.isArray(res) ? res : (res.items ?? []);
        // S146: アップロード日時の新しい順（降順）に並べる
        arr.sort((a, b) => new Date(b.uploaded_at).getTime() - new Date(a.uploaded_at).getTime());
        setApkReleases(arr);
        // S146: 配信先選択用に端末・グループ取得
        try {
          const dr = await api.get<{items?: typeof apkDevices} | typeof apkDevices>('/devices?limit=200');
          const darr = Array.isArray(dr) ? dr : (dr.items ?? []);
          if (!cancelled) setApkDevices(darr);
          api.get<Record<string, string>>('/apk/last-installed')
            .then((r) => { if (!cancelled) setLastSent(r); })
            .catch((e3) => console.error('[apk] last-installed fetch failed:', e3));
          const gr = await api.get<{items?: typeof apkGroups} | typeof apkGroups>('/device-groups?limit=200');
          const garr = Array.isArray(gr) ? gr : (gr.items ?? []);
          if (!cancelled) setApkGroups((garr as typeof apkGroups).map((g) => ({ ...g, members: g.members ?? [] })));
        } catch (e2) {
          console.error('[apk] devices/groups fetch failed:', e2);
          if (!cancelled) setTargetsFailed(true);
        }
      } catch (e) {
        console.error('[apk] fetch failed:', e);
        if (!cancelled) setReleasesFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (loading) {
    return (
      <AppShell title={t.loadingTitle} breadcrumb={[t.home, t.apkBc]}>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </AppShell>
    );
  }

  const looks = new Map<string, number>();
  apkDevices.forEach((d) => looks.set(lookOf(d), (looks.get(lookOf(d)) ?? 0) + 1));
  const isTwin = (d: ApkDevice) => (looks.get(lookOf(d)) ?? 0) > 1;
  const customerNames = new Map(apkDevices.map((d) => [d.customer_id ?? '', d.customer_name ?? '']));

  if (role !== null && !isSuper) {
    return (
      <AppShell title={t.title} breadcrumb={[t.home, t.apkBc]}>
        <div className="py-20 text-center text-sm text-muted-foreground">
          {t.accessDenied}
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title={t.title} breadcrumb={[t.home, t.apkBc]}>
      <div className="flex items-center justify-between mb-4">
        <p className="text-sm text-muted-foreground">{releasesFailed ? '' : t.releaseCount(apkReleases.length)}</p>
        <Button size="sm" className="gap-1.5" onClick={() => { setUploadError(null); setUploadOpen(true); }}>
          <Upload className="h-3.5 w-3.5" />{t.newUpload}
        </Button>
      </div>

      {releasesFailed && <LoadFailed />}

      <div className="space-y-4">
        {apkReleases.map((apk, i) => {
          const isLatest = i === 0;
          return (
            <Card key={apk.id} className={isLatest ? 'border-primary/50' : ''}>
              <CardHeader>
                <div className="flex flex-wrap items-start gap-x-4 gap-y-3 sm:flex-nowrap">
                  <div className="h-12 w-12 rounded-md bg-primary/15 flex items-center justify-center shrink-0">
                    <Smartphone className="h-5 w-5 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <CardTitle className="text-base">{apk.version_name}</CardTitle>
                      <Badge variant={CHANNEL_VARIANT[apk.channel]}>{apk.channel}</Badge>
                      {isLatest && (
                        <span className="text-xs font-semibold">
                          {t.latestBadge}
                        </span>
                      )}
                      {apk.signed && (
                        <Badge variant="ok" className="gap-1 text-[10px]">
                          <CheckCircle2 className="h-2.5 w-2.5" />{t.signedBadge}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      versionCode {apk.version_code} · {fmtBytes(apk.size)}
                    </p>
                  </div>
                  <div className="w-full shrink-0 sm:w-auto">
                    <Button variant="outline" size="sm" className="h-10 w-full gap-1.5 sm:h-8 sm:w-auto" onClick={() => openDistribute(apk)}>
                      <Send className="h-3.5 w-3.5" />{t.distribute}
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  {apk.notes && (
                    <pre className="whitespace-pre-wrap [overflow-wrap:anywhere] text-xs text-muted-foreground font-sans bg-muted/40 rounded-md p-3">
                      {apk.notes}
                    </pre>
                  )}
                </div>
                <div className="space-y-2 text-xs">
                  {(() => {
                    const targets = apk.delivery_targets ?? [];
                    const done = targets.filter((tg) => tg.status === 'completed').length;
                    const stMap: Record<string, { label: string; cls: string }> = {
                      completed: { label: t.stCompleted, cls: 'text-emerald-700 dark:text-emerald-400' },
                      installing: { label: t.stInstalling, cls: 'text-blue-700 dark:text-blue-400' },
                      pending: { label: t.stPending, cls: 'text-amber-700 dark:text-amber-400' },
                      failed: { label: t.stFailed, cls: 'text-red-700 dark:text-red-400' },
                    };
                    return (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">{t.deliveryTargets}</span>
                          {targets.length > 0 ? (
                            <span className="text-[10.5px] font-medium tabular-nums text-muted-foreground">{t.doneCount(done, targets.length)}</span>
                          ) : (
                            <span className="text-[10.5px] text-muted-foreground">{t.notDistributed}</span>
                          )}
                        </div>
                        {targets.length > 0 && (
                          <div className="max-h-36 overflow-y-auto rounded-md border divide-y">
                            {targets.map((tg) => {
                              const st = stMap[tg.status] ?? { label: tg.status, cls: 'text-muted-foreground' };
                              return (
                                <div key={tg.device_id} className="flex items-center gap-1.5 px-2 py-1.5">
                                  <span className="font-medium truncate">{tg.device_name || '-'}</span>
                                  {/* S230: customer_id(cust_demo等)は不要なので非表示 */}
                                  <span className={`ml-auto shrink-0 text-[11px] font-semibold ${st.cls}`}>{st.label}</span>
                                  {tg.status === 'failed' && tg.error_message && (
                                    <span className="shrink-0 font-mono text-[9px] text-red-400/90 truncate max-w-[160px]" title={tg.error_message}>{tg.error_message}</span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  <div className="flex items-center justify-between text-muted-foreground pt-1">
                    <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{t.uploadLabel}</span>
                    <span>{fmtRelative(apk.uploaded_at)}</span>
                  </div>
                  <div className="text-[10.5px] text-muted-foreground">
                    {t.uploadedOn(apk.uploaded_at)}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Dialog open={distributeTarget !== null} onOpenChange={(o) => !o && setDistributeTarget(null)}>
        <DialogContent className="max-h-[100dvh] max-w-[616px] overflow-y-auto p-4 sm:p-7" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{t.distributeDialogTitle}</DialogTitle>
          </DialogHeader>
          {distributeTarget && targetsFailed && <LoadFailed />}
          {distributeTarget && !targetsFailed && (
            <div className="min-w-0 space-y-4 py-2">
              <div className="rounded-md border bg-muted/40 p-3 text-xs">
                <div className="font-medium">{distributeTarget.version_name}</div>
                <div className="text-muted-foreground">versionCode {distributeTarget.version_code} · {fmtBytes(distributeTarget.size)}</div>
              </div>
              <div className="space-y-2">
                <label className="text-xs font-medium">{t.distributeModeLabel}</label>
                <Select value={distributeMode} onValueChange={(v) => { setDistributeMode(v); setDistributeError(null); }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="device">{t.modeDevice}</SelectItem>
                    <SelectItem value="online_outdated">{t.modeOnlineOutdated}</SelectItem>
                    <SelectItem value="group">{t.modeGroup}</SelectItem>
                    <SelectItem value="all">{t.modeAll}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {distributeMode === 'device' && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <label className="text-xs font-medium">{t.selectDevices}</label>
                    <div className="flex gap-2">
                      <button type="button" className="whitespace-nowrap text-[10.5px] text-primary hover:underline"
                        onClick={() => setSelectedDeviceIds(apkDevices.map((d) => d.id))}>{t.selectAll}</button>
                      <button type="button" className="whitespace-nowrap text-[10.5px] text-primary hover:underline"
                        onClick={() => setSelectedDeviceIds(apkDevices.filter((d) => d.status === 'online').map((d) => d.id))}>{t.onlineOnly}</button>
                      <button type="button" className="whitespace-nowrap text-[10.5px] text-muted-foreground hover:underline"
                        onClick={() => setSelectedDeviceIds([])}>{t.deselect}</button>
                    </div>
                  </div>
                  <div className="overflow-hidden rounded-md border">
                    <div className={DEVICE_LIST}>
                      <DeviceListHead />
                      {apkDevices.length === 0 && (
                        <div className="px-3 py-2 text-[10.5px] text-muted-foreground">{t.noDevices}</div>
                      )}
                      {[...apkDevices].sort((a, b) => (a.status === 'online' ? 0 : 1) - (b.status === 'online' ? 0 : 1)).map((d) => {
                        const vc = apkVcOf(d.app_version);
                        return (
                          <label key={d.id} className={`${DEVICE_ROW} cursor-pointer hover:bg-accent`}>
                            <DeviceCells device={d} outdated={vc === null || vc < distributeTarget.version_code} sentAt={lastSent[d.id]} twin={isTwin(d)}>
                              <input type="checkbox" className="h-[15px] w-[15px] shrink-0" checked={selectedDeviceIds.includes(d.id)}
                                onChange={(e) => setSelectedDeviceIds((prev) =>
                                  e.target.checked ? [...prev, d.id] : prev.filter((x) => x !== d.id))} />
                            </DeviceCells>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                  <p className="text-[10.5px] text-muted-foreground">{t.selectedCount(selectedDeviceIds.length)}</p>
                </div>
              )}

              {distributeMode === 'online_outdated' && (() => {
                const targets = [...apkDevices]
                  .filter((d) => d.status === 'online')
                  .filter((d) => { const vc = apkVcOf(d.app_version); return distributeTarget != null && (vc === null || vc < distributeTarget.version_code); });
                return (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium">{t.onlineOutdatedTargets}</label>
                    <div className="overflow-hidden rounded-md border">
                      <div className={DEVICE_LIST}>
                        <DeviceListHead />
                        {targets.length === 0 && (
                          <div className="px-3 py-2 text-[10.5px] text-muted-foreground">{t.noOnlineOutdatedInline}</div>
                        )}
                        {targets.map((d) => (
                          <div key={d.id} className={DEVICE_ROW}>
                            <DeviceCells device={d} outdated sentAt={lastSent[d.id]} twin={isTwin(d)} />
                          </div>
                        ))}
                      </div>
                    </div>
                    <p className="text-[10.5px] text-muted-foreground">{t.willDistributeOnline(targets.length)}</p>
                  </div>
                );
              })()}

              {distributeMode === 'group' && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium">{t.selectGroup}</label>
                  <div className="max-h-52 overflow-y-auto rounded-md border divide-y">
                    {apkGroups.length === 0 && (
                      <div className="px-3 py-2 text-[10.5px] text-muted-foreground">{t.noGroups}</div>
                    )}
                    {apkGroups.map((g) => {
                      const sel = groupIdInput === g.id;
                      const memberCount = g.members?.length ?? 0;
                      return (
                        <label key={g.id} className="flex items-center gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-accent">
                          <input type="radio" name="apk-group" checked={sel}
                            onChange={() => { setGroupIdInput(g.id); setDistributeError(null); }} />
                          <span className="min-w-0 [overflow-wrap:anywhere]">
                            <span className="block font-medium">{g.name}</span>
                            {customerNames.get(g.customer_id ?? '') && (
                              <span className="block text-[11px] text-muted-foreground">{customerNames.get(g.customer_id ?? '')}</span>
                            )}
                          </span>
                          <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">{t.memberCount(memberCount)}</span>
                        </label>
                      );
                    })}
                  </div>
                  <p className="text-[10.5px] text-muted-foreground">{t.groupDistributeNote}</p>
                </div>
              )}

              {distributeMode === 'all' && (
                <div className="rounded-md border border-red-500/50 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
                  {t.allWarning}
                </div>
              )}

              {distributeError && (
                <div className="rounded-md border border-red-500/50 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
                  {distributeError}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => { setDistributeTarget(null); setDistributeError(null); }} disabled={distributing}>{t.cancel}</Button>
            <Button onClick={handleDistribute} disabled={distributing || targetsFailed} className="gap-1.5">
              {distributing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t.createDistributeTask}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={uploadOpen} onOpenChange={(o) => { if (!uploading) { setUploadOpen(o); if (!o) setUploadError(null); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.uploadDialogTitle}</DialogTitle>
            <DialogDescription>
              {t.uploadDialogDesc}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t.apkFile}</label>
              <input
                type="file"
                accept=".apk,application/vnd.android.package-archive"
                onChange={(e) => setUpFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-xs file:text-primary-foreground"
              />
              {upFile && (
                <p className="text-[10.5px] text-muted-foreground">
                  {upFile.name} · {fmtBytes(upFile.size)}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium">versionName</label>
                <input
                  type="text"
                  value={upVersionName}
                  onChange={(e) => setUpVersionName(e.target.value)}
                  placeholder="0.3.35-v13.0-alpha-patch95"
                  className="w-full rounded-md border bg-background px-3 py-2 text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium">versionCode</label>
                <input
                  type="number"
                  min={1}
                  value={upVersionCode}
                  onChange={(e) => setUpVersionCode(e.target.value)}
                  placeholder="96"
                  className="w-full rounded-md border bg-background px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t.channel}</label>
              <Select value={upChannel} onValueChange={setUpChannel}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="staging">{t.chStaging}</SelectItem>
                  <SelectItem value="beta">beta</SelectItem>
                  <SelectItem value="production">{t.chProduction}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium">{t.releaseNotes}</label>
              <textarea
                value={upNotes}
                onChange={(e) => setUpNotes(e.target.value)}
                rows={2}
                placeholder={t.notesPlaceholder}
                className="w-full rounded-md border bg-background px-3 py-2 text-xs"
              />
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={upSigned} onChange={(e) => setUpSigned(e.target.checked)} />
              {t.markSigned}
            </label>
            {uploadError && (
              <div className="rounded-md border border-red-500/50 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
                {uploadError}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setUploadOpen(false); setUploadError(null); }} disabled={uploading}>{t.cancel}</Button>
            <Button onClick={handleUpload} disabled={uploading} className="gap-1.5">
              {uploading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t.upload}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
