import { Button } from '@/components/ui/button';
import type { PriceProblem } from '@/lib/price-rule';

export function PriceProblemNote({ problem, action, busy, onFix }: {
  problem: PriceProblem; action?: string; busy?: boolean; onFix: () => void;
}) {
  return (
    <div role="alert" className="border-l-4 border-red-600 py-0.5 pl-3.5 text-sm dark:border-red-500">
      <p className="font-bold text-red-700 dark:text-red-400">{problem.title}</p>
      {problem.lines.map((l) => <p key={l}>{l}</p>)}
      {action && (
        <Button size="sm" className="mt-3 h-auto min-h-9 whitespace-normal py-2" disabled={busy} onClick={onFix}>{action}</Button>
      )}
    </div>
  );
}
