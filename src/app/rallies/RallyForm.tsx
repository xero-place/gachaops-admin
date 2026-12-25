'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  MAX_DAYS, MAX_DEVICES, MAX_LABEL, MAX_MACHINES, MAX_NAME, MAX_PRIZE,
  chars, daysBetween, errText, head, jpDate, todayJst,
  type Candidate, type Dict, type Group, type Rally,
} from './shared';

const fieldCls = 'flex h-11 w-full items-center rounded-[10px] border border-input bg-card px-3.5 text-[15px]';

// 選んだブース。グループなら台が 2 台以上入る
type Booth = { key: string; name: string; ids: string[]; old?: boolean };  // old は、作ったあとにグループの台が変わったブース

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

export function RallyForm({ t, en, isStaff, editing, customers, onDone, onCancel }: {
  t: Dict;
  en: boolean;
  isStaff: boolean;
  editing: Rally | null;
  customers: { id: string; name: string }[];
  onDone: (r: Rally) => void;
  onCancel: () => void;
}) {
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
  }, [scopeId, needCustomer]);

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
  const grouped = picked.some((b) => b.ids.length > 1);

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
    const at = picked.findIndex((x) => !rest.includes(x));
    setPicked(at < 0 ? [...rest, b] : [...rest.slice(0, at), b, ...rest.slice(at)]);
  };

  const problem = (): string | null => {
    const nm = name.trim();
    if (!nm) return t.errName;
    if (chars(nm) > MAX_NAME) return t.errNameLong;
    if (!starts || !ends) return t.errDates;
    if (ends < starts) return t.errOrder;
    if (daysBetween(starts, ends) >= MAX_DAYS) return t.errDays;
    if (picked.length === 0) return t.errNone;
    if (picked.length > MAX_DEVICES) return t.errMax;
    if (total > MAX_MACHINES) return t.errMaxAll;
    if (picked.some((b) => chars((labels[b.key] ?? '').trim()) > MAX_LABEL)) return t.errLabel;
    if (chars(prize.trim()) > MAX_PRIZE) return t.errPrizeLong;
    const hit = picked.flatMap((b) => b.ids).map((id) => byId.get(id)).filter((c): c is Candidate => !!c && busyFor(c).length > 0);
    if (hit.length) return t.errBusy(hit.slice(0, 5).map((c) => c.name).join('、'));
    return null;
  };

  const save = async () => {
    if (saving) return;
    const p = problem();
    if (p) { setMsg(p); return; }
    setSaving(true);
    setMsg(null);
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
    try {
      const r = editing
        ? await api.put<Rally>(`/rallies/${encodeURIComponent(editing.id)}`, body)
        : await api.post<Rally>('/rallies', body);
      onDone(r);
    } catch (e) {
      setMsg(errText(e, t, t.errSave));
    } finally {
      setSaving(false);
    }
  };

  const shown = [...byId.values()].filter((c) => !inGroup.has(c.device_id));
  const chipCls = (on: boolean, off: boolean) => cn(
    'inline-flex min-h-11 max-w-full items-center gap-2 rounded-[10px] border px-4 py-2 text-left text-sm font-medium transition-colors',
    on && 'border-foreground bg-foreground text-background',
    !on && !off && 'border-input bg-card hover:bg-accent',
    off && 'cursor-not-allowed border-dashed border-input bg-transparent text-muted-foreground/70',
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{editing ? t.formEdit : t.formNew}</h2>
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={saving}>{t.back}</Button>
      </div>

      {isStaff && !editing && (
        <div className="space-y-1.5">
          <label htmlFor="rly-customer" className="text-sm font-medium">{t.customer}</label>
          <select
            id="rly-customer"
            value={customerId}
            onChange={(e) => { setCustomerId(e.target.value); setPicked([]); setLabels({}); setNeed(null); removed.current.clear(); setMsg(null); }}
            className={cn(fieldCls, 'appearance-none [background-size:16px] [background-position:right_14px_center] [background-repeat:no-repeat] pr-10')}
            style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23737373' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}
          >
            <option value="">{t.customerPick}</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 min-[1240px]:grid-cols-[minmax(0,1fr)_180px_180px]">
        <div className="space-y-1.5 sm:col-span-2 min-[1240px]:col-span-1">
          <label htmlFor="rly-name" className="text-sm font-medium">{t.name}</label>
          <Input id="rly-name" value={name} maxLength={MAX_NAME * 2} onChange={(e) => { setName(e.target.value); setMsg(null); }} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rly-starts" className="text-sm font-medium">{t.starts}</label>
          <DateField id="rly-starts" value={starts} onChange={(v) => { setStarts(v); setMsg(null); }} placeholder={t.datePick} en={en} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rly-ends" className="text-sm font-medium">{t.ends}</label>
          <DateField id="rly-ends" value={ends} onChange={(v) => { setEnds(v); setMsg(null); }} placeholder={t.datePick} en={en} />
        </div>
      </div>

      {!needCustomer && cands !== null && groupChips.length > 0 && (
        <div className="space-y-2">
          <div className="text-sm font-medium">{t.groups}</div>
          <div className="flex flex-wrap gap-2">
            {groupChips.map((g) => {
              const on = picked.some((b) => b.key === g.key);
              const busy = !on && g.ids.some(isBusy);
              const off = busy || (!on && picked.some((b) => b.ids.length > 1 && !isOld(b) && b.ids.some((id) => g.ids.includes(id))));
              return (
                <button key={g.key} type="button" onClick={() => toggle(g)} disabled={off || saving} aria-pressed={on}
                  title={g.ids.map((id) => byId.get(id)?.name ?? '').join('　')} className={chipCls(on, off)}>
                  <span className="min-w-0 break-words">{g.name}</span>
                  <span className={cn('shrink-0 text-xs font-normal', on ? 'text-background/70' : 'text-muted-foreground')}>
                    {busy ? t.busy : g.old ? `${t.before} ${t.machineCount(g.ids.length)}` : t.machineCount(g.ids.length)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!needCustomer && (cands === null || loadErr || shown.length > 0 || groupChips.length === 0) && (
        <div className="space-y-2">
          <div className="text-sm font-medium">{t.machines}</div>
          {loadErr ? (
            <div className="text-sm text-destructive">{t.loadFailed}</div>
          ) : cands === null ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t.loading}</div>
          ) : shown.length === 0 ? (
            <div className="text-sm text-muted-foreground">{t.noMachines}</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {shown.map((c) => {
                const on = picked.some((b) => b.key === c.device_id);
                const busy = !on && busyFor(c).length > 0;
                return (
                  <button
                    key={c.device_id}
                    type="button"
                    onClick={() => toggle({ key: c.device_id, name: c.name, ids: [c.device_id] })}
                    disabled={busy || saving}
                    aria-pressed={on}
                    title={busy ? `${c.name}　${busyFor(c).map((b) => b.name).join('、')}` : c.name}
                    className={chipCls(on, busy)}
                  >
                    <span className="min-w-0 break-words">{c.name}</span>
                    {busy && <span className="shrink-0 text-xs">{t.busy}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {picked.length > 0 && (
        <div className="space-y-2">
          <div className="text-sm font-medium">{t.labels}</div>
          <div className="divide-y rounded-[12px] border">
            {picked.map((b) => {
              return (
                <div key={b.key} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
                  <div className="min-w-0 break-words text-sm sm:w-48 sm:shrink-0">
                    {b.name}
                    {b.ids.length > 1 && (
                      <div className="mt-0.5 text-xs text-muted-foreground">{b.ids.map((id) => byId.get(id)?.name ?? '').join('　')}</div>
                    )}
                  </div>
                  <Input
                    aria-label={`${b.name} ${t.labels}`}
                    value={labels[b.key] ?? ''}
                    maxLength={MAX_LABEL * 2}
                    placeholder={head(b.name, MAX_LABEL)}
                    onChange={(e) => { setLabels((m) => ({ ...m, [b.key]: e.target.value })); setMsg(null); }}
                    className="sm:max-w-[260px]"
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
        <div className="space-y-1.5">
          <label htmlFor="rly-need" className="text-sm font-medium">{t.need}</label>
          <select
            id="rly-need"
            value={needNow ?? ''}
            disabled={picked.length < 2}
            onChange={(e) => { removed.current.clear(); setNeed(e.target.value ? Number(e.target.value) : null); }}
            className={cn(fieldCls, 'appearance-none [background-size:16px] [background-position:right_14px_center] [background-repeat:no-repeat] pr-10 disabled:opacity-60')}
            style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23737373' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}
          >
            <option value="">{(grouped ? t.needAllBooths : t.needAll)(Math.max(picked.length, 1))}</option>
            {Array.from({ length: Math.max(picked.length - 1, 0) }, (_, i) => picked.length - 1 - i).map((k) => (
              <option key={k} value={k}>{grouped ? t.needNBooths(k, picked.length) : t.needN(k)}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="rly-prize" className="text-sm font-medium">{t.prizeName}</label>
          <Input id="rly-prize" value={prize} maxLength={MAX_PRIZE * 2} onChange={(e) => { setPrize(e.target.value); setMsg(null); }} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t pt-5">
        <Button onClick={save} disabled={saving || needCustomer}>
          {saving && <Loader2 className="animate-spin" />}
          {saving ? t.saving : editing ? t.saveEdit : t.save}
        </Button>
        {msg && <div role="alert" className="min-w-0 text-sm text-destructive">{msg}</div>}
      </div>
    </div>
  );
}
