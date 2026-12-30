'use client';

/**
 * ★S271: /play と /programs（映像の画面）の両方で使う「マシンで流す」の手順。中身は /play と同じ。
 * S262m: マシンで映像を流す・止める（案内つきの手順画面）。
 *
 * ★ 新しい API は使わない。既存画面が送っているのと同じ呼び出し・同じ中身だけを使う。
 *
 * | 使う呼び出し | 既存の送り元 (file:line) | method / path | 送る中身 |
 * |---|---|---|---|
 * | 映像を流す | stores/live-control-store.ts:71（LiveControlSheet → applySwitch） | POST /devices/bulk | { device_ids, command: { type: 'play_program', payload: { program_id }, expires_at: null } } |
 * | 再生の確認 | components/domain/live-control-sheet.tsx:135 | GET /devices?limit=200 | current_program_id === program_id を 2.5秒×6回 確認 |
 * | 映像を止める（計画配信に戻す） | stores/live-control-store.ts:121-123（devices 一覧「計画配信に戻す」→ restorePlan） | POST /devices/bulk | { device_ids, command: { type: 'stop', payload: {} } } |
 * | 映像の一覧 | components/domain/live-control-sheet.tsx:81 | GET /programs?limit=100 | 公開済み(published)のみ表示 |
 * | マシン・顧客の一覧 | app/devices/page.tsx:77 / app/customers/page.tsx:80 | GET /devices?limit=200, GET /customers?limit=200 | — |
 * | グループの一覧 | app/device-groups/page.tsx:69 | GET /device-groups?limit=200 | — |
 * | グループを作る | app/device-groups/page.tsx:741, 753 (CreateGroupDialog) | POST /device-groups → PATCH /device-groups/{id} | { name, parent_id: null, linked } → { effect_enabled_default: true, add_device_ids[, master_device_id] } |
 * | 既存グループの基準を変える | app/device-groups/page.tsx:501 (EditGroupDialog) | PATCH /device-groups/{id} | { name, linked, effect_enabled_default: true, add_device_ids: [], remove_device_ids: [], master_device_id } |
 * | つなぎの映像 | app/device-groups/page.tsx:504 (EditGroupDialog) | PUT /device-groups/{id}/rest-program | { rest_program_id: string \| null }（変わったときだけ） |
 *
 * 既存の仕組みに合わせた注意:
 *   - /devices/bulk は「つながっているマシン」だけに送る（サーバー側で status == online に絞る）。
 *     つながっていないマシンは、あとで自動では反映されないので、選べないようにしている。
 *   - 同じ映像を複数台に送ると、サーバーが同じ開始時刻(play_at)を付けるため、同時に始まる。
 *   - 既存のグループの画面は顧客IDを送らない（作るのはログイン中の会社のグループ）。そのため
 *     弊社スタッフが他の顧客のグループを新しく作ることはこの画面ではせず、「この顧客として操作する」へ案内する。
 *   - ビデオウォールの分割・反映は、グループの画面の編集ダイアログにある既存の仕組みを使う（ここでは作らない）。
 */
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DoneMark } from '@/components/public/public-frame';
import {
  ChoiceRow,
  EmptyBox,
  ErrorBox,
  ListScroll,
  Loading,
  STATUS_TEXT,
  StepTitle,
  Stepper,
  WizardCard,
  WizardFooter,
  CustomerSelect,
  buildCustomerOptions,
  sortMachinesOnlineFirst,
} from '@/components/domain/wizard';
import { api, ApiError } from '@/lib/api';
import { useCan } from '@/lib/use-can';
import { useCurrentUser } from '@/lib/use-current-user';
import { friendlyError } from '@/lib/signup-admin';
import { cn } from '@/lib/utils';
import { tr } from '@/i18n/tr';
import { useLocale } from '@/store/useLocale';

interface Machine {
  id: string;
  name: string;
  serial?: string;
  status: string;
  customer_id: string;
  customer_name?: string;
  store_name?: string;
  current_program_id?: string | null;
  current_program_name?: string | null;
}
interface Customer {
  id: string;
  name: string;
}
interface Program {
  id: string;
  name: string;
  customer_id?: string;
  published?: boolean;
  processing?: boolean; // ★S270: マシン向けに変換中（準備中）。終わるまで流せない
  has_media?: boolean; // ★S271: 中に動画・画像が入っているか（false なら流すと「待機中」になるので選べない）
}

// ★S271: 選べない映像の理由（選べるなら null）
const blockedReason = (p: Program): string | null =>
  p.processing ? tr('準備中（30秒ほど）・終わると選べます') : p.has_media === false ? tr('映像が入っていません（流せません）') : null;
interface Group {
  id: string;
  customer_id?: string;
  name: string;
  linked: boolean;
  rest_program_id?: string | null;
  members: { device_id: string; is_master: boolean }[];
}

type Mode = 'each' | 'same' | 'wall' | 'stop';
type StepKey = 'customer' | 'mode' | 'machines' | 'sync' | 'program' | 'wall' | 'confirm';
type Line = { key: string; label: string; state: 'pending' | 'ok' | 'sent' | 'error'; text: string };

const asList = <T,>(r: { items?: T[] } | T[]): T[] => (Array.isArray(r) ? r : (r.items ?? []));

const STEP_LABEL: Record<StepKey, string> = {
  get customer() { return tr('顧客'); },
  get mode() { return tr('流し方'); },
  get machines() { return tr('マシン'); },
  get sync() { return tr('タイミング'); },
  get program() { return tr('映像'); },
  get wall() { return tr('並べ方'); },
  get confirm() { return tr('確認'); },
};

const MODES: { key: Mode; title: string; desc: string }[] = [
  { key: 'each', get title() { return tr('マシンごとに別々の映像を流す'); }, get desc() { return tr('1台ずつ、流す映像を選びます。'); } },
  { key: 'same', get title() { return tr('選んだマシンで同じ映像を流す'); }, get desc() { return tr('何台でも、同じ映像を流します。タイミングをそろえることもできます。'); } },
  { key: 'wall', get title() { return tr('選んだマシンをつなげて、1つの大きな映像として流す（ビデオウォール）'); }, get desc() { return tr('並べたマシンの画面をつなげて、1本の映像を分けて映します。'); } },
  // ★S269: 「映像を止める」は撤去（計画配信が無いマシンでは何も流れない「待機中」になり、戻らないため）。
];

function sendError(e: unknown): string {
  if (e instanceof ApiError) {
    const raw = `${e.problem?.detail ?? ''}`.toLowerCase();
    if (e.status === 422 && raw.includes('online')) return tr('オンラインのマシンがありませんでした。');
    if (e.status === 403) return tr('この操作をする権限がありません。');
    if (e.status === 404) return tr('映像かマシンが見つかりませんでした。');
    return tr('うまく送れませんでした。時間をおいてもう一度お試しください。');
  }
  return tr('通信できませんでした。インターネットにつながっているかを確かめてください。');
}

export function PlayWizard({ initialProgramId, onClose }: { initialProgramId?: string; onClose?: () => void } = {}) {
  const { ready, isStaff, user } = useCurrentUser();
  const { manage } = useCan();
  const ownId = user?.customer_id ?? null;

  const [machines, setMachines] = useState<Machine[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [stepIdx, setStepIdx] = useState(0);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  // B
  const [sync, setSync] = useState<boolean | null>(null);
  const [masterId, setMasterId] = useState<string>('');
  const [restId, setRestId] = useState<string>('');
  const [groupName, setGroupName] = useState('');
  // A/B(そろえない)/C
  const [saveGroup, setSaveGroup] = useState(false);
  const [saveName, setSaveName] = useState('');
  // 映像
  const [programId, setProgramId] = useState<string>('');
  const [perMachine, setPerMachine] = useState<Record<string, string>>({});
  // C
  const [rows, setRows] = useState(1);
  const [cols, setCols] = useState(2);
  // 実行
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [showOffline, setShowOffline] = useState(false);
  const [madeGroup, setMadeGroup] = useState<{ id: string; name: string; reused: boolean } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [d, c, p, g] = await Promise.all([
        api.get<{ items?: Machine[] } | Machine[]>('/devices?limit=200'),
        api.get<{ items?: Customer[] } | Customer[]>('/customers?limit=200').catch(() => [] as Customer[]),
        api.get<{ items?: Program[] } | Program[]>('/programs?limit=500').catch(() => [] as Program[]),
        api.get<{ items?: Group[] } | Group[]>('/device-groups?limit=200').catch(() => [] as Group[]),
      ]);
      setMachines(asList(d));
      setCustomers(asList(c));
      setPrograms(asList(p).filter((x) => x.published !== false));
      setGroups(asList(g).map((x) => ({ ...x, members: x.members ?? [] })));
    } catch (e) {
      setLoadError(friendlyError(e, 'load'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // ★S270: 準備中の映像がある間は、5秒ごとに映像の一覧だけ読み直す（終われば自動で選べるようになる）
  const anyProcessing = programs.some((p) => p.processing);
  useEffect(() => {
    if (!anyProcessing) return;
    const t = setInterval(async () => {
      try {
        const p = await api.get<{ items?: Program[] } | Program[]>('/programs?limit=500');
        setPrograms(asList(p).filter((x) => x.published !== false));
      } catch { /* 次の回で読み直す */ }
    }, 5000);
    return () => clearInterval(t);
  }, [anyProcessing]);
  // 準備中の映像を選んでいたら、選択を外す（流せないため）
  useEffect(() => {
    const busy = new Set(programs.filter((p) => blockedReason(p)).map((p) => p.id));
    if (busy.size === 0) return;
    setProgramId((v) => (busy.has(v) ? '' : v));
    setPerMachine((x) => {
      const ent = Object.entries(x).filter(([, v]) => busy.has(v));
      if (ent.length === 0) return x;
      const nx = { ...x };
      ent.forEach(([k]) => { nx[k] = ''; });
      return nx;
    });
    setRestId((v) => (busy.has(v) ? '' : v));
  }, [programs]);

  // ★S271: 映像の画面から開いたときは、その映像を選んだ状態で始める（あとで変えられる）
  const [presetDone, setPresetDone] = useState(false);
  useEffect(() => {
    if (presetDone || !initialProgramId || !ready || loading) return;
    const p = programs.find((x) => x.id === initialProgramId);
    setPresetDone(true);
    if (!p || blockedReason(p)) return;
    setProgramId(p.id);
    if (isStaff && p.customer_id) {
      setCustomerId(p.customer_id);
      setStepIdx(1); // 顧客は映像の持ち主で決まるので「どう流しますか？」から
    }
  }, [presetDone, initialProgramId, ready, loading, programs, isStaff]);

  // お客様のアカウントは自分の会社で固定
  useEffect(() => {
    if (ready && !isStaff && ownId) setCustomerId(ownId);
  }, [ready, isStaff, ownId]);

  const custName = useCallback(
    (id: string | null) => {
      if (!id) return '';
      if (isStaff && id === ownId) return tr('弊社');
      return customers.find((c) => c.id === id)?.name ?? machines.find((m) => m.customer_id === id)?.customer_name ?? user?.customer_name ?? '';
    },
    [customers, machines, isStaff, ownId, user],
  );
  const isOwnTenant = customerId !== null && customerId === ownId;
  // S262s: GET /customers とマシン自身の顧客情報の両方から作る（片方が欠けても空にならない）
  const locale = useLocale((x) => x.locale);
  const customerOptions = useMemo(() => buildCustomerOptions(customers, machines, ownId), [customers, machines, ownId, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  const custMachines = useMemo(
    () => sortMachinesOnlineFirst(machines.filter((m) => m.customer_id === customerId)),
    [machines, customerId],
  );
  const onlineIds = custMachines.filter((m) => m.status === 'online').map((m) => m.id);
  const custPrograms = useMemo(
    () => programs.filter((p) => !isStaff || !p.customer_id || p.customer_id === customerId),
    [programs, isStaff, customerId],
  );
  const custGroups = useMemo(() => groups.filter((g) => !isStaff || g.customer_id === customerId), [groups, isStaff, customerId]);
  const pickedMachines = custMachines.filter((m) => picked.includes(m.id));
  // S262r: 2つ以上のグループに入っているマシン（同時の再生がうまく動かない原因になる）
  const dupGroups = useMemo(() => {
    const m = new Map<string, Group[]>();
    for (const g of custGroups) for (const mem of g.members) {
      if (!m.has(mem.device_id)) m.set(mem.device_id, []);
      m.get(mem.device_id)!.push(g);
    }
    return new Map(Array.from(m.entries()).filter(([, gs]) => gs.length >= 2));
  }, [custGroups]);

  // そろえる（連動再生）で、同じマシンの組み合わせのグループが既にあれば使う
  const sameLinked = useMemo(() => {
    const want = [...picked].sort().join(',');
    return custGroups.find((g) => g.linked && g.members.map((m) => m.device_id).sort().join(',') === want) ?? null;
  }, [custGroups, picked]);
  const sameAny = useMemo(() => {
    const want = [...picked].sort().join(',');
    return custGroups.find((g) => g.members.map((m) => m.device_id).sort().join(',') === want) ?? null;
  }, [custGroups, picked]);
  // グループを作る・変えるのは管理者以上。担当者は、すでにあるグループだけを使える
  const canCreateGroup = manage && (isOwnTenant || !isStaff);
  const cannotCreateText = manage ? null : tr('そろえて流すグループがまだありません。グループは管理者が作れます。');

  const steps: StepKey[] = useMemo(() => {
    const s: StepKey[] = [];
    if (isStaff) s.push('customer');
    s.push('mode', 'machines');
    if (mode === 'same') s.push('sync');
    if (mode === 'each' || mode === 'same') s.push('program');
    if (mode === 'wall') s.push('wall');
    s.push('confirm');
    return s;
  }, [isStaff, mode]);
  const step = steps[Math.min(stepIdx, steps.length - 1)];
  const next = () => setStepIdx((i) => Math.min(i + 1, steps.length - 1));
  const back = () => setStepIdx((i) => Math.max(i - 1, 0));

  const chooseCustomer = (id: string) => {
    if (id !== customerId) {
      setPicked([]);
      setPerMachine({});
      setProgramId('');
    }
    setCustomerId(id);
  };
  const chooseMode = (m: Mode) => {
    setMode(m);
    // 既定：オンラインのマシンをすべて選ぶ
    setPicked(onlineIds);
    setSync(null);
  };
  const togglePick = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const goSync = () => {
    const firstOnline = pickedMachines.find((m) => m.status === 'online');
    setMasterId(sameLinked?.members.find((m) => m.is_master)?.device_id ?? firstOnline?.id ?? picked[0] ?? '');
    setRestId(sameLinked?.rest_program_id ?? '');
    setGroupName(`${custName(customerId)} 連動 ${picked.length}台`);
    next();
  };
  const goNextFromMachines = () => {
    // ★S271: 映像の画面から開いたときは、マシンごとの映像も最初はその映像にしておく
    if (initialProgramId && programId === initialProgramId) {
      setPerMachine((x) => {
        const nx = { ...x };
        picked.forEach((id) => { if (!nx[id]) nx[id] = initialProgramId; });
        return nx;
      });
    }
    setSaveName(`${custName(customerId)} ${picked.length}台`);
    setCols(Math.max(1, picked.length));
    setRows(1);
    if (mode === 'same') goSync();
    else next();
  };

  // ── 実行 ──
  const playOne = async (ids: string[], pid: string): Promise<{ accepted: number }> => {
    // 既存 applySwitch と同じ中身
    const r = await api.post<{ accepted_count?: number }>('/devices/bulk', {
      device_ids: ids,
      command: { type: 'play_program', payload: { program_id: pid }, expires_at: null },
    });
    return { accepted: r?.accepted_count ?? ids.length };
  };

  // 既存 LiveControlSheet と同じ方法で、再生が始まったかを確かめる
  const verify = async (pairs: { id: string; pid: string }[]) => {
    const remaining = new Map(pairs.map((p) => [p.id, p.pid]));
    for (let i = 0; i < 6 && remaining.size > 0; i++) {
      await new Promise((r) => setTimeout(r, 2500));
      try {
        const res = await api.get<{ items?: Machine[] } | Machine[]>('/devices?limit=200');
        for (const d of asList(res)) {
          const want = remaining.get(d.id);
          if (want && d.current_program_id === want) {
            remaining.delete(d.id);
            setLines((ls) => ls.map((l) => (l.key === d.id ? { ...l, state: 'ok', text: tr('再生を確認しました') } : l)));
          }
        }
      } catch {
        /* 次の回で確かめる */
      }
    }
  };

  const ensureGroup = async (linked: boolean, name: string): Promise<{ id: string; name: string; reused: boolean }> => {
    if (linked && sameLinked) {
      const currentMaster = sameLinked.members.find((m) => m.is_master)?.device_id ?? '';
      if (!manage) return { id: sameLinked.id, name: sameLinked.name, reused: true };
      if (masterId && masterId !== currentMaster) {
        // EditGroupDialog と同じ中身で保存
        await api.patch(`/device-groups/${sameLinked.id}`, {
          name: sameLinked.name,
          linked: true,
          effect_enabled_default: true,
          add_device_ids: [],
          remove_device_ids: [],
          master_device_id: masterId,
        });
      }
      if ((restId || '') !== (sameLinked.rest_program_id ?? '')) {
        await api.put(`/device-groups/${sameLinked.id}/rest-program`, { rest_program_id: restId || null });
      }
      return { id: sameLinked.id, name: sameLinked.name, reused: true };
    }
    if (!linked && sameAny) return { id: sameAny.id, name: sameAny.name, reused: true };
    // CreateGroupDialog と同じ中身で作成
    const created = await api.post<{ id: string }>('/device-groups', { name, parent_id: null, linked });
    const body: Record<string, unknown> = { effect_enabled_default: true, add_device_ids: picked };
    if (linked && masterId) body.master_device_id = masterId;
    await api.patch(`/device-groups/${created.id}`, body);
    if (linked && restId) {
      await api.put(`/device-groups/${created.id}/rest-program`, { rest_program_id: restId });
    }
    return { id: created.id, name, reused: false };
  };

  const nameOf = (id: string) => machines.find((m) => m.id === id)?.name ?? id;
  const progName = (id: string) => programs.find((p) => p.id === id)?.name ?? '';

  const run = async (onlyKeys?: string[]) => {
    setRunning(true);
    setDone(false);
    const doKey = (k: string) => !onlyKeys || onlyKeys.includes(k);
    const verifyPairs: { id: string; pid: string }[] = [];
    const setLine = (l: Line) => setLines((ls) => (ls.some((x) => x.key === l.key) ? ls.map((x) => (x.key === l.key ? l : x)) : [...ls, l]));

    if (!onlyKeys) setLines([]);

    // グループ（必要なとき）
    const needGroup = (mode === 'same' && sync) || ((mode === 'each' || mode === 'same') && !sync && saveGroup) || mode === 'wall';
    if (needGroup && doKey('group')) {
      const linked = mode === 'same' && !!sync;
      const label = linked ? tr('同時に再生するグループ') : tr('グループ');
      setLine({ key: 'group', label, state: 'pending', text: tr('準備しています…') });
      try {
        const g = await ensureGroup(linked, linked ? groupName.trim() || `${custName(customerId)} 連動` : saveName.trim() || `${custName(customerId)} ${picked.length}台`);
        setMadeGroup(g);
        setLine({ key: 'group', label: `${label}「${g.name}」`, state: 'ok', text: g.reused ? tr('同じ組み合わせの既存グループを使いました') : tr('作りました') });
      } catch (e) {
        setLine({ key: 'group', label, state: 'error', text: tr('作れませんでした：{0}', sendError(e)) });
        if (linked) {
          // 連動の準備ができなければ映像は送らない（ばらばらに始まるのを防ぐ）
          setRunning(false);
          setDone(true);
          return;
        }
      }
    }

    if (mode === 'stop') {
      if (doKey('stop')) {
        setLine({ key: 'stop', label: tr('{0}台', picked.length), state: 'pending', text: tr('止めています…') });
        try {
          const r = await api.post<{ accepted_count?: number }>('/devices/bulk', {
            device_ids: picked,
            command: { type: 'stop', payload: {} },
          });
          const n = r?.accepted_count ?? picked.length;
          setLine({ key: 'stop', label: tr('{0}台', picked.length), state: 'ok', text: tr('{0}台に「止める」を送りました（いつもの流し方に戻ります）', n) });
        } catch (e) {
          setLine({ key: 'stop', label: tr('{0}台', picked.length), state: 'error', text: tr('送れませんでした：{0}', sendError(e)) });
        }
      }
    } else if (mode === 'each') {
      for (const id of picked) {
        if (!doKey(id)) continue;
        const pid = perMachine[id];
        setLine({ key: id, label: nameOf(id), state: 'pending', text: tr('送っています…') });
        try {
          await playOne([id], pid);
          setLine({ key: id, label: nameOf(id), state: 'sent', text: tr('「{0}」を送りました（再生を確かめています）', progName(pid)) });
          verifyPairs.push({ id, pid });
        } catch (e) {
          setLine({ key: id, label: nameOf(id), state: 'error', text: tr('送れませんでした：{0}', sendError(e)) });
        }
      }
    } else if (mode === 'same') {
      const targets = onlyKeys ? picked.filter((id) => onlyKeys.includes(id)) : picked;
      if (targets.length > 0) {
        targets.forEach((id) => setLine({ key: id, label: nameOf(id), state: 'pending', text: tr('送っています…') }));
        try {
          await playOne(targets, programId);
          targets.forEach((id) => {
            setLine({ key: id, label: nameOf(id), state: 'sent', text: tr('「{0}」を送りました（再生を確かめています）', progName(programId)) });
            verifyPairs.push({ id, pid: programId });
          });
        } catch (e) {
          const msg = sendError(e);
          targets.forEach((id) => setLine({ key: id, label: nameOf(id), state: 'error', text: tr('送れませんでした：{0}', msg) }));
        }
      }
    }
    setRunning(false);
    setDone(true);
    if (verifyPairs.length > 0) {
      await verify(verifyPairs);
      setLines((ls) => ls.map((l) => (l.state === 'sent' ? { ...l, text: l.text.replace(tr('（再生を確かめています）'), tr('（まだ再生を確認できていません。少し待ってマシンの画面で確かめてください）')) } : l)));
    }
  };

  const failedKeys = lines.filter((l) => l.state === 'error').map((l) => l.key);

  const restart = () => {
    setStepIdx(isStaff ? 1 : 0);
    setMode(null);
    setPicked([]);
    setPerMachine({});
    setProgramId('');
    setSync(null);
    setSaveGroup(false);
    setLines([]);
    setDone(false);
    setMadeGroup(null);
    load();
  };

  // S262t: オンラインのマシンを先に。オフライン・未接続・メンテナンス中はたたんで表示（選べない）
  const onlineMachines = custMachines.filter((m) => m.status === 'online');
  const otherMachines = custMachines.filter((m) => m.status !== 'online');
  const renderMachine = (m: Machine) => {
                  const online = m.status === 'online';
                  const on = picked.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={!online}
                      onClick={() => togglePick(m.id)}
                      aria-pressed={on}
                      className={cn(
                        'flex min-h-[60px] w-full shrink-0 items-center gap-3.5 rounded-[10px] px-4 py-3.5 text-left transition-colors',
                        on ? 'border border-primary bg-primary/5 ring-1 ring-inset ring-primary' : 'border bg-card hover:bg-accent',
                        !online && 'cursor-not-allowed opacity-55 hover:bg-card',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'flex h-6 w-6 shrink-0 items-center justify-center rounded-md',
                          on ? 'bg-primary text-primary-foreground' : 'border-2 border-[#9CA3AF] bg-card',
                        )}
                      >
                        {on && <Check className="h-4 w-4" strokeWidth={3} />}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="break-words text-base font-bold">{m.name}</span>
                        <span className="break-words text-[13px] text-muted-foreground">
                          {STATUS_TEXT[m.status] ?? ''}
                          {m.current_program_name ? tr('・いま：{0}', m.current_program_name) : ''}
                          {!online && tr('・選べません')}
                        </span>
                        {dupGroups.has(m.id) && <span className="text-[12px] font-bold text-warn">{tr('複数のグループ')}</span>}
                      </span>
                    </button>
                  );
  };

  if (!ready || loading) return <Loading />;
  if (loadError) {
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorBox>{loadError}</ErrorBox>
        <Button variant="outline" onClick={load}>{tr('もう一度読み込む')}</Button>
      </div>
    );
  }

  const offlinePicked = pickedMachines.filter((m) => m.status !== 'online');
  const programOptions = (
    <>
      <option value="">{tr('映像を選んでください')}</option>
      {custPrograms.map((p) => (
        <option key={p.id} value={p.id} disabled={!!blockedReason(p)}>{p.processing ? tr('{0}（準備中・30秒ほど）', p.name) : p.has_media === false ? tr('{0}（映像が入っていません）', p.name) : p.name}</option>
      ))}
    </>
  );
  const selectCls = 'h-12 w-full rounded-[10px] border border-input bg-card px-3 text-base';

  return (
    <div className="flex w-full max-w-[960px] flex-col gap-6">
      <Stepper labels={steps.map((s) => STEP_LABEL[s])} step={stepIdx + 1} />
      <WizardCard>
        {step === 'customer' && (
          <>
            <StepTitle title={tr('どの顧客のマシンですか？')} lead={tr('弊社（在庫・自社）のマシンも選べます。')} />
            {customerOptions.length === 0 ? (
              <EmptyBox>{tr('マシンが見つかりませんでした。マシンの一覧を確かめてください。')}</EmptyBox>
            ) : (
              <CustomerSelect
                id="play-customer"
                label={tr('顧客')}
                value={customerId ?? ''}
                onChange={(v) => { if (v) chooseCustomer(v); else setCustomerId(null); }}
                options={customerOptions}
              />
            )}
            <WizardFooter onNext={next} nextLabel={tr('次へ')} nextDisabled={!customerId} />
          </>
        )}

        {step === 'mode' && (
          <>
            <p className="text-[15px] font-bold">
              {tr('{0}マシン：{1}台（オンライン {2}台）', isStaff ? tr('{0}の', custName(customerId)) : tr('この会社の'), custMachines.length, onlineIds.length)}
            </p>
            <StepTitle title={tr('どう流しますか？')} />
            <div className="grid gap-3 sm:grid-cols-2">
              {MODES.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => chooseMode(m.key)}
                  aria-pressed={mode === m.key}
                  className={cn(
                    'flex min-h-[112px] flex-col gap-1.5 rounded-[12px] p-5 text-left transition-colors',
                    mode === m.key ? 'border border-primary bg-primary/5 ring-1 ring-inset ring-primary' : 'border bg-card hover:bg-accent',
                  )}
                >
                  <span className="text-[17px] font-bold leading-snug">{m.title}</span>
                  <span className="text-sm leading-relaxed text-muted-foreground">{m.desc}</span>
                </button>
              ))}
            </div>
            <WizardFooter onBack={isStaff ? back : undefined} onNext={next} nextLabel={tr('次へ')} nextDisabled={!mode} />
          </>
        )}

        {step === 'machines' && (
          <>
            <StepTitle
              title={mode === 'stop' ? tr('どのマシンの映像を止めますか？') : tr('どのマシンで流しますか？')}
              lead={tr('はじめは、オンラインのマシンをすべて選んでいます。オフラインのマシンには送れないので選べません（オンラインになってから、もう一度操作してください）。')}
            />
            {dupGroups.size > 0 && (
              <div role="alert" className="flex flex-col gap-2 rounded-[10px] border border-warn/50 bg-warn/5 px-4 py-3.5 text-sm">
                <span className="font-bold leading-relaxed">{tr('同じマシンが複数のグループに入っています。同時の再生がうまく動かない原因になります。')}</span>
                <ul className="flex flex-col gap-0.5">
                  {Array.from(dupGroups.entries()).map(([did, gs]) => (
                    <li key={did}>{nameOf(did)}：{gs.map((g) => g.name).join('／')}</li>
                  ))}
                </ul>
                <Link href="/device-groups" className="self-start font-bold underline underline-offset-4 hover:text-primary">{tr('グループの画面で直す →')}</Link>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[15px] font-bold" aria-live="polite">{tr('{0}台を選択中', picked.length)}</span>
              <Button variant="outline" onClick={() => setPicked(picked.length === onlineIds.length ? [] : onlineIds)}>
                {picked.length === onlineIds.length ? tr('選択を外す') : tr('オンラインのマシンをすべて選ぶ')}
              </Button>
            </div>
            {custMachines.length === 0 ? (
              <EmptyBox>{tr('この顧客のマシンはまだありません。')}</EmptyBox>
            ) : (
              <>
                {onlineMachines.length === 0 ? (
                  <EmptyBox>{tr('いまオンラインのマシンはありません。')}</EmptyBox>
                ) : (
                  <ListScroll>{onlineMachines.map(renderMachine)}</ListScroll>
                )}
                {otherMachines.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      aria-expanded={showOffline}
                      onClick={() => setShowOffline((v) => !v)}
                      className="flex min-h-[44px] items-center gap-2 self-start rounded-[10px] px-1 text-sm font-bold text-muted-foreground hover:text-foreground"
                    >
                      <ChevronDown className={cn('h-4 w-4 transition-transform', showOffline && 'rotate-180')} aria-hidden="true" />
                      {tr('オフラインのマシン（{0}台・選べません）', otherMachines.length)}
                    </button>
                    {showOffline && <div className="flex flex-col gap-2">{otherMachines.map(renderMachine)}</div>}
                  </div>
                )}
              </>
            )}
            {mode === 'wall' && !manage && picked.length > 1 && !sameAny && <ErrorBox>{tr('グループは管理者が作れます。')}</ErrorBox>}
            {mode === 'wall' && picked.length > 0 && picked.length < 2 && <ErrorBox>{tr('ビデオウォールには2台以上を選んでください。')}</ErrorBox>}
            <WizardFooter
              onBack={back}
              onNext={goNextFromMachines}
              nextLabel={picked.length > 0 ? tr('{0}台を選んで次へ', picked.length) : tr('マシンを選んでください')}
              nextDisabled={picked.length === 0 || offlinePicked.length > 0 || (mode === 'wall' && (picked.length < 2 || (!manage && !sameAny)))}
            />
          </>
        )}

        {step === 'sync' && (
          <>
            <StepTitle title={tr('タイミングをそろえますか？')} />
            <div className="flex flex-col gap-2">
              <ChoiceRow
                selected={sync === true}
                onClick={() => setSync(true)}
                title={tr('そろえる（同じ映像を同時に再生。1台を基準にします）')}
                sub={
                  sameLinked
                    ? tr('同じマシンの組み合わせのグループ「{0}」があるので、それを使います。', sameLinked.name)
                    : !canCreateGroup
                      ? cannotCreateText ?? tr('この顧客のグループを新しく作るときは、顧客一覧の「この顧客として操作する」から行ってください。')
                      : tr('同時に再生するグループを作って流します。')
                }
              />
              <ChoiceRow selected={sync === false} onClick={() => setSync(false)} title={tr('そろえない（それぞれで再生）')} />
            </div>
            {sync === true && !sameLinked && !canCreateGroup && manage && (
              <ErrorBox>
                {tr('この画面では、弊社以外の顧客のグループを新しく作れません。顧客一覧で「この顧客として操作する」を押してから、もう一度この手順を進めてください。')}
              </ErrorBox>
            )}
            {sync === true && manage && (sameLinked || canCreateGroup) && (
              <div className="flex flex-col gap-4 rounded-xl border p-[18px]">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="p-master" className="text-sm font-bold">{tr('基準のマシン')}</label>
                  <select id="p-master" value={masterId} onChange={(e) => setMasterId(e.target.value)} className={selectCls}>
                    {pickedMachines.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>
                  <span className="text-[13px] text-muted-foreground">{tr('ほかのマシンは、このマシンに合わせて再生します。')}</span>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="p-rest" className="text-sm font-bold">{tr('つなぎの映像（任意）')}</label>
                  <select id="p-rest" value={restId} onChange={(e) => setRestId(e.target.value)} className={selectCls}>
                    <option value="">{tr('使わない（いつものつなぎの映像）')}</option>
                    {custPrograms.map((p) => (
                      <option key={p.id} value={p.id} disabled={!!blockedReason(p)}>{p.processing ? tr('{0}（準備中・30秒ほど）', p.name) : p.has_media === false ? tr('{0}（映像が入っていません）', p.name) : p.name}</option>
                    ))}
                  </select>
                </div>
                {!sameLinked && (
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="p-gname" className="text-sm font-bold">{tr('グループの名前')}</label>
                    <Input id="p-gname" value={groupName} onChange={(e) => setGroupName(e.target.value)} className="h-12 text-base" />
                  </div>
                )}
              </div>
            )}
            <WizardFooter
              onBack={back}
              onNext={next}
              nextLabel={tr('次へ')}
              nextDisabled={sync === null || (sync === true && !sameLinked && (!canCreateGroup || !groupName.trim() || !masterId))}
            />
          </>
        )}

        {step === 'program' && (
          <>
            <StepTitle title={tr('どの映像を流しますか？')} lead={tr('マシンで流せる映像だけを選べます。')} />
            {custPrograms.length === 0 ? (
              <EmptyBox>
                {tr('流せる映像がまだありません。')}<Link href="/programs" className="font-bold underline-offset-4 hover:underline">{tr('映像の画面')}</Link>{tr('で映像を作ってください。')}
              </EmptyBox>
            ) : mode === 'each' ? (
              <div className="flex flex-col gap-3">
                {pickedMachines.map((m) => (
                  <div key={m.id} className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
                    <label htmlFor={`pm-${m.id}`} className="text-[15px] font-bold sm:w-[220px] sm:shrink-0">{m.name}</label>
                    <select
                      id={`pm-${m.id}`}
                      value={perMachine[m.id] ?? ''}
                      onChange={(e) => setPerMachine((x) => ({ ...x, [m.id]: e.target.value }))}
                      className={selectCls}
                    >
                      {programOptions}
                    </select>
                  </div>
                ))}
              </div>
            ) : (
              <ListScroll>
                {custPrograms.map((p) => (
                  blockedReason(p) ? (
                    <div key={p.id} aria-disabled="true"
                      className="flex min-h-[60px] w-full shrink-0 items-center gap-3.5 rounded-[10px] border bg-card px-4 py-3.5 opacity-60">
                      <span aria-hidden="true" className="h-5 w-5 shrink-0 rounded-full border-2 border-[#9CA3AF]" />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="break-words text-base font-bold">{p.name}</span>
                        <span className="text-[13px] font-bold text-warn">{blockedReason(p)}</span>
                      </span>
                    </div>
                  ) : (
                    <ChoiceRow key={p.id} selected={programId === p.id} onClick={() => setProgramId(p.id)} title={p.name} />
                  )
                ))}
              </ListScroll>
            )}
            {!(mode === 'same' && sync) && (
              <label className={cn('flex items-start gap-3 rounded-[10px] bg-secondary px-4 py-3 text-sm', !canCreateGroup && 'opacity-60')}>
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4"
                  checked={saveGroup}
                  disabled={!canCreateGroup}
                  onChange={(e) => setSaveGroup(e.target.checked)}
                />
                <span className="flex flex-col gap-1.5">
                  <span className="font-bold">{tr('このマシンの組み合わせをグループとして保存する')}</span>
                  {!canCreateGroup ? (
                    <span className="text-muted-foreground">{!manage ? tr('グループは管理者が作れます。') : tr('弊社以外の顧客のグループは、「この顧客として操作する」から作れます。')}</span>
                  ) : sameAny ? (
                    <span className="text-muted-foreground">{tr('同じ組み合わせのグループ「{0}」がすでにあります（新しくは作りません）。', sameAny.name)}</span>
                  ) : (
                    saveGroup && <Input value={saveName} onChange={(e) => setSaveName(e.target.value)} aria-label={tr('グループの名前')} className="h-11" />
                  )}
                </span>
              </label>
            )}
            <WizardFooter
              onBack={back}
              onNext={next}
              nextLabel={tr('次へ')}
              nextDisabled={mode === 'each' ? pickedMachines.some((m) => !perMachine[m.id]) : !programId}
            />
          </>
        )}

        {step === 'wall' && (
          <>
            <StepTitle
              title={tr('マシンをどう並べますか？')}
              lead={tr('ビデオウォールの分割と反映は、グループの画面にある「ビデオウォール分割」で行います。ここでは、そのためのグループを用意します。')}
            />
            <div className="grid max-w-[360px] grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="w-rows" className="text-sm font-bold">{tr('行（たて）')}</label>
                <Input id="w-rows" type="number" min={1} max={20} value={rows} onChange={(e) => setRows(Math.max(1, Number(e.target.value) || 1))} className="h-12 text-base" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="w-cols" className="text-sm font-bold">{tr('列（よこ）')}</label>
                <Input id="w-cols" type="number" min={1} max={20} value={cols} onChange={(e) => setCols(Math.max(1, Number(e.target.value) || 1))} className="h-12 text-base" />
              </div>
            </div>
            {rows * cols !== picked.length && (
              <ErrorBox>{tr('行 × 列（{0}）を、選んだマシンの台数（{1}台）と同じにしてください。', rows * cols, picked.length)}</ErrorBox>
            )}
            <div className="flex flex-col gap-1.5">
              <div className="text-sm font-bold">{tr('並び順（左上から右へ）')}</div>
              <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(cols, 6)}, minmax(0, 1fr))` }}>
                {pickedMachines.map((m, i) => (
                  <div key={m.id} className="rounded-[10px] border bg-secondary px-3 py-2.5 text-sm">
                    <div className="text-[12px] text-muted-foreground">{tr('{0}行{1}列', Math.floor(i / cols) + 1, (i % cols) + 1)}</div>
                    <div className="truncate font-bold">{m.name}</div>
                  </div>
                ))}
              </div>
              <span className="text-[13px] text-muted-foreground">{tr('実際の割り当ては、分割したあとに「ビデオウォール分割」の画面で1枚ずつ選べます。')}</span>
            </div>
            {!canCreateGroup && !sameAny && (
              <ErrorBox>{tr('弊社以外の顧客のグループは、この画面では作れません。顧客一覧の「この顧客として操作する」から進めてください。')}</ErrorBox>
            )}
            {sameAny && <EmptyBox>{tr('同じ組み合わせのグループ「{0}」があるので、それを使います。', sameAny.name)}</EmptyBox>}
            {!sameAny && canCreateGroup && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="w-name" className="text-sm font-bold">{tr('グループの名前')}</label>
                <Input id="w-name" value={saveName} onChange={(e) => setSaveName(e.target.value)} className="h-12 text-base" />
              </div>
            )}
            <WizardFooter onBack={back} onNext={next} nextLabel={tr('次へ')} nextDisabled={rows * cols !== picked.length || (!canCreateGroup && !sameAny)} />
          </>
        )}

        {step === 'confirm' && !done && !running && (
          <>
            <StepTitle title={mode === 'stop' ? tr('この内容で映像を止めます') : tr('この内容で進めます')} lead={tr('よければ下のボタンを押してください。')} />
            <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 rounded-xl border p-[18px] text-[15px] sm:grid-cols-[160px_minmax(0,1fr)]">
              {isStaff && (<><dt className="text-muted-foreground">{tr('顧客')}</dt><dd className="font-bold">{custName(customerId)}</dd></>)}
              <dt className="text-muted-foreground">{tr('流し方')}</dt>
              <dd className="font-bold">{MODES.find((m) => m.key === mode)?.title}</dd>
              <dt className="text-muted-foreground">{tr('マシン')}</dt>
              <dd className="font-bold">{tr('{0}台（{1}）', picked.length, pickedMachines.map((m) => m.name).join('、'))}</dd>
              {mode === 'same' && (
                <>
                  <dt className="text-muted-foreground">{tr('映像')}</dt>
                  <dd className="font-bold">{progName(programId)}</dd>
                  <dt className="text-muted-foreground">{tr('タイミング')}</dt>
                  <dd className="font-bold">
                    {sync ? tr('そろえる（基準のマシン：{0}）', nameOf(masterId)) : tr('そろえない')}
                  </dd>
                </>
              )}
              {mode === 'each' && (
                <>
                  <dt className="text-muted-foreground">{tr('映像')}</dt>
                  <dd className="flex flex-col gap-0.5 font-bold">
                    {pickedMachines.map((m) => (
                      <span key={m.id}>{m.name} → {progName(perMachine[m.id])}</span>
                    ))}
                  </dd>
                </>
              )}
              {mode === 'wall' && (
                <>
                  <dt className="text-muted-foreground">{tr('並べ方')}</dt>
                  <dd className="font-bold">{tr('{0}行 × {1}列', rows, cols)}</dd>
                </>
              )}
            </dl>
            {mode === 'stop' && (
              <EmptyBox>{tr('手動で流している映像を止めて、いつもの流し方（計画配信）に戻します。')}</EmptyBox>
            )}
            {mode === 'wall' && (
              <EmptyBox>
                {tr('{0}そのあと、グループの画面で分割と反映を行います（次の画面で手順を案内します）。', sameAny ? tr('グループ「{0}」を使います。', sameAny.name) : tr('グループ「{0}」を作ります。', saveName))}
              </EmptyBox>
            )}
            <WizardFooter
              onBack={back}
              onNext={() => run()}
              nextLabel={mode === 'stop' ? tr('映像を止める') : mode === 'wall' ? tr('グループを用意する') : tr('映像を流す')}
            />
          </>
        )}

        {step === 'confirm' && (running || done) && (
          <div className="flex flex-col gap-[18px]">
            {running ? (
              <div className="flex items-center gap-3 rounded-[10px] bg-secondary px-[18px] py-4 text-[15px] font-bold" aria-live="polite">
                <Loader2 className="h-5 w-5 animate-spin" />
                {tr('送っています…（この画面を閉じないでください）')}
              </div>
            ) : (
              <div className="flex flex-col items-start gap-2">
                {failedKeys.length === 0 && <DoneMark />}
                <h2 className="text-[22px] font-bold">
                  {failedKeys.length === 0
                    ? mode === 'stop' ? tr('映像を止めました') : mode === 'wall' ? tr('グループを用意しました') : tr('映像を送りました')
                    : tr('うまくいかなかったものがあります')}
                </h2>
              </div>
            )}
            <ul className="flex flex-col divide-y rounded-[10px] border">
              {lines.map((l) => (
                <li key={l.key} className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                  <span className="text-[15px] font-bold">{l.label}</span>
                  <span
                    className={cn(
                      'text-sm',
                      l.state === 'ok' ? 'font-bold text-ok' : l.state === 'error' ? 'font-bold text-destructive' : 'text-foreground/80',
                    )}
                  >
                    {l.text}
                  </span>
                </li>
              ))}
            </ul>
            {done && mode === 'wall' && madeGroup && (
              <div className="flex flex-col gap-2 rounded-xl border p-[18px] text-[15px] leading-relaxed">
                <div className="font-bold">{tr('このあとの手順')}</div>
                <ol className="list-decimal pl-5">
                  <li>{tr('下の「グループを開く」を押す')}</li>
                  <li>{tr('グループ「{0}」の「編集」を押す', madeGroup.name)}</li>
                  <li>{tr('「ビデオウォール分割」にチェックを入れ、元の映像を選び、行に {0}、列に {1} を入れて「作成」', rows, cols)}</li>
                  <li>{tr('「分割実行」が終わったら、1枚ずつマシンを選んで「実機に反映」')}</li>
                </ol>
              </div>
            )}
            {done && (
              <div className="flex flex-wrap gap-2.5">
                {failedKeys.length > 0 && (
                  <Button className="h-12 px-6 text-[15px]" onClick={() => run(failedKeys.includes('group') ? undefined : failedKeys)}>
                    {tr('うまくいかなかったものだけもう一度試す')}
                  </Button>
                )}
                {mode === 'wall' ? (
                  <Button asChild className="h-12 px-6 text-[15px]">
                    <Link href="/device-groups">{tr('グループを開く')}</Link>
                  </Button>
                ) : (
                  <Button asChild variant="outline" className="h-12 px-6 text-[15px]">
                    <Link href={picked.length === 1 ? `/devices/${encodeURIComponent(picked[0])}` : '/devices'}>{tr('マシンの画面を開く')}</Link>
                  </Button>
                )}
                {mode !== 'wall' && madeGroup && (
                  <Button asChild variant="outline" className="h-12 px-6 text-[15px]">
                    <Link href="/device-groups">{tr('グループを開く')}</Link>
                  </Button>
                )}
                <Button variant="outline" className="h-12 px-6 text-[15px]" onClick={restart}>
                  {tr('続けて別の操作をする')}
                </Button>
                {onClose ? (
                  <Button variant="outline" className="h-12 px-6 text-[15px]" onClick={onClose}>
                    {tr('閉じる')}
                  </Button>
                ) : (
                  <Button asChild variant="outline" className="h-12 px-6 text-[15px]">
                    <Link href="/">{tr('ホームに戻る')}</Link>
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </WizardCard>
    </div>
  );
}


/** ★S272: 画面の上に開く「マシンで流す」（映像の画面・映像の詳細画面で共通） */
export function PlayDialog({ programId, onClose }: { programId?: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={tr('マシンで流す')}>
      <div className="relative my-auto w-full max-w-[1000px] rounded-card bg-background p-4 shadow-xl sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-[19px] font-bold">{tr('マシンで流す')}</h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] px-3 text-sm font-bold text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" />{tr('閉じる')}
          </button>
        </div>
        <PlayWizard key={programId || 'none'} initialProgramId={programId || undefined} onClose={onClose} />
      </div>
    </div>
  );
}
