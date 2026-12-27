import { useLocale } from '@/store/useLocale';
import { cn } from '@/lib/utils';

export interface DayValue { date: string; value: number }

const day = (iso: string) => Number(iso.slice(8, 10));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 日ごとの棒。今日だけ色を付ける。スマホは最後の7日。触れるとその日の数字が出る */
export function DayBars({ data, format, today, monthly = false }: {
  data: DayValue[]; format: (v: number) => string; today: string; monthly?: boolean;
}) {
  const en = useLocale((s) => s.locale) === 'en';
  const month = (iso: string) => Number(iso.slice(5, 7));
  const isNow = (iso: string) => (monthly ? today.startsWith(iso) : iso === today);
  const monthDay = (iso: string) => monthly ? (en ? `${MON[month(iso) - 1]} ${iso.slice(0, 4)}` : `${iso.slice(0, 4)}年${month(iso)}月`) : (en ? `${MON[month(iso) - 1]} ${day(iso)}` : `${month(iso)}月${day(iso)}日`);
  const step = Math.ceil(data.length / 16);
  const last = data.length - 1;
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <ol className="flex h-[190px] items-stretch">
      {data.map((d, i) => {
        const fromEnd = last - i;
        return (
          <li
            key={d.date}
            tabIndex={0}
            aria-label={`${monthDay(d.date)} ${format(d.value)}`}
            className={cn('group relative flex min-w-0 flex-1 flex-col outline-none', fromEnd > 6 && 'max-sm:hidden')}
          >
            <span className="relative flex-1 border-b">
              <span
                className={cn(
                  'absolute inset-x-[19%] bottom-0 rounded-t-[4px] transition-colors',
                  isNow(d.date) ? 'bg-primary' : 'bg-foreground/20 group-hover:bg-foreground/40 group-focus:bg-foreground/40',
                )}
                style={{ height: `${(Math.max(d.value, 0) / max) * 84}%` }}
              />
              <span
                className={cn(
                  'pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded-lg bg-foreground px-2.5 py-1 text-xs font-bold tabular-nums text-background group-hover:block group-focus:block',
                  fromEnd < 3 ? 'right-0' : i < 3 || (fromEnd > 3 && fromEnd < 7) ? 'left-0' : 'left-1/2 -translate-x-1/2',
                )}
              >
                {monthDay(d.date)}　{format(d.value)}
              </span>
            </span>
            <span
              className={cn(
                'flex h-6 items-end justify-center whitespace-nowrap text-xs',
                isNow(d.date) ? 'font-bold' : 'text-muted-foreground',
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
