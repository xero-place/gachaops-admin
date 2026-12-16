'use client';

// S409: 顧客の編集 >「国と入金先」（運営だけ）。この段階では保存と接続の確認だけ。
import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePageT } from '@/i18n/usePageT';
import { tokenStore } from '@/lib/token-store';
import { dayLabel } from '@/lib/payout';
import { customerMarketDict } from '@/i18n/ns/customerMarket';

export type CustomerMarket = {
  customer_id: string;
  region: 'jp' | 'us';
  stripe_route: 'platform' | 'direct';
  stripe_pk: string | null;
  stripe_rk_last4: string | null;
  has_rk: boolean;
  account_id: string | null;
  account_name: string | null;
  account_country: string | null;
  account_currency: string | null;
  livemode: boolean | null;
  verified_at: string | null;
  direct_fee_bp: number | null;
  support_email: string | null;
};

function errText(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.problem.detail || fallback : fallback;
}
function fieldErrs(e: unknown): Record<string, string> {
  const o: Record<string, string> = {};
  if (e instanceof ApiError) for (const x of e.problem.errors ?? []) if (x.field) o[x.field] = x.message;
  return o;
}

export function CustomerMarketSection({ customerId }: { customerId: string }) {
  const isStaff = tokenStore.getUser()?.role === 'lv1_super';
  if (!isStaff) return null;
  return <MarketSection customerId={customerId} />;
}

function MarketSection({ customerId }: { customerId: string }) {
  const t = usePageT(customerMarketDict);
  const [m, setM] = useState<CustomerMarket | null>(null);
  const [region, setRegion] = useState<'jp' | 'us'>('jp');
  const [route, setRoute] = useState<'platform' | 'direct'>('platform');
  const [pk, setPk] = useState('');
  const [rk, setRk] = useState('');
  const [fee, setFee] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<'save' | 'verify' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const apply = (x: CustomerMarket) => {
    setM(x);
    setRegion(x.region);
    setRoute(x.stripe_route);
    setPk(x.stripe_pk ?? '');
    setRk('');
    setFee(x.direct_fee_bp == null ? '' : String(x.direct_fee_bp / 100));
    setEmail(x.support_email ?? '');
  };

  useEffect(() => {
    api.get<CustomerMarket>(`/customers/${encodeURIComponent(customerId)}/market`)
      .then(apply)
      .catch(() => setError(t.loadFailed));
  }, [customerId, t.loadFailed]);

  if (!m) {
    return error ? <p className="text-sm text-destructive">{error}</p> : <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
  }

  const direct = region === 'us' && route === 'direct';
  const feeBp = fee.trim() === '' ? null : Math.round(Number(fee.normalize('NFKC')) * 100);
  const feeBad = direct && feeBp !== null && (!Number.isFinite(feeBp) || feeBp < 0 || feeBp > 5000);

  const save = async () => {
    setBusy('save'); setError(null); setErrors({}); setNotice(null);
    try {
      const x = await api.put<CustomerMarket>(`/customers/${encodeURIComponent(customerId)}/market`, {
        region,
        stripe_route: region === 'us' ? route : 'platform',
        stripe_pk: direct ? pk.trim() || null : null,
        stripe_rk: direct ? rk.trim() || null : null,
        direct_fee_bp: direct ? feeBp : null,
        ...(region === 'us' ? { support_email: email.trim() || null } : {}),
      });
      apply(x);
      setNotice(t.saved);
    } catch (e) { setErrors(fieldErrs(e)); setError(errText(e, t.saveFailed)); }
    finally { setBusy(null); }
  };
  const verify = async () => {
    setBusy('verify'); setError(null); setErrors({}); setNotice(null);
    // 確かめた結果だけを反映し、保存前の入力はそのまま残す
    try { setM(await api.post<CustomerMarket>(`/customers/${encodeURIComponent(customerId)}/market/verify`)); }
    catch (e) {
      setError(errText(e, t.verifyFailed));
      // 鍵が使えないと分かったときは、サーバーが前の確認結果を外すので取り直す
      api.get<CustomerMarket>(`/customers/${encodeURIComponent(customerId)}/market`).then((x) => setM(x)).catch(() => {});
    }
    finally { setBusy(null); }
  };

  const err = (k: string) => (errors[k] ? <p className="text-xs text-destructive">{errors[k]}</p> : null);

  return (
    <div className="space-y-4 border-t pt-4">
      <p className="text-sm font-medium">{t.title}</p>
      <Choice label={t.region} value={region} onChange={(v) => setRegion(v as 'jp' | 'us')} options={[['jp', t.jp], ['us', t.us]]} />
      {region === 'us' && (
        <Choice label={t.route} value={route} onChange={(v) => setRoute(v as 'platform' | 'direct')} options={[['platform', t.platform], ['direct', t.direct]]} />
      )}
      {region === 'us' && (
        <div className="space-y-1">
          <div className="grid grid-cols-[6em_minmax(0,1fr)] items-center gap-3">
            <span className="text-sm text-muted-foreground">{t.contact}</span>
            <Input
              type="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="gtchax@xeroplace.jp"
              autoComplete="off"
              spellCheck={false}
              className="min-w-0"
            />
          </div>
          {err('support_email')}
        </div>
      )}
      {direct && (
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-sm text-muted-foreground">{t.pk}</label>
            <Input value={pk} onChange={(e) => setPk(e.target.value)} autoComplete="off" spellCheck={false} />
            {err('stripe_pk')}
          </div>
          <div className="space-y-1">
            <label className="text-sm text-muted-foreground">{t.rk}</label>
            <Input
              type="password"
              value={rk}
              onChange={(e) => setRk(e.target.value)}
              placeholder={m.has_rk && m.stripe_rk_last4 ? t.rkKeep(m.stripe_rk_last4) : ''}
              autoComplete="new-password"
              data-1p-ignore=""
              data-lpignore="true"
              spellCheck={false}
            />
            {err('stripe_rk')}
          </div>
          <div className="space-y-1">
            <label className="text-sm text-muted-foreground">{t.fee}</label>
            <Input value={fee} onChange={(e) => setFee(e.target.value)} inputMode="decimal" className="max-w-[8rem]" />
            {feeBad && <p className="text-xs text-destructive">{t.feeRange}</p>}
            {err('direct_fee_bp')}
          </div>
        </div>
      )}
      {error && (
        <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {direct && m.stripe_route === 'direct' && m.has_rk && (
          <Button variant="outline" onClick={() => void verify()} disabled={busy !== null}>
            {busy === 'verify' && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}{t.verify}
          </Button>
        )}
        <Button onClick={() => void save()} disabled={busy !== null || feeBad}>
          {busy === 'save' && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}{t.saveMarket}
        </Button>
      </div>
      {direct && m.stripe_route === 'direct' && m.has_rk && (
        <div className="rounded-md border p-3 text-sm">
          {m.verified_at ? (
            <>
              <p className="flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-green-700" />{t.connected}</p>
              <dl className="mt-2 grid grid-cols-[7em_minmax(0,1fr)] gap-x-3 gap-y-1">
                <dt className="text-muted-foreground">{t.kAccount}</dt><dd className="min-w-0 break-words">{m.account_name ?? m.account_id}</dd>
                <dt className="text-muted-foreground">{t.kCountry}</dt><dd>{[m.account_country, m.account_currency?.toUpperCase()].filter(Boolean).join('・')}</dd>
                <dt className="text-muted-foreground">{t.kMode}</dt><dd>{m.livemode ? t.live : t.test}</dd>
                <dt className="text-muted-foreground">{t.kChecked}</dt><dd>{dayLabel(m.verified_at, t.ja)}</dd>
              </dl>
            </>
          ) : (
            <p className="text-muted-foreground">{t.notVerified}</p>
          )}
        </div>
      )}
    </div>
  );
}

function Choice({ label, value, onChange, options }: {
  label: string; value: string; onChange: (v: string) => void; options: [string, string][];
}) {
  return (
    <div className="grid grid-cols-[6em_minmax(0,1fr)] items-center gap-3">
      <span className="text-sm text-muted-foreground">{label}</span>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, l]) => (
          <Button key={v} type="button" size="sm" variant={value === v ? 'default' : 'outline'} aria-pressed={value === v} onClick={() => onChange(v)}>
            {l}
          </Button>
        ))}
      </div>
    </div>
  );
}
