import { Flow } from '@/components/ui/flow';
import { cn } from '@/lib/utils';

interface Item { label: string; value: string | null; unit?: string }

// 桁が増えたら字を小さくして、2つ目と重ならないようにする
const size = (n: number) =>
  n <= 8 ? 'text-[clamp(32px,10.5vw,40px)] sm:text-[52px]'
    : n <= 10 ? 'text-[clamp(26px,9vw,36px)] sm:text-[52px]'
      : n <= 12 ? 'text-[clamp(20px,7vw,28px)] sm:text-[42px]'
        : 'text-[clamp(17px,5.6vw,22px)] sm:text-[34px]';

/** いちばん見せたい数字と、その横に添える数字 */
export function Headline({ main, side }: { main: Item; side?: Item }) {
  const n = (main.value ?? '').length;
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-4 sm:gap-x-14">
      <div className="flex flex-col gap-2 sm:gap-3">
        <span className="text-sm text-muted-foreground">{main.label}</span>
        <span className={cn('-ml-0.5 whitespace-nowrap font-bold tracking-tight tabular-nums', size(n), 'leading-none')}><Flow text={main.value ?? '—'} /></span>
      </div>
      {side && (
        <div className="flex flex-col justify-between gap-2 sm:gap-3">
          <span className="text-sm text-muted-foreground">{side.label}</span>
          <span className={cn('whitespace-nowrap font-bold tracking-tight tabular-nums', n > 10 ? 'text-lg' : 'text-2xl', 'leading-none sm:pb-0.5 sm:text-[32px] sm:leading-none')}>
            <Flow text={side.value ?? '—'} />
            {side.value !== null && side.unit && <span className="ml-1 text-sm font-normal leading-none tracking-normal text-muted-foreground">{side.unit}</span>}
          </span>
        </div>
      )}
    </div>
  );
}

/** グラフの中身の切り替え */
export function Switch<T extends string>({ value, options, onChange }: {
  value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void;
}) {
  return (
    <div className="-my-2 flex gap-5">
      {options.map(([k, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          onClick={() => onChange(k)}
          className="group flex min-h-[44px] items-center text-[13px]"
        >
          <span className={cn('border-b-2 pb-1', value === k ? 'border-foreground font-bold' : 'border-transparent text-muted-foreground group-hover:text-foreground')}>{label}</span>
        </button>
      ))}
    </div>
  );
}
