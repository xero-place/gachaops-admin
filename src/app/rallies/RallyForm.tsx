'use client';

// S461: ラリーを作る・変える。名前と期間 → スタンプの場所 → ミッション → 景品 → 確認 の順に決める
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  EMPTY, MAX_DAYS, MAX_DEVICES, MAX_LABEL, MAX_MACHINES, MAX_NAME, MAX_PRIZE,
  chars, daysBetween, draftOf, errText, head, jpDate, missionBody, todayJst,
  type Candidate, type Dict, type Draft, type Group, type Mission, type Rally,
} from './shared';
import { Choice, MissionFields, draftProblem } from './MissionFields';
import { PhonePreview } from './Preview';

const fieldCls = 'flex h-11 w-full items-center rounded-[10px] border border-input bg-card px-3.5 text-[15px]';

// 選んだブース。グループなら台が 2 台以上入る
type Booth = { key: string; name: string; ids: string[]; old?: boolean };  // old は、作ったあとにグループの台が変わったブース

const selectBg = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23737373' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")";
const selectCls = cn(fieldCls, 'appearance-none pr-10 [background-position:right_14px_center] [background-repeat:no-repeat] [background-size:16px]');
const LAST = 4;

const keyOf = (ids: string[]) => [...ids].sort().join('|');

function DateField({ id, value, onChange, placeholder, en }: {
  id: string; value: string; onChange: (v: string) => void; placeholder: string; en: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="group relative">
      <div className={cn(fieldCls, 'group-focus-within:border-foreground/40 group-focus-within:ring-2 group-focus-within:ring-ring/25')}>
        {value ? jpDate(value, en) : <span className="text-muted-foreground">{placeholder}</span>}
      </div>
      <input
        ref={ref}
        id={id}
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onClick={() => { try { ref.current?.showPicker?.(); } catch { /* 古いブラウザ */ } }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </div>
  );
}

export function RallyForm({ t, en, isStaff, editing: given, customers, startAt, onSaved, onDone, onCancel }: {
  t: Dict;
  en: boolean;
  isStaff: boolean;
  editing: Rally | null;
  customers: { id: string; name: string }[];
  startAt?: string | null;  // この台のミッションから開く
  onSaved: (r: Rally) => void;  // 途中まで保存できたとき
  onDone: (r: Rally) => void;
  onCancel: () => void;
}) {
  // 作ったあとにミッションだけ保存できなかったときは、できたラリーを直す形に切り替える
  const [editing, setEditing] = useState<Rally | null>(given);
  const isNew = !given;
  const [step, setStep] = useState(startAt ? 2 : 0);
  const [open, setOpen] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});  // 触った場所だけ入る
  const [missions, setMissions] = useState<Mission[] | null>(null);
  const [missionErr, setMissionErr] = useState(false);
  const [same, setSame] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const [customerId, setCustomerId] = useState(editing?.customer_id ?? '');
  const [name, setName] = useState(editing?.name ?? '');
  const [starts, setStarts] = useState(editing?.starts_on ?? todayJst());
  const [ends, setEnds] = useState(editing?.ends_on ?? '');
  const [picked, setPicked] = useState<Booth[]>(() => (editing?.devices ?? []).map((d) => {
    const ids = d.machines?.length ? d.machines.map((x) => x.device_id) : [d.device_id];
    return { key: keyOf(ids), name: ids.length > 1 ? d.label : d.name, ids };
  }));
  const [labels, setLabels] = useState<Record<string, string>>(() => {
    const m: Record<string, string> = {};
    for (const d of editing?.devices ?? []) {
      if ((d.machines?.length ?? 0) > 1) m[keyOf(d.machines!.map((x) => x.device_id))] = d.label;
      else m[d.device_id] = d.label === head(d.name, MAX_LABEL) ? '' : d.label;
    }
    return m;
  });
  const [need, setNeed] = useState<number | null>(editing?.need ?? null);
  const [prize, setPrize] = useState(editing?.prize ?? '');
  const [cands, setCands] = useState<Candidate[] | null>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [tries, setTries] = useState(0);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const scopeId = isStaff ? customerId : '';
  const needCustomer = isStaff && !editing && !customerId;

  useEffect(() => {
    if (needCustomer) { setCands(null); return; }
    let live = true;
    setCands(null);
    setLoadErr(false);
    const q = scopeId ? `?customer_id=${encodeURIComponent(scopeId)}` : '';
    api.get<Candidate[]>(`/rallies/candidates${q}`)
      .then((r) => { if (live) setCands(r); })
      .catch(() => { if (live) setLoadErr(true); });
    setGroups(null);
    api.get<{ items?: Group[] } | Group[]>(`/device-groups?limit=200${scopeId ? `&customer_id=${encodeURIComponent(scopeId)}` : ''}`)
      .then((r) => { if (live) setGroups(Array.isArray(r) ? r : r.items ?? []); })
      .catch(() => { /* グループが読めなくても、マシンは選べる */ });
    return () => { live = false; };
  }, [scopeId, needCustomer, tries]);

  const givenId = given?.id;
  const loadMissions = () => {
    if (!givenId) return;
    setMissionErr(false);
    api.get<Mission[]>(`/rallies/${encodeURIComponent(givenId)}/missions`)
      .then(setMissions)
      .catch(() => setMissionErr(true));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(loadMissions, [givenId]);

  const byId = useMemo(() => {
    const m = new Map<string, Candidate>();
    for (const c of cands ?? []) m.set(c.device_id, c);
    for (const d of editing?.devices ?? []) {
      for (const x of d.machines?.length ? d.machines : [d]) {
        if (!m.has(x.device_id)) m.set(x.device_id, { device_id: x.device_id, name: x.name, customer_id: editing!.customer_id, busy: [] });
      }
    }
    return m;
  }, [cands, editing]);

  // ほかのラリーと期間が重なる台は選べない
  const busyFor = (c: Candidate) => c.busy.filter((b) => b.rally_id !== editing?.id
    && (!starts || !ends || (b.starts_on <= ends && b.ends_on >= starts)));

  const isBusy = (id: string) => { const c = byId.get(id); return !!c && busyFor(c).length > 0; };
  // ブースを外している間だけ「すべて」にする（外したものを戻せば、選んだ数に戻る）
  const needNow = need !== null && need < picked.length ? need : null;
  const removed = useRef(new Set<string>());
  const total = picked.reduce((n, b) => n + b.ids.length, 0);
  const labelOf = (b: Booth) => (labels[b.key] ?? '').trim() || head(b.name, MAX_LABEL);

  // ラリーそのものの内容。開いたときから変えていなければ送らない（ほかの人が直した期間や場所を戻さないため）
  const body = {
    name: name.trim(),
    starts_on: starts,
    ends_on: ends,
    devices: picked.map((b) => ({
      device_id: b.ids[0],
      label: (labels[b.key] ?? '').trim() || (b.ids.length > 1 ? head(b.name, MAX_LABEL) : null),
      more: b.ids.slice(1),
    })),
    need: needNow,
    prize: prize.trim() || null,
  };
  const sent = useRef(given ? JSON.stringify(body) : '');
  const before = useRef(new Set(given ? picked.map((b) => b.key) : []));  // 開いたときの台の組み合わせ
  const origin = useRef<Mission[] | null>(null);  // 組み合わせを変えて保存する直前のミッション。やり直しでも同じものから引き継ぐ
  const tried = useRef(new Set<string>());
  const [kept, setKept] = useState(false);  // 途中まで保存した

  // その場所のミッション。まだ触っていなければ、保存してあるものを出す
  const savedOf = (ids: string[], list = missions) => list?.find((m) => ids.includes(m.device_id))
    ?? list?.find((m) => m.machines?.some((x) => ids.includes(x.device_id)));
  const missionOf = (b: Booth): Draft => {
    const m = drafts[b.key] ? undefined : savedOf(b.ids);
    return drafts[b.key] ?? (m ? draftOf(m) : EMPTY);
  };
  const setDraft = (b: Booth, v: Partial<Draft>) => {
    setMsg(null);
    setSame(null);
    setDrafts((cur) => ({ ...cur, [b.key]: { ...missionOf(b), ...v } }));
  };
  const copyMission = (from: Booth) => {
    const { on, title, note, button, url, kind, limit } = missionOf(from);
    setDrafts((cur) => {
      const next = { ...cur };
      for (const b of picked) if (b.key !== from.key) next[b.key] = { ...missionOf(b), on, title, note, button, url, kind, limit };
      return next;
    });
    setSame(from.key);
  };

  useEffect(() => {
    if (!startAt) return;
    const b = picked.find((x) => x.ids.includes(startAt));
    if (b) setOpen(b.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAt]);

  const groupChips = useMemo(() => {
    const out: Booth[] = [];
    for (const g of groups ?? []) {
      if (editing && g.customer_id !== editing.customer_id) continue;
      const ids = (g.members ?? []).map((m) => m.device_id).filter((id) => byId.has(id));
      const key = keyOf(ids);
      if (ids.length > 1 && !out.some((x) => x.key === key)) out.push({ key, name: g.name, ids });
    }
    // 作ったあとにグループの台が変わったブースも、そのまま残せるようにする
    for (const b of picked) if (b.ids.length > 1 && !out.some((x) => x.key === b.key)) out.push({ ...b, old: groups !== null });
    return out;
  }, [groups, byId, picked, editing]);

  const isOld = (b: Booth) => groupChips.some((g) => g.key === b.key && g.old);
  // グループにまとめた台は、1 台ずつの方には出さない
  const inGroup = new Set(picked.filter((b) => b.ids.length > 1).flatMap((b) => b.ids));

  const toggle = (b: Booth) => {
    if (picked.some((x) => x.key === b.key)) {
      setMsg(null);
      b.ids.forEach((id) => removed.current.add(id));
      setPicked((p) => p.filter((x) => x.key !== b.key));
      return;
    }
    const rest = picked.filter((x) => !x.ids.some((id) => b.ids.includes(id)));
    if (rest.length >= MAX_DEVICES) { setMsg(t.errMax); return; }
    if (rest.reduce((n, x) => n + x.ids.length, b.ids.length) > MAX_MACHINES) { setMsg(t.errMaxAll); return; }
    setMsg(null);
    // 今のグループの台に入れ替えるときは、付けた名前を引き継ぐ（台の半分より多くが同じブースからだけ）
    const live = new Set((groups ?? []).map((g) => keyOf((g.members ?? []).map((m) => m.device_id).filter((id) => byId.has(id)))));
    const from = b.ids.length > 1 && groups !== null ? (editing?.devices ?? [])
      .map((d) => (d.machines ?? []).map((x) => x.device_id))
      .find((ids) => {
        const same = ids.filter((id) => b.ids.includes(id)).length;
        return ids.length > 1 && !live.has(keyOf(ids)) && same * 2 > ids.length && same * 2 > b.ids.length;
      }) : undefined;
    const label = from && labels[keyOf(from)];
    if (label && !labels[b.key]) setLabels((m) => ({ ...m, [b.key]: label }));
    // 「すべて」になったあとに別のマシンを足したら、前に選んだ数には戻さない
    if (need !== null && needNow === null && !b.ids.some((id) => removed.current.has(id))) setNeed(null);
    picked.filter((x) => !rest.includes(x)).forEach((x) => x.ids.forEach((id) => removed.current.add(id)));
    // 入れ替わる場所のミッションを引き継ぐ
    const gone = picked.filter((x) => !rest.includes(x) && known(x));
    const heir = gone.find((x) => missionOf(x).on) ?? gone[0];
    if (heir) {
      const d = missionOf(heir);
      setDrafts((cur) => ({ ...cur, [b.key]: d }));
    }
    const at = picked.findIndex((x) => !rest.includes(x));
    setPicked(at < 0 ? [...rest, b] : [...rest.slice(0, at), b, ...rest.slice(at)]);
  };

  // 開いたときの内容から変えた場所か
  const touched = (b: Booth) => {
    const d = drafts[b.key];
    if (!d) return false;
    const m = savedOf(b.ids);
    return !!d.file || tried.current.has(b.key) || JSON.stringify(missionBody(d)) !== JSON.stringify(missionBody(m ? draftOf(m) : EMPTY));
  };

  // まだ読めていないミッションは引き継がない（保存するときに読み直す）
  const known = (b: Booth) => !given || !!missions || !!drafts[b.key];

  // グループを「1台ずつ」に分ける。ミッションは同じものを引き継ぐ
  const split = (g: Booth) => {
    const at = picked.findIndex((x) => x.key === g.key);
    if (at < 0) return;
    if (picked.length - 1 + g.ids.length > MAX_DEVICES) { setMsg(t.errMax); return; }
    setMsg(null);
    const parts = g.ids.map((id) => ({ key: id, name: byId.get(id)?.name ?? '', ids: [id] }));
    const d = missionOf(picked[at]);
    if (known(picked[at])) setDrafts((cur) => ({ ...cur, ...Object.fromEntries(parts.map((p) => [p.key, d])) }));
    if (need !== null && needNow === null) setNeed(null);
    setPicked([...picked.slice(0, at), ...parts, ...picked.slice(at + 1)]);
  };
  const singles = (g: Booth) => !picked.some((b) => b.key === g.key) && g.ids.every((id) => picked.some((b) => b.key === id));
  const drop = (g: Booth) => {
    if (!singles(g)) { toggle(g); return; }
    setMsg(null);
    g.ids.forEach((id) => removed.current.add(id));
    setPicked((p) => p.filter((x) => !g.ids.includes(x.key)));
  };

  // まちがいがある段と、その言葉
  const problem = (upTo = LAST): [number, string] | null => {
    const p0 = problem0();
    if (p0) return [0, p0];
    if (upTo < 1) return null;
    const p1 = problem1();
    if (p1) return [1, p1];
    if (upTo < 2) return null;
    for (const b of picked) {
      const p = drafts[b.key] ? draftProblem(drafts[b.key], t) : null;
      if (p) { setOpen(b.key); return [2, `${labelOf(b)}　${p}`]; }
    }
    if (upTo >= 3 && chars(prize.trim()) > MAX_PRIZE) return [3, t.errPrizeLong];
    return null;
  };

  const move = (to: number) => {
    if (saving || to === step) return;
    const p = to > step ? problem(to - 1) : null;
    setMsg(p ? p[1] : null);
    setSame(null);
    const at = p ? p[0] : to;
    if (at === step) return;
    if (at === 2 && !open && picked.length) setOpen(picked[0].key);
    setStep(at);
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: 'start' }));
  };

  const problem0 = (): string | null => {
    if (needCustomer) return t.errCustomer;
    const nm = name.trim();
    if (!nm) return t.errName;
    if (chars(nm) > MAX_NAME) return t.errNameLong;
    if (!starts || !ends) return t.errDates;
    if (ends < starts) return t.errOrder;
    if (daysBetween(starts, ends) >= MAX_DAYS) return t.errDays;
    return null;
  };
  const problem1 = (): string | null => {
    if (picked.length === 0) return t.errNone;
    if (picked.length > MAX_DEVICES) return t.errMax;
    if (total > MAX_MACHINES) return t.errMaxAll;
    if (picked.some((b) => chars((labels[b.key] ?? '').trim()) > MAX_LABEL)) return t.errLabel;
    const hit = picked.flatMap((b) => b.ids).map((id) => byId.get(id)).filter((c): c is Candidate => !!c && busyFor(c).length > 0);
    if (hit.length) return t.errBusy(hit.slice(0, 5).map((c) => c.name).join('、'));
    return null;
  };

  const save = async () => {
    if (saving) return;
    const p = problem();
    if (p) { setStep(p[0]); setMsg(p[1]); return; }
    setSaving(true);
    setMsg(null);
    const moved = picked.some((b) => !before.current.has(b.key));
    if (given && moved && !origin.current) {
      // 台の組み合わせを変えると前のミッションを移すので、読めないまま先に進まない
      try {
        origin.current = await api.get<Mission[]>(`/rallies/${encodeURIComponent(given.id)}/missions`);
        if (!missions) { setMissions(origin.current); setMissionErr(false); }
      } catch (e) {
        setMsg(errText(e, t, t.errSave));
        setSaving(false);
        return;
      }
    }
    const now = JSON.stringify(body);
    let r: Rally;
    try {
      if (!editing) r = await api.post<Rally>('/rallies', body);
      else if (now === sent.current) r = editing;
      else r = await api.put<Rally>(`/rallies/${encodeURIComponent(editing.id)}`, body);
      sent.current = now;
      if (moved) before.current = new Set();
    } catch (e) {
      if (before.current.size) origin.current = null;
      setMsg(errText(e, t, t.errSave));
      setSaving(false);
      return;
    }
    try {
      await saveMissions(r);
      onDone(r);
    } catch (e) {
      setEditing(r);
      setKept(true);
      onSaved(r);
      setStep(2);
      setMsg(`${isNew ? t.errMissionNew : t.errMission}　${errText(e, t, '')}`.trim());
      setSaving(false);
    }
  };

  // 触った場所と、台の組み合わせが変わった場所だけ保存する（スタッフがスマホで直したものを消さないため）
  const saveMissions = async (r: Rally) => {
    const todo = picked.filter((b) => touched(b) || (editing && !before.current.has(b.key)));
    if (!todo.length) return;
    const root = `/rallies/${encodeURIComponent(r.id)}/missions`;
    const now = await api.get<Mission[]>(root);
    for (const b of todo) {
      const dev = r.devices.find((d) => (d.machines?.length ? d.machines : [d]).some((x) => x.device_id === b.ids[0]));
      if (!dev) continue;
      const m = touched(b) ? undefined : savedOf(b.ids, origin.current);
      let d = touched(b) ? drafts[b.key] : m ? draftOf(m) : EMPTY;
      tried.current.add(b.key);
      const url = `${root}/${encodeURIComponent(dev.device_id)}`;
      if (d.file) {
        const fd = new FormData();
        fd.append('file', d.file);
        const up = await api.post<{ url: string }>(`${url}/image`, fd);
        d = { ...d, file: null, image: up.url };
        const done = d;
        setDrafts((cur) => ({ ...cur, [b.key]: done }));
      }
      const want = missionBody(d);
      const cur = now.find((m) => m.device_id === dev.device_id);
      if (cur && (Object.keys(want) as (keyof typeof want)[]).every((k) => (cur[k] ?? null) === want[k])) continue;
      await api.put<Mission>(url, want);
    }
  };

  const shown = [...byId.values()].filter((c) => !inGroup.has(c.device_id));
  const chipCls = (on: boolean, off: boolean) => cn(
    'inline-flex min-h-11 max-w-full items-center gap-2 rounded-[10px] border-[1.5px] px-4 py-2 text-left text-sm font-bold transition-colors',
    on && 'border-primary bg-primary/5',
    !on && !off && 'border-input bg-card hover:bg-accent',
    off && 'cursor-not-allowed border-dashed border-input bg-muted font-normal text-muted-foreground',
  );
  const nameOf = (id: string) => byId.get(id)?.name ?? '';
  const needCount = needNow ?? Math.max(picked.length, 1);
  const openBooth = step === 2 ? picked.find((b) => b.key === open) : undefined;
  const openDraft = openBooth && missionOf(openBooth);
  const custName = customers.find((c) => c.id === (editing?.customer_id ?? customerId))?.name;

  const steps = [t.step1, t.step2, t.step3, t.step4, t.step5];
  const pickedGroups = groupChips.filter((g) => !g.old && (picked.some((b) => b.key === g.key) || singles(g)));

  const summary: [string, React.ReactNode, number][] = [
    ...(custName ? [[t.customer, custName, 0] as [string, React.ReactNode, number]] : []),
    [t.name, name.trim(), 0],
    [t.period, starts && ends ? t.fromTo(jpDate(starts, en), jpDate(ends, en)) : '', 0],
    [t.booths, picked.map((b, i) => <div key={b.key}>{i + 1}　{labelOf(b)}<span className="text-muted-foreground">　{t.machineNo(b.ids.map(nameOf).join('・'))}</span></div>), 1],
    [t.missionCol, missionErr ? t.loadFailed : picked.map((b) => { const d = missionOf(b); return <div key={b.key}>{labelOf(b)}　{d.on ? d.title.trim() || t.missionOn : t.missionNone}</div>; }), 2],
    [t.prize, t.needGet(needCount, prize.trim()), 3],
  ];

  return (
    <div ref={topRef} className="scroll-mt-20">
      <ol className="mb-5 flex gap-2">
        {steps.map((x, i) => (
          <li key={x} className={cn('min-w-0', i === step ? 'flex-auto sm:flex-1' : 'flex-1')}>
            <button type="button" onClick={() => move(i)} disabled={saving} aria-current={i === step ? 'step' : undefined} aria-label={`${i + 1} ${x}`}
              className="flex min-h-11 w-full flex-col items-stretch justify-start text-left">
              <span className={cn('block h-[5px] rounded-full', i <= step ? 'bg-primary' : 'bg-foreground/15')} />
              <span className={cn('mt-2 text-sm', i === step ? 'block whitespace-nowrap font-bold' : 'hidden sm:block', i > step && 'text-muted-foreground')}>{i + 1}　{x}</span>
            </button>
          </li>
        ))}
      </ol>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6 rounded-card border bg-card p-4 sm:p-7">
          {step === 0 && (
            <>
              <h2 className="text-xl font-bold break-keep [overflow-wrap:anywhere]">{t.ask1}</h2>
              {isStaff && !editing && (
                <div className="space-y-1.5">
                  <label htmlFor="rly-customer" className="text-sm font-bold">{t.customer}</label>
                  <select id="rly-customer" value={customerId} className={selectCls} style={{ backgroundImage: selectBg }}
                    onChange={(e) => { setCustomerId(e.target.value); setPicked([]); setLabels({}); setDrafts({}); setNeed(null); removed.current.clear(); setMsg(null); }}>
                    <option value="">{t.customerPick}</option>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              )}
              <div className="space-y-1.5">
                <label htmlFor="rly-name" className="text-sm font-bold">{t.rallyName}</label>
                <Input id="rly-name" value={name} maxLength={MAX_NAME * 2} placeholder={t.nameHint} onChange={(e) => { setName(e.target.value); setMsg(null); }} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="rly-starts" className="text-sm font-bold">{t.starts}</label>
                  <DateField id="rly-starts" value={starts} onChange={(v) => { setStarts(v); setMsg(null); }} placeholder={t.datePick} en={en} />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="rly-ends" className="text-sm font-bold">{t.ends}</label>
                  <DateField id="rly-ends" value={ends} onChange={(v) => { setEnds(v); setMsg(null); }} placeholder={t.datePick} en={en} />
                </div>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <h2 className="text-xl font-bold break-keep [overflow-wrap:anywhere]">{t.ask2}</h2>
              {loadErr ? (
                <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">{t.loadFailed}<Button variant="outline" onClick={() => setTries((n) => n + 1)}>{t.reload}</Button></div>
              ) : cands === null ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t.loading}</div>
              ) : (
                <>
                  {groupChips.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="text-sm font-bold">{t.groups}</div>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {groupChips.map((g) => {
                          const on = picked.some((b) => b.key === g.key) || singles(g);
                          const busy = !on && g.ids.some(isBusy);
                          const off = busy || (!on && picked.some((b) => b.ids.length > 1 && !isOld(b) && b.ids.some((id) => g.ids.includes(id))));
                          return (
                            <Choice key={g.key} on={on} disabled={off || saving} onClick={() => drop(g)} title={g.name}
                              sub={<>{g.old ? `${t.before} ` : ''}{t.machineCount(g.ids.length)}　{g.ids.map(nameOf).join('・')}{g.ids.some(isBusy) && <span className={cn('block', on && 'text-destructive')}>{t.busy}</span>}</>} />
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {(shown.length > 0 || groupChips.length === 0) && (
                    <div className="space-y-2.5">
                      <div className="text-sm font-bold">{t.machines}</div>
                      {shown.length === 0 ? (
                        <div className="text-sm text-muted-foreground">{t.noMachines}</div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {shown.map((c) => {
                            const on = picked.some((b) => b.key === c.device_id);
                            const hit = busyFor(c).length > 0;
                            const busy = !on && hit;
                            return (
                              <button key={c.device_id} type="button" onClick={() => toggle({ key: c.device_id, name: c.name, ids: [c.device_id] })}
                                disabled={busy || saving} aria-pressed={on} title={hit ? `${c.name}　${busyFor(c).map((b) => b.name).join('、')}` : c.name} className={chipCls(on, busy)}>
                                <span className="min-w-0 break-words">{c.name}</span>
                                {hit && <span className={cn('min-w-0 break-words text-xs', on && 'text-destructive')}>{t.busy}</span>}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              <div className="rounded-[12px] bg-foreground/5 p-4 sm:p-5">
                <div className="text-lg font-bold" aria-live="polite">{picked.length ? t.pickedSum(picked.length, total) : t.pickedNone}</div>
                {picked.length > 0 && <div className="mt-3 text-sm font-bold">{t.labels}</div>}
                <div className="mt-2 space-y-2.5">
                  {picked.map((b, i) => (
                    <div key={b.key} className="grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-[12px] border bg-card px-3.5 py-3">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-foreground text-sm font-bold text-background">{i + 1}</div>
                      <Input aria-label={`${b.name} ${t.labels}`} value={labels[b.key] ?? ''} maxLength={MAX_LABEL * 2} placeholder={head(b.name, MAX_LABEL)} className="col-span-2 sm:col-span-1"
                        onChange={(e) => { setLabels((m) => ({ ...m, [b.key]: e.target.value })); setMsg(null); }} />
                      <Button variant="ghost" className="col-start-3 row-start-2 px-3 sm:row-start-1" onClick={() => toggle(b)} disabled={saving}>{t.remove}</Button>
                      <div className="col-start-2 row-start-2 min-w-0 text-[13px] [overflow-wrap:anywhere] sm:col-end-4 text-muted-foreground">{t.machineNo(b.ids.map(nameOf).join('・'))}</div>
                    </div>
                  ))}
                </div>
                {pickedGroups.map((g) => {
                  const one = !singles(g);
                  return (
                    <div key={g.key} className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                      <div className="min-w-0 break-words text-sm font-bold">{t.groupStamp(g.name, g.ids.length)}</div>
                      <div className="flex overflow-hidden rounded-[10px] border" role="group" aria-label={t.groupStamp(g.name, g.ids.length)}>
                        {([[true, t.asOne], [false, t.asEach]] as const).map(([k, label]) => (
                          <button key={label} type="button" aria-pressed={one === k} disabled={saving} onClick={() => { if (one !== k) (k ? toggle : split)(g); }}
                            className={cn('min-h-11 whitespace-nowrap border-l px-4 text-sm first:border-l-0', one === k ? 'bg-foreground font-bold text-background' : 'bg-card hover:bg-accent')}>{label}</button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <h2 className="text-xl font-bold break-keep [overflow-wrap:anywhere]">{t.ask3}</h2>
              {given && missionErr ? (
                <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">{t.loadFailed}<Button variant="outline" onClick={loadMissions}>{t.reload}</Button></div>
              ) : given && !missions ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t.loading}</div>
              ) : (
                <div className="space-y-3">
                  {picked.map((b, i) => {
                    const d = missionOf(b);
                    const on = open === b.key;
                    return (
                      <div key={b.key} className="rounded-[14px] border">
                        <button type="button" aria-expanded={on} onClick={() => { setOpen(on ? null : b.key); setSame(null); }} className="flex w-full items-center gap-3 rounded-[14px] px-4 py-3.5 text-left hover:bg-accent/60">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-foreground text-sm font-bold text-background">{i + 1}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block break-words text-[15px] font-bold">{labelOf(b)}</span>
                            <span className="block break-words text-[13px] text-muted-foreground">{d.on ? d.title.trim() || t.missionOn : t.missionNone}</span>
                          </span>
                          <ChevronDown className={cn('h-5 w-5 shrink-0 text-muted-foreground transition-transform', on && 'rotate-180')} />
                        </button>
                        {on && <MissionFields id={b.key.replace(/\W/g, '_')} d={d} t={t} onChange={(v) => setDraft(b, v)} onSame={picked.length > 1 ? () => copyMission(b) : undefined} />}
                        {on && same === b.key && <div role="status" className="px-5 pb-5 text-sm">{t.sameDone(picked.length)}</div>}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <h2 className="text-xl font-bold break-keep [overflow-wrap:anywhere]">{t.ask4}</h2>
              {picked.length <= 6 ? (
                <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(130px,1fr))]">
                  {Array.from({ length: picked.length }, (_, i) => picked.length - i).map((k) => (
                    <Choice key={k} on={needCount === k} title={<span className="text-xl">{t.count(k)}</span>} sub={k === picked.length ? t.needEvery : t.needOf(k, picked.length)}
                      onClick={() => { removed.current.clear(); setNeed(k === picked.length ? null : k); }} />
                  ))}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label htmlFor="rly-need" className="text-sm font-bold">{t.need}</label>
                  <select id="rly-need" value={needNow ?? ''} className={cn(selectCls, 'sm:max-w-[260px]')} style={{ backgroundImage: selectBg }}
                    onChange={(e) => { removed.current.clear(); setNeed(e.target.value ? Number(e.target.value) : null); }}>
                    <option value="">{t.count(picked.length)}（{t.needEvery}）</option>
                    {Array.from({ length: picked.length - 1 }, (_, i) => picked.length - 1 - i).map((k) => <option key={k} value={k}>{t.count(k)}</option>)}
                  </select>
                </div>
              )}
              <div className="space-y-1.5">
                <label htmlFor="rly-prize" className="text-sm font-bold">{t.prizeName}</label>
                <Input id="rly-prize" value={prize} maxLength={MAX_PRIZE * 2} placeholder={t.prizeHint} onChange={(e) => { setPrize(e.target.value); setMsg(null); }} />
              </div>
            </>
          )}

          {step === LAST && (
            <>
              <h2 className="text-xl font-bold break-keep [overflow-wrap:anywhere]">{isNew ? t.ask5 : t.ask5Edit}</h2>
              <div className="divide-y border-y">
                {summary.map(([k, v, to]) => (
                  <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2.5 sm:grid-cols-[130px_minmax(0,1fr)_auto]">
                    <div className="col-span-2 text-sm text-muted-foreground sm:col-span-1">{k}</div>
                    <div className="min-w-0 break-words text-[15px]">{v}</div>
                    <Button variant="ghost" className="px-3" onClick={() => move(to)} disabled={saving} aria-label={`${k} ${t.edit}`}>{t.edit}</Button>
                  </div>
                ))}
              </div>
            </>
          )}

          {msg && <div role="alert" className="text-sm font-medium text-destructive">{msg}</div>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
            <Button variant="outline" onClick={() => (step ? move(step - 1) : onCancel())} disabled={saving}>{step ? t.back : kept ? t.close : t.cancel}</Button>
            <div className="flex flex-wrap gap-2.5">
              {editing && step < LAST && <Button variant="outline" onClick={() => move(step + 1)} disabled={saving}>{t.next}</Button>}
              {!editing && step < LAST ? (
                <Button onClick={() => move(step + 1)} disabled={saving}>{t.next}</Button>
              ) : (
                <Button onClick={() => void save()} disabled={saving}>
                  {saving && <Loader2 className="animate-spin" />}{saving ? t.saving : editing ? t.mSave : t.create}
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="lg:sticky lg:top-20">
          <PhonePreview t={t} en={en} name={name} ends={ends} prize={prize} need={picked.length ? needCount : 3} labels={picked.map(labelOf)}
            mission={openBooth && openDraft?.on ? { label: labelOf(openBooth), title: openDraft.title.trim(), note: openDraft.note.trim(),
              button: openDraft.url.trim() ? openDraft.button.trim() || t.openLink : '', stamp: openDraft.preview } : null} />
        </div>
      </div>
      {step > 0 && <div className="mt-4"><Button variant="ghost" onClick={onCancel} disabled={saving}>{kept ? t.close : isNew ? t.quitNew : t.quit}</Button></div>}
    </div>
  );
}
