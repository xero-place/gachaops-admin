import { useLocale } from '@/store/useLocale';
import { cn } from '@/lib/utils';

export interface DayValue { date: string; value: number }

const day = (iso: string) => Number(iso.slice(8, 10));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// 吹き出しが画面の外へ出ないよう、端に近い棒では内側へ寄せる
const side = (r: number) => (r < 1 / 3 ? 0 : r > 2 / 3 ? 2 : 1);
const ON_PHONE = ['max-sm:left-0', 'max-sm:left-1/2 max-sm:-translate-x-1/2', 'max-sm:right-0'];
const ON_WIDE = ['sm:left-0', 'sm:left-1/2 sm:-translate-x-1/2', 'sm:right-0'];

/** 日ごとの棒。今日だけ色を付ける。スマホは最後の7日（phone で変える）。触れるとその日の数字が出る */
export function DayBars({ data, format, today, monthly = false, className, phone = 7 }: {
  data: DayValue[]; format: (v: number) => string; today: string; monthly?: boolean; className?: string; phone?: number;
}) {
  const en = useLocale((s) => s.locale) === 'en';
  const month = (iso: string) => Number(iso.slice(5, 7));
  const isNow = (iso: string) => (monthly ? today.startsWith(iso) : iso === today);
  const monthDay = (iso: string) => monthly ? (en ? `${MON[month(iso) - 1]} ${iso.slice(0, 4)}` : `${iso.slice(0, 4)}年${month(iso)}月`) : (en ? `${MON[month(iso) - 1]} ${day(iso)}` : `${month(iso)}月${day(iso)}日`);
  const step = Math.ceil(data.length / 16);
  const onPhone = Math.min(phone, data.length);
  const phoneStep = Math.ceil(onPhone / (onPhone > 14 ? 5 : 7));
  const last = data.length - 1;
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <ol className={cn('flex h-[190px] items-stretch', className)}>
      {data.map((d, i) => {
        const fromEnd = last - i;
        return (
          <li
            key={d.date}
            tabIndex={0}
            aria-label={`${monthDay(d.date)} ${format(d.value)}`}
            className={cn('group relative flex min-w-0 flex-1 flex-col outline-none', fromEnd >= onPhone && 'max-sm:hidden')}
          >
            <span className="relative flex-1 border-b">
              <span
                className={cn(
                  'absolute bottom-0 left-0 w-[62%] max-w-[24px] rounded-t-[2px] transition-colors sm:max-w-[20px]',
                  isNow(d.date) ? 'bg-primary' : 'bg-foreground/20 group-hover:bg-foreground/40 group-focus:bg-foreground/40',
                )}
                style={{ height: `${(Math.max(d.value, 0) / max) * 84}%` }}
              />
              <span
                className={cn(
                  'pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded-lg bg-foreground px-2.5 py-1 text-xs font-bold tabular-nums text-background group-hover:block group-focus:block',
                  ON_PHONE[side((onPhone - fromEnd - 0.5) / onPhone)], ON_WIDE[side((i + 0.5) / data.length)],
                )}
              >
                {monthDay(d.date)}　{format(d.value)}
              </span>
            </span>
            <span
              className={cn(
                'flex h-7 items-end whitespace-nowrap text-xs',
                isNow(d.date) ? 'font-bold' : 'text-muted-foreground',
                data.length > 20 && fromEnd === 0 && 'sm:justify-end',
                onPhone > 14 && fromEnd === 0 && 'max-sm:justify-end',
                fromEnd % phoneStep !== 0 && 'max-sm:invisible',
                fromEnd % step !== 0 && 'sm:invisible',
                fromEnd % (step * 2) !== 0 && 'sm:max-xl:invisible',
              )}
            >
              {monthly ? (en ? MON[month(d.date) - 1] : `${month(d.date)}月`) : isNow(d.date) ? (en ? 'Today' : '今日') : day(d.date) === 1 || i === 0 ? (en ? monthDay(d.date) : `${month(d.date)}/${day(d.date)}`) : en ? day(d.date) : `${day(d.date)}日`}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
