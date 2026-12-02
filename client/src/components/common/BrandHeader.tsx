import type { ReactElement } from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';

export interface BrandHeaderProps {
  readonly showBackHome: boolean;
  readonly hasActiveSession: boolean;
  readonly onGoHome: () => void;
}

export function BrandHeader({
  showBackHome,
  hasActiveSession,
  onGoHome,
}: BrandHeaderProps): ReactElement {
  return (
    <header className="border-b border-[#D7F0E2] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#236B4D] text-white shadow-xs">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <span className="font-[var(--font-heading)] text-lg font-bold tracking-tight text-[#17251F]">
              Clario
            </span>
            <p className="text-xs text-[#3C5247]">Medical reports, made understandable</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {hasActiveSession && (
            <span className="hidden rounded-full bg-[#D7F0E2] px-3 py-1 text-xs font-medium text-[#236B4D] sm:inline-flex">
              Temporary Session Active
            </span>
          )}
          {showBackHome && (
            <button
              type="button"
              onClick={onGoHome}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD8D1] bg-white px-3 py-2 text-sm font-medium text-[#17251F] transition hover:bg-[#F8FAF8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236B4D]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Start Over</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
