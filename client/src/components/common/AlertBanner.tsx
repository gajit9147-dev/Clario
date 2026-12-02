import type { ReactElement, ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

export type AlertVariant = 'error' | 'warning' | 'success' | 'info';

const VARIANT_STYLES: Record<
  AlertVariant,
  {
    readonly container: string;
    readonly Icon: typeof Info;
    readonly role: 'alert' | 'status';
  }
> = {
  error: {
    container: 'border-rose-200 bg-rose-50 text-rose-950',
    Icon: AlertCircle,
    role: 'alert',
  },
  warning: {
    container: 'border-amber-200 bg-amber-50 text-amber-950',
    Icon: AlertCircle,
    role: 'alert',
  },
  success: {
    container: 'border-[#9ED5B7] bg-[#D7F0E2] text-[#17251F]',
    Icon: CheckCircle2,
    role: 'status',
  },
  info: {
    container: 'border-[#CBD8D1] bg-white text-[#17251F]',
    Icon: Info,
    role: 'status',
  },
};

export interface AlertBannerProps {
  readonly variant: AlertVariant;
  readonly title?: string;
  readonly children: ReactNode;
}

export function AlertBanner({ variant, title, children }: AlertBannerProps): ReactElement {
  const { container, Icon, role } = VARIANT_STYLES[variant];
  return (
    <div
      role={role}
      className={`flex items-start gap-3 rounded-xl border p-4 text-sm ${container}`}
    >
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        {title !== undefined && <p className="font-semibold">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}
