import type { ReactElement } from 'react';
import { ArrowDownCircle, ArrowUpCircle, CheckCircle2, HelpCircle } from 'lucide-react';
import type { ComparisonStatus } from '../../types/api';

const STATUS_CONFIG: Record<
  ComparisonStatus,
  {
    readonly label: string;
    readonly classes: string;
    readonly Icon: typeof CheckCircle2;
  }
> = {
  WITHIN_RANGE: {
    label: 'Within Range',
    classes: 'bg-[#D7F0E2] text-[#17251F] border-[#9ED5B7]',
    Icon: CheckCircle2,
  },
  BELOW_RANGE: {
    label: 'Below Range',
    classes: 'bg-amber-50 text-amber-900 border-amber-200',
    Icon: ArrowDownCircle,
  },
  ABOVE_RANGE: {
    label: 'Above Range',
    classes: 'bg-rose-50 text-rose-900 border-rose-200',
    Icon: ArrowUpCircle,
  },
  NOT_ASSESSED: {
    label: 'Not Assessed',
    classes: 'bg-slate-100 text-slate-800 border-slate-300',
    Icon: HelpCircle,
  },
};

export interface StatusBadgeProps {
  readonly status: ComparisonStatus;
}

export function StatusBadge({ status }: StatusBadgeProps): ReactElement {
  const { label, classes, Icon } = STATUS_CONFIG[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${classes}`}
      data-status={status}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
