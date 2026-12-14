'use client';

// S408: 設定 >「売上のお振込先」。キャッシュレス決済を使う顧客だけに出す。
// 入力・変更できるのは顧客の管理者だけ。お客様が入力した口座は、運営が確かめるまで使わない。
import { useCallback, useEffect, useState } from 'react';
import { Landmark, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { usePageT } from '@/i18n/usePageT';
import { payoutDict } from '@/i18n/ns/payout';
import { PayoutAccountForm } from '@/components/domain/payout-account-form';
import {
  accountLine, dayLabel, errorText, fieldErrors, payoutApi, typeLabel,
  type PayoutAccount, type PayoutInput, type PayoutState,
} from '@/lib/payout';

export function PayoutAccountSection() {
  const t = usePageT(payoutDict);
  const [st, setSt] = useState<PayoutState | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [mode, setMode] = useState<'view' | 'choose' | 'form'>('view');
  const [choice, setChoice] = useState<'shared' | 'enter' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const s = await payoutApi.get();
      setSt(s);
      setLoadError(false);
      setMode(s.needs_answer && s.can_edit ? 'choose' : 'view');
    } catch {
      setLoadError(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // 売上の画面のお知らせから来たとき（#payout）は、この欄まで動かす
  useEffect(() => {
    if (!st?.eligible || typeof window === 'undefined' || window.location.hash !== '#payout') return;
    document.getElementById('payout')?.scrollIntoView({ block: 'start' });
  }, [st?.eligible]);

  // 読み込めないとき（キャッシュレス決済を使っていない顧客もいるので）欄ごと出さない
  if (loadError || !st || !st.eligible) return null;

  const start = () => { setError(null); setErrors({}); };
  const decide = async () => {
    if (!choice) return;
    if (choice === 'enter') { start(); setMode('form'); return; }
    setBusy(true); start();
    try { const s = await payoutApi.shared(); setSt(s); setMode('view'); }
    catch (e) { setError(errorText(e, t.loadFailed)); }
    finally { setBusy(false); }
  };
  const submit = async (v: PayoutInput) => {
    setBusy(true); start();
    try { const s = await payoutApi.save(v); setSt(s); setMode('view'); }
    catch (e) { setErrors(fieldErrors(e)); setError(errorText(e, t.loadFailed)); }
    finally { setBusy(false); }
  };

  const current = st.active;
  const sharedOnly = !current && st.answer === 'shared';

  return (
    <Card id="payout" className="scroll-mt-20">
      <CardHeader>
        <CardTitle className="text-sm flex items-center gap-2"><Landmark className="h-3.5 w-3.5" />{t.title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">{t.desc}</p>

        {mode === 'choose' && (
          <div className="space-y-2">
            {st.rejected && (
              <p className="rounded-md bg-muted/50 px-3 py-2 text-xs leading-relaxed">
                {t.rejectedNote(dayLabel(st.rejected.created_at, t.ja), st.rejected.last3)}
              </p>
            )}
            {(['shared', 'enter'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setChoice(c)}
                className={`block w-full rounded-md border px-4 py-3 text-left transition-colors ${choice === c ? 'border-foreground' : 'hover:bg-accent/50'}`}
              >
                <span className="block text-sm font-medium">{c === 'shared' ? t.chooseShared : t.chooseEnter}</span>
                <span className="block text-xs text-muted-foreground mt-0.5">{c === 'shared' ? t.chooseSharedDesc : t.chooseEnterDesc}</span>
              </button>
            ))}
            {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
            <div className="flex justify-end pt-1">
              <Button onClick={() => void decide()} disabled={busy || !choice}>
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t.decide}
              </Button>
            </div>
          </div>
        )}

        {mode === 'form' && (
          <PayoutAccountForm
            onSubmit={(v) => void submit(v)}
            onCancel={() => { start(); setMode(st.needs_answer ? 'choose' : 'view'); }}
            submitLabel={t.register}
            busy={busy}
            errors={errors}
            error={error}
          />
        )}

        {mode === 'view' && (
          <div className="space-y-4">
            {st.pending && (
              <div className="space-y-2">
                <State tone="warn">{t.statePending}</State>
                <AccountRows a={st.pending} label={t.newAccount} />
                <div className="grid grid-cols-[7em_minmax(0,1fr)] gap-x-3 text-sm">
                  <span className="text-muted-foreground">{t.currentAccount}</span>
                  <span className="min-w-0 break-words">{current ? accountLine(current, t.ja) : sharedOnly ? t.currentShared : '—'}</span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {current ? t.pendingNoteActive : sharedOnly ? t.pendingNoteShared : t.pendingNoteNone}
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">{t.pendingWarn}</p>
              </div>
            )}

            {!st.pending && st.rejected && (
              <p className="rounded-md bg-muted/50 px-3 py-2 text-xs leading-relaxed">
                {t.rejectedNote(dayLabel(st.rejected.created_at, t.ja), st.rejected.last3)}
              </p>
            )}

            {!st.pending && current && (
              <div className="space-y-2">
                <State tone="ok">{t.stateActive}</State>
                <AccountRows a={current} />
                {current.decided_at && <p className="text-xs text-muted-foreground">{t.registeredOn(dayLabel(current.decided_at, t.ja))}</p>}
              </div>
            )}

            {!st.pending && !current && st.answer === 'shared' && (
              <div className="space-y-1">
                <State tone="ok">{t.stateShared}</State>
                <p className="text-xs text-muted-foreground">{t.sharedNote(dayLabel(st.answered_at, t.ja))}</p>
              </div>
            )}

            {st.can_edit ? (
              <div className="flex justify-end">
                <Button variant="outline" onClick={() => { start(); setMode('form'); }}>
                  {st.rejected && !current && !st.pending ? t.reenter : sharedOnly ? t.enterToChange : t.change}
                </Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">{!st.pending && !current && st.answer !== 'shared' ? t.notYetViewOnly : t.viewOnly}</p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function State({ tone, children }: { tone: 'ok' | 'warn'; children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone === 'ok' ? 'bg-green-700' : 'bg-amber-600'}`} />
      {children}
    </p>
  );
}

function AccountRows({ a, label }: { a: PayoutAccount; label?: string }) {
  const t = usePageT(payoutDict);
  const rows: [string, string][] = [
    [t.kBank, `${a.bank_name}（${a.bank_code}）`],
    [t.kBranch, `${a.branch_name}（${a.branch_code}）`],
    [t.kAccount, `${typeLabel(a.account_type, t.ja)}　＊＊＊＊${a.last3}`],
    [t.kHolder, a.holder_kana],
  ];
  return (
    <div className="space-y-1">
      {label && <p className="text-xs text-muted-foreground">{label}</p>}
      <dl className="grid grid-cols-[7em_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        {rows.map(([k, x]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="min-w-0 break-words">{x}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
