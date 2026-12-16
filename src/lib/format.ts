import { formatDistanceToNow } from 'date-fns';
import { ja, enUS } from 'date-fns/locale';
import { useLocale } from '@/store/useLocale';

// 現在の表示言語を非リアクティブに取得（lib はフックを使えないため getState で読む）。
function currentLocale(): 'ja' | 'en' {
  try {
    return useLocale.getState().locale === 'en' ? 'en' : 'ja';
  } catch {
    return 'ja';
  }
}

export function fmtYen(amount: number): string {
  return '¥' + amount.toLocaleString('ja-JP');
}

// S409b: 注文の金額。ドルの注文（米国の台）はセントから $1.00 の形で出す。それ以外は fmtYen と同じ
export function fmtOrderAmount(o: { amount_yen: number; currency?: string | null; amount_minor?: number | null }): string {
  if (o.currency === 'usd' && typeof o.amount_minor === 'number') {
    return '$' + (o.amount_minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return fmtYen(o.amount_yen);
}

// 日時は、見ているパソコンの時刻の設定にかかわらず日本時間で出す
const jstParts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function fmtDate(s: string | null | undefined, withTime = true): string {
  if (!s) return '-';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  const p: Record<string, string> = {};
  for (const x of jstParts.formatToParts(d)) p[x.type] = x.value;
  const day = `${p.year}/${p.month}/${p.day}`;
  return withTime ? `${day} ${p.hour}:${p.minute}` : day;
}

export function fmtRelative(s: string | null | undefined): string {
  if (!s) return '-';
  try {
    return formatDistanceToNow(new Date(s), { locale: currentLocale() === 'en' ? enUS : ja, addSuffix: true });
  } catch {
    return s;
  }
}

export function fmtBytes(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  return (bytes / 1024 / 1024 / 1024).toFixed(1) + ' GB';
}

export function fmtDuration(ms: number | null): string {
  if (ms === null) return '-';
  const s = Math.round(ms / 1000);
  if (s < 60) return currentLocale() === 'en' ? `${s}s` : `${s}秒`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  return `${m}:${String(rs).padStart(2, '0')}`;
}

export const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];
