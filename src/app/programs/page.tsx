'use client';

/**
 * S262q: 「映像」— 旧「映像（プログラム）」と「映像の素材」を1つの画面にまとめた。
 *
 * 使う呼び出しはすべて既存のもの（中身も同じ）:
 *   - 一覧        GET /programs?limit=100[&owner=self|customer]   … 旧 programs/page.tsx の raw fetch
 *                 GET /assets?limit=100[&owner=self|customer]     … 旧 assets/page.tsx
 *   - アップロード POST /assets/upload (multipart: file, name)      … 旧 assets/page.tsx の XHR（30分タイムアウト・1.4GiB上限）をそのまま
 *   - 削除        DELETE /assets/{id}[?force=true]                  … 旧 assets/page.tsx（使用中409→確認→force）
 *   - ★S269: アップロード後に自動で「流せる映像」を作る: POST /programs/from-asset {asset_id}（1回・失敗時は何も残らない）
 *   - （旧）流せるようにする（1本の映像から）:
 *       POST /programs {name, description}                         … programs/new/page.tsx
 *       POST /programs/{id}/scenes {name, duration_sec, order_index:0} … programs/[id] AddSceneModal
 *       POST /programs/{id}/scenes/{sid}/widgets {type, asset_id, x:0,y:0,width:100,height:100,z_index:0,config:{}} … 同上
 *       POST /programs/{id}/publish                                 … programs/[id] handlePublish
 *   - 準備中の映像を流せるようにする: POST /programs/{id}/publish   … 同上
 * データの形（公開/下書き）は変えていない。画面では「公開」「下書き」という言葉を出さない。
 */
import Link from 'next/link';
import { useState, useEffect, useCallback, useMemo, useRef, type ChangeEvent } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { Button } from '@/components/ui/button';
import { fmtDuration, fmtBytes, fmtRelative } from '@/lib/format';
import { Film, Image as ImageIcon, Loader2, Upload, Layers, Pencil, Play, Trash2 } from 'lucide-react';
import { useCan } from '@/lib/use-can';
import { tokenStore } from '@/lib/token-store';
import { SearchBox } from '@/components/domain/wizard';
import { cn } from '@/lib/utils';
import type { Asset } from '@/types/domain';
import { PlayDialog } from '@/components/domain/play-wizard';
import { cannotDelete, failText } from './delete-text';
import { canRename, RenameProgramDialog } from './RenameProgram';
import { BulkDeleteDialog, PickBar, PickMark, type DeleteItem, type DeleteKind } from './BulkDelete';
import { tr } from '@/i18n/tr';
import { useLocale } from '@/store/useLocale';

type ScenePreview = {
  scene_id: string;
  order_index: number;
  duration_sec: number;
  asset_type: 'video' | 'image' | 'gif' | null;
  thumbnail_url: string | null;
  asset_duration_ms?: number | null;
};

function getDisplayDurationSec(sp: ScenePreview): number {
  if (sp.asset_type === 'video' && sp.asset_duration_ms && sp.asset_duration_ms > 0) {
    return Math.ceil(sp.asset_duration_ms / 1000);
  }
  return sp.duration_sec;
}
function getProgramTotalSec(scenePreviews?: ScenePreview[], fallback?: number): number {
  if (!scenePreviews || scenePreviews.length === 0) return fallback ?? 0;
  return scenePreviews.reduce((sum, sp) => sum + getDisplayDurationSec(sp), 0);
}

type Program = {
  id: string;
  customer_id: string;
  customer_name?: string;
  name: string;
  description: string | null;
  total_duration_sec: number;
  published: boolean;
  scene_count?: number;
  size_bytes?: number;
  scene_previews?: ScenePreview[];
  processing?: boolean; // ★S270: 中の動画がマシン向けに変換中（準備中）。終わるまで流せない
  has_media?: boolean; // ★S271: 動画・画像が入っているか（false なら流せない）
  created_at: string;
  updated_at: string;
};

const MAX_BYTES = 1503238553; // 1.4 GiB（旧「映像の素材」と同じ。backend の MAX_UPLOAD_BYTES と一致）
const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'https://api.xero-place.com/v1';

const NEITHER = { programs: false, assets: false };

const baseName = (n: string) => n.replace(/\.[^.]+$/, '');

export default function VideosPage() {
  useLocale((s) => s.locale);
  const role = tokenStore.getUser()?.role;
  const isSuperAdmin = role === 'lv1_super';
  const can = useCan();
  const canDelete = role === 'lv1_super' || role === 'lv2_admin';
  const myCid = tokenStore.getUser()?.customer_id;
  const [ownerTab, setOwnerTab] = useState<'self' | 'customer'>('self');
  const ownerNow = useRef<'self' | 'customer'>('self'); // いま開いている方。前の方で始めた読み込みが、あとから混ざらないようにする
  const [renameFor, setRenameFor] = useState<Program | null>(null);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(NEITHER); // 直近の読み込みで読めなかった方
  const [seen, setSeen] = useState(NEITHER); // 一度でも読めた方
  const [search, setSearch] = useState('');
  const reqSeq = useRef(0);

  // upload
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [justUploaded, setJustUploaded] = useState<Asset | null>(null);
  // make playable
  const [making, setMaking] = useState<string | null>(null); // asset id or program id
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // ★S271: いま追加した映像（準備が終わったら「この映像をマシンで流す」を出す）
  const [lastMade, setLastMade] = useState<{ id: string; name: string; assetId: string; owner: 'self' | 'customer' } | null>(null);
  // ★S271: この画面のまま「マシンで流す」（null=閉じている / ''=映像を選ぶところから / id=その映像を選んだ状態で）
  const [playFor, setPlayFor] = useState<string | null>(null);

  // まとめて削除: どちらの一覧で選んでいるか・選んだもの・確認に出しているもの
  const [picking, setPicking] = useState<DeleteKind | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState<{ kind: DeleteKind; items: DeleteItem[] } | null>(null);

  const fetchAll = useCallback(async () => {
    const seq = ++reqSeq.current;
    const token = tokenStore.getAccess();
    const read = async (path: string) => {
      const ownerParam = isSuperAdmin ? `&owner=${ownerNow.current}` : '';
      const res = await fetch(`${apiBase}/${path}?limit=500${ownerParam}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      const list = j?.items ?? j?.data ?? j;
      return Array.isArray(list) ? list : [];
    };
    const [p, a] = await Promise.allSettled([read('programs'), read('assets')]);
    if (seq !== reqSeq.current) return;
    // 片方だけ読めなかった時は、読めた方だけ入れ替える。読めなかった方は、出ている一覧をそのまま残す
    if (p.status === 'fulfilled') setPrograms(p.value);
    else console.error('[videos] programs fetch failed:', p.reason);
    if (a.status === 'fulfilled') setAssets(a.value);
    else console.error('[videos] assets fetch failed:', a.reason);
    const ok = { programs: p.status === 'fulfilled', assets: a.status === 'fulfilled' };
    setLoadFailed({ programs: !ok.programs, assets: !ok.assets });
    setSeen((prev) => ({ programs: prev.programs || ok.programs, assets: prev.assets || ok.assets }));
    setLoading(false);
  }, [isSuperAdmin]);

  useEffect(() => { fetchAll(); }, [fetchAll, ownerTab]);

  // ★S270: 変換中（準備中）のものがある間は、5秒ごとに一覧を読み直す（終われば自動で「マシンで流せます」に変わる）
  const anyProcessing = programs.some((p) => p.processing) || assets.some((a) => a.processing);
  useEffect(() => {
    if (!anyProcessing) return;
    const t = setInterval(() => { fetchAll(); }, 5000);
    return () => clearInterval(t);
  }, [anyProcessing, fetchAll]);

  // ── アップロード（旧 assets/page.tsx と同じ XHR） ──
  const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setUploadError(null);
    setJustUploaded(null);
    setNotice(null);
    if (file.size > MAX_BYTES) {
      setUploadError(tr('ファイルが大きすぎます（{0} MB）。1.4GBまでのファイルを選んでください。', (file.size / 1024 / 1024).toFixed(1)));
      return;
    }
    changeOwner('self'); // 追加した映像は自社に入るので、案内と一覧が見える方にする
    setUploading(true);
    setUploadProgress(0);
    try {
      const token = tokenStore.getAccess();
      if (!token) throw new Error(tr('ログインし直してください。'));
      const created = await new Promise<Asset>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) setUploadProgress(Math.round((event.loaded / event.total) * 100));
        };
        xhr.onload = () => {
          if (xhr.status === 201) {
            try { resolve(JSON.parse(xhr.responseText)); } catch { reject(new Error(tr('結果を読み取れませんでした。'))); }
          } else {
            try {
              const err = JSON.parse(xhr.responseText);
              reject(new Error(err.detail ?? err.title ?? `HTTP ${xhr.status}`));
            } catch {
              reject(new Error(`HTTP ${xhr.status}`));
            }
          }
        };
        xhr.onerror = () => reject(new Error(tr('通信できませんでした。')));
        xhr.ontimeout = () => reject(new Error(tr('時間がかかりすぎたため止まりました。')));
        xhr.open('POST', `${apiBase}/assets/upload`);
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        xhr.timeout = 30 * 60 * 1000;
        const formData = new FormData();
        formData.append('file', file);
        formData.append('name', file.name);
        xhr.send(formData);
      });
      if (ownerNow.current === 'self') setAssets((prev) => [created, ...prev]);
      // ★S269: 追加したら、そのままマシンで流せる映像にする（ボタンを押す手間なし）
      if (created.type === 'video' || created.type === 'image' || created.type === 'gif') {
        await makePlayable(created);
      } else {
        setJustUploaded(created);
        void fetchAll();
      }
    } catch (err) {
      setUploadError(tr('追加できませんでした：{0}', err instanceof Error ? err.message : tr('原因がわかりません')));
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  // ── 1本の映像から、マシンで流せる映像を作る ──
  //   ★S269: サーバーの1回の呼び出し（POST /programs/from-asset）で作る。途中で失敗しても空の映像は残らない。
  const makePlayable = async (a: Asset) => {
    setMaking(a.id);
    setActionError(null);
    setNotice(null);
    try {
      const token = tokenStore.getAccess();
      const res = await fetch(`${apiBase}/programs/from-asset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ asset_id: a.id }),
      });
      if (!res.ok) {
        let d = `HTTP ${res.status}`;
        try { const j = await res.json(); d = j.detail || j.title || d; } catch { /* noop */ }
        throw new Error(d);
      }
      try {
        const made = await res.json();
        if (made?.id) setLastMade({ id: made.id, name: made.name || baseName(a.name), assetId: a.id, owner: isSuperAdmin && a.customer_id !== myCid ? 'customer' : 'self' });
      } catch { /* 一覧の読み直しで出る */ }
      setJustUploaded(null);
      await fetchAll();
    } catch (err) {
      setActionError(tr('「{0}」は追加しましたが、マシンで流せる映像にできませんでした（{1}）。下の一覧の「マシンで流せる映像にする」を押してください。', baseName(a.name), err instanceof Error ? err.message : ''));
      void fetchAll();
    } finally {
      setMaking(null);
    }
  };

  // 削除（旧 assets/page.tsx と同じ流れ）
  const deleteAsset = async (a: Asset) => {
    const isCustomerItem = isSuperAdmin && a.customer_id !== myCid;
    const who = a.customer_name || a.customer_id;
    const msg = isCustomerItem
      ? tr('顧客「{0}」の映像ファイル「{1}」を削除します。顧客の画面からも消え、元に戻せません。よろしいですか？', who, a.name)
      : tr('映像ファイル「{0}」を削除します。元に戻せません。よろしいですか？', a.name);
    const usage = (a.used_in_program_count ?? 0) > 0 ? tr('\n\nこのファイルは {0} 本の映像で使われています。削除するとその映像が正しく流れなくなります。', a.used_in_program_count) : '';
    if (!confirm(msg + usage)) return;
    const token = tokenStore.getAccess();
    const doDelete = (force: boolean) =>
      fetch(`${apiBase}/assets/${a.id}${force ? '?force=true' : ''}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    try {
      let res = await doDelete(false);
      if (res.status === 409) {
        let detail = tr('このファイルは使われています。');
        try { const j = await res.json(); detail = j.detail || j.title || detail; } catch { /* noop */ }
        // ★S269: マシンで流している最中のファイルは消せない（サーバーが拒否する）。確認を出さずに理由だけ伝える。
        if (cannotDelete(detail)) { alert(detail); return; }
        if (!confirm(tr('{0}\n\n使っている映像が正しく流れなくなりますが、削除しますか？', detail))) return;
        res = await doDelete(true);
      }
      if (!res.ok) {
        let detail = '';
        try { detail = (await res.json()).detail ?? ''; } catch { /* noop */ }
        alert(failText(res.status, detail));
        return;
      }
      setAssets((prev) => prev.filter((x) => x.id !== a.id));
      setJustUploaded((prev) => (prev?.id === a.id ? null : prev));
      setLastMade((prev) => (prev?.assetId === a.id ? null : prev));
      setActionError(null);
      void fetchAll();
    } catch {
      alert(failText());
    }
  };

  const q = search.trim().toLowerCase();
  const fp = useMemo(() => programs.filter((p) => !q || p.name.toLowerCase().includes(q)), [programs, q]);
  const fa = useMemo(() => assets.filter((a) => !q || a.name.toLowerCase().includes(q)), [assets, q]);
  const ownerLabel = (cid: string, name?: string) => (isSuperAdmin && cid !== myCid ? (name || cid) : null);

  const blank = { programs: loadFailed.programs && !seen.programs, assets: loadFailed.assets && !seen.assets }; // 一度も読めていない
  const changeOwner = (k: 'self' | 'customer') => {
    if (k === ownerNow.current) return;
    ownerNow.current = k;
    reqSeq.current += 1;
    setPrograms([]);
    setAssets([]);
    setLoading(true);
    setLoadFailed(NEITHER);
    setSeen(NEITHER);
    startPick(null);
    setOwnerTab(k);
  };
  const startPick = (k: DeleteKind | null) => { setPicking(k); setPicked(new Set()); };
  const toggle = (id: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  // 探す言葉で隠れているものは、選んでいても数えない・消さない
  const pickable = picking === 'asset' ? fa : fp;
  const pickedNow = pickable.filter((x) => picked.has(x.id));
  const pickAll = () => setPicked(pickedNow.length === pickable.length ? new Set() : new Set(pickable.map((x) => x.id)));
  const askDelete = () => {
    if (!picking || pickedNow.length === 0) return;
    const ids = new Set(pickedNow.map((x) => x.id));
    setRemoving({
      kind: picking,
      items: picking === 'program'
        ? fp.filter((p) => ids.has(p.id)).map((p) => ({ id: p.id, name: p.name, thumb: p.scene_previews?.[0]?.thumbnail_url ?? null, owner: ownerLabel(p.customer_id, p.customer_name) }))
        : fa.filter((a) => ids.has(a.id)).map((a) => ({ id: a.id, name: a.name, thumb: a.thumbnail_url ?? null, owner: ownerLabel(a.customer_id, a.customer_name) })),
    });
  };
  const pickBar = picking && (
    <PickBar kind={picking} picked={pickedNow.length} total={pickable.length} onAll={pickAll} onDelete={askDelete} onClose={() => startPick(null)} />
  );

  const failedCard = (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-card border bg-card px-6 py-8 text-sm text-muted-foreground">
      {tr('読み込めませんでした。')}
      <Button variant="outline" onClick={() => { setLoading(true); void fetchAll(); }}>{tr('もう一度読み込む')}</Button>
    </div>
  );
  const loadingLine = (
    <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{tr('読み込んでいます…')}</div>
  );

  return (
    <AppShell title={tr('映像')}>
      <div className="flex w-full flex-col gap-6">
        {/* 映像を追加する */}
        <section className={cn('flex flex-col gap-4 rounded-card border bg-card p-5 sm:p-[22px]', !can.operate && 'hidden')}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-[17px] font-bold">{tr('映像を追加する')}</h2>
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                {tr('パソコンの動画・画像ファイルを選ぶと、そのままマシンで流せる映像になります（1.4GBまで）。')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <input ref={fileInputRef} type="file" accept="video/*,image/*" onChange={handleFileSelect} className="hidden" />
              <Button onClick={() => !uploading && fileInputRef.current?.click()} disabled={uploading}>
                {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
                {uploading ? tr('追加しています… {0}%', uploadProgress) : tr('ファイルを選んで追加する')}
              </Button>
              <Button asChild variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal py-2 text-left sm:min-h-10">
                <Link href="/programs/new"><Layers />{tr('複数の映像をつなげて1本にする')}</Link>
              </Button>
              <Button variant="outline" onClick={() => setPlayFor('')}>
                <Play />{tr('マシンで流す')}
              </Button>
            </div>
          </div>
          {uploading && (
            <div className="h-2 w-full overflow-hidden rounded-full bg-secondary" aria-hidden="true">
              <div className="h-full bg-primary transition-all" style={{ width: `${uploadProgress}%` }} />
            </div>
          )}
          {uploadError && <div role="alert" className="rounded-[10px] border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm font-bold text-destructive [overflow-wrap:anywhere]">{uploadError}</div>}
          {justUploaded && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-primary/40 bg-primary/5 px-4 py-3.5">
              <span className="min-w-0 text-[15px] font-bold [overflow-wrap:anywhere]">{tr('「{0}」を追加しました。（この種類のファイルはマシンでは流せません）', justUploaded.name)}</span>
            </div>
          )}
          {notice && (
            <div role="status" className="rounded-[10px] border border-ok/30 bg-ok/5 px-4 py-3 text-sm font-bold text-ok">{notice}</div>
          )}
          {lastMade && lastMade.owner === ownerTab && (() => {
            // ★S271: 準備中はボタンを出さない。準備が終わったら「この映像をマシンで流す」を出す
            const lp = programs.find((x) => x.id === lastMade.id);
            const ready = !!lp && !lp.processing && lp.has_media !== false;
            return ready ? (
              <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-ok/40 bg-ok/5 px-4 py-3.5">
                <span className="min-w-0 text-[15px] font-bold text-ok [overflow-wrap:anywhere]">{tr('「{0}」の準備ができました。マシンで流せます。', lastMade.name)}</span>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => setPlayFor(lastMade.id)}><Play />{tr('この映像をマシンで流す')}</Button>
                  <Button variant="ghost" onClick={() => setLastMade(null)}>{tr('あとで')}</Button>
                </div>
              </div>
            ) : (
              <div role="status" className="flex items-center gap-2.5 rounded-[10px] border border-warn/30 bg-warn/5 px-4 py-3.5 text-[15px] font-bold text-warn">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{tr('「{0}」を追加しました。いまマシン向けに変換しています（30秒ほど）。終わると、ここに「マシンで流す」ボタンが出ます。', lastMade.name)}</span>
              </div>
            );
          })()}
          {actionError && <div role="alert" className="rounded-[10px] border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm font-bold text-destructive [overflow-wrap:anywhere]">{actionError}</div>}
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-[240px] flex-1 sm:max-w-md">
            <SearchBox value={search} onChange={setSearch} placeholder={tr('映像の名前で探す')} />
          </div>
          {isSuperAdmin && (
            <div className="inline-flex rounded-[10px] border bg-card p-1" role="group" aria-label={tr('表示する映像')}>
              {(['self', 'customer'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => changeOwner(k)}
                  aria-pressed={ownerTab === k}
                  className={cn('min-h-[40px] rounded-lg px-4 text-sm font-bold', ownerTab === k ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground')}
                >
                  {k === 'self' ? tr('自社') : tr('顧客')}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* マシンで流せる映像 */}
        <section className="flex flex-col gap-3">
          <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-2">
            <h2 className="text-[17px] font-bold">{tr('マシンで流す映像{0}', seen.programs && tr('（{0}本）', fp.length.toLocaleString('ja-JP')))}</h2>
            {canDelete && seen.programs && fp.length > 0 && picking !== 'program' && (
              <Button variant="outline" className="max-sm:px-3" onClick={() => startPick('program')}><Trash2 />{tr('まとめて削除')}</Button>
            )}
          </div>
          {loading && !seen.programs ? loadingLine : blank.programs ? failedCard : fp.length === 0 ? (
            <div className="rounded-card border bg-card px-6 py-8 text-center text-sm text-muted-foreground">
              {programs.length === 0 ? tr('まだ映像がありません。上の「ファイルを選んで追加する」から始めてください。') : tr('「{0}」に当てはまる映像はありません。', search)}
            </div>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
              {fp.map((p) => {
                const owner = ownerLabel(p.customer_id, p.customer_name);
                const thumbs = p.scene_previews ?? [];
                const on = picked.has(p.id);
                // ファイル名は、映像の名前と違う時だけ出す
                return (
                  <li key={p.id} className={cn('relative flex flex-col overflow-hidden rounded-card border bg-card', picking === 'program' && on && 'border-primary ring-2 ring-primary')}>
                    {picking === 'program' && (
                      <button type="button" role="checkbox" aria-checked={on} aria-label={p.name} onClick={() => toggle(p.id)}
                        className="absolute inset-0 z-10 rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground">
                        <PickMark on={on} className="absolute left-3 top-3" />
                      </button>
                    )}
                    <Link href={`/programs/${p.id}`} tabIndex={picking === 'program' ? -1 : undefined} className="relative block aspect-video bg-[#111111]">
                      {thumbs.length > 0 ? (
                        <div className="absolute inset-0 flex">
                          {thumbs.map((scene, i) => (
                            <div key={scene.scene_id} className="relative h-full min-w-0 flex-1 border-r border-black/30 last:border-r-0">
                              {scene.thumbnail_url ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img src={scene.thumbnail_url} alt={tr('{0}つ目', i + 1)} className="absolute inset-0 h-full w-full object-cover" />
                              ) : (
                                <div className="absolute inset-0 flex items-center justify-center text-white/50">
                                  {scene.asset_type === 'video' ? <Film className="h-7 w-7" /> : <ImageIcon className="h-7 w-7" />}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center text-xs text-white/60">{tr('映像がまだ入っていません')}</div>
                      )}
                    </Link>
                    <div className="flex flex-1 flex-col gap-1 p-3">
                      <div className="flex items-start gap-1">
                        <Link href={`/programs/${p.id}`} tabIndex={picking === 'program' ? -1 : undefined} title={p.name} className="line-clamp-3 min-w-0 flex-1 text-[13px] font-bold leading-snug [overflow-wrap:anywhere] hover:underline">{p.name}</Link>
                        {can.operate && picking !== 'program' && canRename(p) && (
                          <button type="button" onClick={() => setRenameFor(p)} aria-label={tr('「{0}」の名前を変える', p.name)} title={tr('名前を変える')}
                            className="-my-3 -mr-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-accent hover:text-foreground">
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                      {owner && <span className="truncate text-xs text-muted-foreground">{owner}</span>}
                      <span className="line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                        {fmtDuration(getProgramTotalSec(p.scene_previews, p.total_duration_sec) * 1000)}
                        {(p.scene_count ?? 0) > 1 && tr('・{0}本をつなげた映像', p.scene_count)}
                      </span>
                      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
                        {p.has_media === false ? (
                          <span className="text-[13px] font-bold text-destructive">{tr('映像が入っていません（流せません）')}</span>
                        ) : p.published && p.processing ? (
                          <span className="inline-flex items-center gap-1 text-[13px] font-bold text-warn">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />{tr('準備中（30秒ほど）')}
                          </span>
                        ) : p.published ? can.operate && (
                          <Button variant="outline" size="sm" className={cn('w-full px-2 max-sm:h-auto max-sm:min-h-[44px] max-sm:gap-1 max-sm:whitespace-normal max-sm:px-1 max-sm:py-1.5 max-sm:text-[13px] max-sm:leading-tight', picking === 'program' && 'invisible')} onClick={() => setPlayFor(p.id)}><Play />{tr('マシンで流す')}</Button>
                        ) : (
                          <span className="text-[13px] text-muted-foreground">{tr('作成中（まだ流せません）')}</span>
                        )}
                        {can.operate && !p.published && (p.scene_count ?? thumbs.length) > 0 && (
                          <Link href={`/programs/${p.id}`} tabIndex={picking === 'program' ? -1 : undefined} className="text-sm font-bold underline-offset-4 hover:underline">{tr('開いて仕上げる →')}</Link>
                        )}
                        {can.operate && !p.published && (p.scene_count ?? thumbs.length) === 0 && (
                          <Link href={`/programs/${p.id}`} tabIndex={picking === 'program' ? -1 : undefined} className="text-sm font-bold underline-offset-4 hover:underline">{tr('開いて映像を入れる →')}</Link>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {picking === 'program' && pickBar}
        </section>

        {/* 追加した映像ファイル */}
        <section className="flex flex-col gap-3">
          <div>
            <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-2">
              <h2 className="text-[17px] font-bold">{tr('追加した映像ファイル{0}', seen.assets && tr('（{0}件）', fa.length.toLocaleString('ja-JP')))}</h2>
              {canDelete && seen.assets && fa.length > 0 && picking !== 'asset' && (
                <Button variant="outline" onClick={() => startPick('asset')}><Trash2 />{tr('まとめて削除')}</Button>
              )}
            </div>
            <p className="mt-1 text-[13px] text-muted-foreground">{tr('追加したファイルは、そのまま上の「マシンで流す映像」に加わります。マシンで流している映像のファイルは削除できません。')}</p>
          </div>
          {!seen.assets ? (seen.programs && (loading ? loadingLine : failedCard)) : fa.length === 0 ? (
            <div className="rounded-card border bg-card px-6 py-8 text-center text-sm text-muted-foreground">{tr('追加したファイルはまだありません。')}</div>
          ) : (
            <ul className="flex flex-col divide-y rounded-card border bg-card">
              {fa.map((a) => {
                const owner = ownerLabel(a.customer_id, a.customer_name);
                return (
                  <li key={a.id} className={cn('relative flex flex-wrap items-center gap-3 px-4 py-3', picking === 'asset' && picked.has(a.id) && 'bg-primary/5')}>
                    {picking === 'asset' && (
                      <button type="button" role="checkbox" aria-checked={picked.has(a.id)} aria-label={a.name} onClick={() => toggle(a.id)}
                        className="flex items-center after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-foreground">
                        <PickMark on={picked.has(a.id)} />
                      </button>
                    )}
                    <div className="flex h-12 w-20 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[#111111]">
                      {a.thumbnail_url ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={a.thumbnail_url} alt="" className="h-full w-full object-cover" />
                      ) : a.type === 'video' ? <Film className="h-5 w-5 text-white/50" /> : <ImageIcon className="h-5 w-5 text-white/50" />}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="break-all text-[15px] font-bold">{a.name}</span>
                      <span className="text-[13px] text-muted-foreground">
                        {a.type === 'video' ? tr('動画') : a.type === 'image' || a.type === 'gif' ? tr('画像') : a.type}
                        ・{fmtBytes(a.size)}{a.duration_ms ? `・${fmtDuration(a.duration_ms)}` : ''}
                        {owner ? `・${owner}` : ''}
                        ・{a.used_in_program_count > 0 ? tr('{0}本の映像で使用中', a.used_in_program_count) : tr('まだ使われていません')}
                        ・{fmtRelative(a.created_at)}
                        {a.processing && <span className="font-bold text-warn">{tr('・準備中（30秒ほど）')}</span>}
                      </span>
                    </div>
                    {picking !== 'asset' && can.operate && <div className="flex shrink-0 items-center gap-1 max-sm:basis-full">
                      {(a.type === 'video' || a.type === 'image' || a.type === 'gif') && (a.used_in_program_count ?? 0) === 0 && (
                        <Button variant="outline" onClick={() => makePlayable(a)} disabled={making === a.id}>
                          {making === a.id && <Loader2 className="animate-spin" />}
                          {tr('マシンで流せる映像にする')}
                        </Button>
                      )}
                      {canDelete && <button
                        type="button"
                        className="min-h-[44px] rounded-[10px] px-3 text-sm text-muted-foreground hover:bg-destructive/5 hover:text-destructive"
                        onClick={() => deleteAsset(a)}
                      >
                        {tr('削除')}
                      </button>}
                    </div>}
                  </li>
                );
              })}
            </ul>
          )}
          {picking === 'asset' && pickBar}
        </section>
      </div>

      {removing && (
        <BulkDeleteDialog
          kind={removing.kind}
          items={removing.items}
          onClose={() => setRemoving(null)}
          onDeleted={(gone) => {
            // 追加したばかりのものを消したら、上の「追加しました」も片付ける
            if (lastMade && (gone.includes(lastMade.id) || gone.includes(lastMade.assetId))) setLastMade(null);
            if (justUploaded && gone.includes(justUploaded.id)) setJustUploaded(null);
            startPick(null);
            void fetchAll();
          }}
        />
      )}

      {renameFor && (
        <RenameProgramDialog
          key={renameFor.id}
          program={renameFor}
          onClose={() => setRenameFor(null)}
          onDone={(name) => { setPrograms((ps) => ps.map((x) => (x.id === renameFor.id ? { ...x, name } : x))); setLastMade((m) => (m?.id === renameFor.id ? { ...m, name } : m)); setRenameFor(null); }}
        />
      )}

      {/* ★S271: この画面のまま、映像を選んでマシンで流す（中身は /play と同じ手順） */}
      {playFor !== null && (
        <PlayDialog
          programId={playFor || undefined}
          onClose={() => { if (playFor) setLastMade(null); setPlayFor(null); fetchAll(); }}
        />
      )}
    </AppShell>
  );
}
