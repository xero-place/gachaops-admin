// ホーム（弊社・お客様）で使う部品
import Link from 'next/link';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { Flow } from '@/components/ui/flow';
import { cn } from '@/lib/utils';

export interface TaskGroup { title: string; items: { href: string; icon: LucideIcon; label: string }[] }

const num = (n: number) => n.toLocaleString('ja-JP');

/** よく使う作業の1列 */
export function TaskList({ group }: { group: TaskGroup }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-[13px] text-muted-foreground">{group.title}</h3>
      <ul className="divide-y border-y md:border-b-0">
        {group.items.map((x) => (
          <li key={x.label}>
            <Link href={x.href} className="group flex min-h-[48px] items-center gap-3 py-2 text-sm font-bold leading-snug">
              <x.icon className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 underline-offset-4 group-hover:underline">{x.label}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Part({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-bold tabular-nums"><Flow text={value ?? '—'} /></dd>
    </div>
  );
}

export function Row({ label, sub, value, unit, alert = false, href }: {
  label: string; sub?: string; value: number | undefined; unit: string; alert?: boolean; href: string;
}) {
  const none = !value;
  return (
    <Link href={href} className="flex min-h-[56px] items-center gap-3 border-t py-2 transition-colors hover:bg-accent">
      <span className="min-w-0 flex-1">
        <span className={cn('block text-sm', none ? 'text-muted-foreground' : 'font-bold')}>{label}</span>
        {sub && <span className="block text-[13px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">{sub}</span>}
      </span>
      <span className={cn('shrink-0 whitespace-nowrap text-xl font-bold tabular-nums', none ? 'font-normal text-muted-foreground' : alert && 'text-destructive')}>
        <Flow text={value === undefined ? '—' : num(value)} />
        {value !== undefined && <span className="ml-1 text-sm font-normal text-muted-foreground">{unit}</span>}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
    </Link>
  );
}
