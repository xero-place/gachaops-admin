'use client';

// S408: 振込先の入力（顧客の設定と、運営が記録するときの両方で使う）
import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePageT } from '@/i18n/usePageT';
import { payoutDict } from '@/i18n/ns/payout';
import { loadBanks, loadBranches, searchEntries, type PayoutInput, type ZenginEntry } from '@/lib/payout';

const EMPTY: PayoutInput = {
  bank_code: '', bank_name: '', branch_code: '', branch_name: '',
  account_type: 'ordinary', account_number: '', holder_kana: '',
};

export function PayoutAccountForm({
  onSubmit, onCancel, submitLabel, busy, errors, error,
}: {
  onSubmit: (v: PayoutInput) => void;
  onCancel: () => void;
  submitLabel: string;
  busy: boolean;
  errors: Record<string, string>;
  error: string | null;
}) {
  const t = usePageT(payoutDict);
  const [v, setV] = useState<PayoutInput>(EMPTY);
  const [banks, setBanks] = useState<ZenginEntry[]>([]);
  const [branches, setBranches] = useState<ZenginEntry[]>([]);
  const [bankQuery, setBankQuery] = useState('');
  const [branchQuery, setBranchQuery] = useState('');
  const [openList, setOpenList] = useState<'bank' | 'branch' | null>(null);

  useEffect(() => { void loadBanks().then(setBanks); }, []);
  useEffect(() => {
    let cancelled = false;
    setBranches([]);
    if (/^\d{4}$/.test(v.bank_code)) void loadBranches(v.bank_code).then((b) => { if (!cancelled) setBranches(b); });
    return () => { cancelled = true; };
  }, [v.bank_code]);

  const bankHits = useMemo(() => (openList === 'bank' ? searchEntries(banks, bankQuery) : []), [banks, bankQuery, openList]);
  const branchHits = useMemo(() => (openList === 'branch' ? searchEntries(branches, branchQuery) : []), [branches, branchQuery, openList]);

  const set = (k: keyof PayoutInput, x: string) => setV((p) => ({ ...p, [k]: x }));
  const pickBank = (b: ZenginEntry) => {
    setV((p) => ({ ...p, bank_code: b.c, branch_code: '' }));
    setBankQuery(b.n); setBranchQuery(''); setOpenList(null);
  };
  const pickBranch = (b: ZenginEntry) => {
    setV((p) => ({ ...p, branch_code: b.c }));
    setBranchQuery(b.n); setOpenList(null);
  };
  // コードを手で入れたとき、一覧にあれば名前を入れる
  // 銀行を変えたら、支店は入れ直してもらう
  const onBankCode = (x: string) => {
    const c = x.replace(/\D/g, '').slice(0, 4);
    const hit = c.length === 4 ? banks.find((b) => b.c === c) : undefined;
    setV((p) => ({ ...p, bank_code: c, branch_code: '' }));
    if (hit) setBankQuery(hit.n);
    setBranchQuery('');
  };
  const onBranchCode = (x: string) => {
    const c = x.replace(/\D/g, '').slice(0, 3);
    const hit = c.length === 3 ? branches.find((b) => b.c === c) : undefined;
    setV((p) => ({ ...p, branch_code: c }));
    if (hit) setBranchQuery(hit.n);
  };
  // 名前を手で書き換えたら、前に選んだコードは消す（名前とコードが食い違わないように）
  const onBankName = (x: string) => {
    setBankQuery(x);
    setV((p) => ({ ...p, bank_code: '', branch_code: '' }));
    setBranchQuery('');
    setOpenList('bank');
  };
  const onBranchName = (x: string) => {
    setBranchQuery(x);
    setV((p) => ({ ...p, branch_code: '' }));
    setOpenList('branch');
  };

  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (formRef.current && !formRef.current.contains(e.target as Node)) setOpenList(null); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const err = (k: string) => (errors[k] ? <p className="mt-1 text-xs text-red-700 dark:text-red-400">{errors[k]}</p> : null);
  const label = 'mb-1 block truncate text-xs text-muted-foreground';

  return (
    <form
      ref={formRef}
      className="space-y-3"
      onSubmit={(e) => { e.preventDefault(); if (!busy) onSubmit({ ...v, bank_name: bankQuery.trim(), branch_name: branchQuery.trim() }); }}
    >
      <p className="text-xs text-muted-foreground">{t.enterLead}</p>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start gap-2">
        <div className="relative">
          <label className={label}>{t.bank}</label>
          <Input
            value={bankQuery}
            onChange={(e) => onBankName(e.target.value)}
            onFocus={() => setOpenList('bank')}
            autoComplete="off"
          />
          {bankHits.length > 0 && <Suggest items={bankHits} onPick={pickBank} />}
          <p className="mt-1 text-[11px] text-muted-foreground">{t.bankHint}</p>
          {err('bank_name')}
        </div>
        <div>
          <label className={label}>{t.bankCode}</label>
          <Input value={v.bank_code} onChange={(e) => onBankCode(e.target.value)} inputMode="numeric" autoComplete="off" />
          {err('bank_code')}
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start gap-2">
        <div className="relative">
          <label className={label}>{t.branch}</label>
          <Input
            value={branchQuery}
            onChange={(e) => onBranchName(e.target.value)}
            onFocus={() => setOpenList('branch')}
            autoComplete="off"
          />
          {branchHits.length > 0 && <Suggest items={branchHits} onPick={pickBranch} />}
          {err('branch_name')}
        </div>
        <div>
          <label className={label}>{t.branchCode}</label>
          <Input value={v.branch_code} onChange={(e) => onBranchCode(e.target.value)} inputMode="numeric" autoComplete="off" />
          {err('branch_code')}
        </div>
      </div>
      {v.bank_code === '9900' && <p className="rounded-md bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">{t.yuchoHint}</p>}
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start gap-2">
        <div>
          <label className={label}>{t.number}</label>
          <Input value={v.account_number} onChange={(e) => set('account_number', e.target.value.replace(/[^\d０-９]/g, '').slice(0, 7))} inputMode="numeric" autoComplete="off" />
          <p className="mt-1 text-[11px] text-muted-foreground">{t.numberHint}</p>
          {err('account_number')}
        </div>
        <div>
          <label className={label}>{t.type}</label>
          <select
            value={v.account_type}
            onChange={(e) => set('account_type', e.target.value)}
            className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="ordinary">{t.ordinary}</option>
            <option value="checking">{t.checking}</option>
          </select>
        </div>
      </div>
      <div>
        <label className={label}>{t.holder}</label>
        <Input value={v.holder_kana} onChange={(e) => set('holder_kana', e.target.value)} autoComplete="off" />
        <p className="mt-1 text-[11px] text-muted-foreground">{t.holderHint}</p>
        {err('holder_kana')}
      </div>
      {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>{t.back}</Button>
        <Button type="submit" disabled={busy}>
          {busy ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />{t.sending}</> : submitLabel}
        </Button>
      </div>
    </form>
  );
}

function Suggest({ items, onPick }: { items: ZenginEntry[]; onPick: (x: ZenginEntry) => void }) {
  return (
    <ul className="absolute left-0 right-0 z-20 mt-1 max-h-60 overflow-auto rounded-md border bg-popover py-1 text-sm shadow-md">
      {items.map((x) => (
        <li key={x.c}>
          <button
            type="button"
            onMouseDown={(e) => { e.preventDefault(); onPick(x); }}
            className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left hover:bg-accent"
          >
            <span className="min-w-0 truncate">{x.n}</span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{x.c}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
