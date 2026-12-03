import { useEffect, useRef, type ReactElement } from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';

export interface BrandHeaderProps {
  readonly showBackHome: boolean;
  readonly hasActiveSession: boolean;
  readonly isBusy: boolean;
  readonly startOverConfirmOpen: boolean;
  readonly onRequestStartOver: () => void;
  readonly onConfirmStartOver: () => void;
  readonly onCancelStartOver: () => void;
}

export function BrandHeader({
  showBackHome,
  hasActiveSession,
  isBusy,
  startOverConfirmOpen,
  onRequestStartOver,
  onConfirmStartOver,
  onCancelStartOver,
}: BrandHeaderProps): ReactElement {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const startOverRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // The confirmation is an inline alert dialog: focus moves to the safe choice (Cancel) when it
  // opens, Escape dismisses it, and focus returns to the Start Over button when it closes.
  useEffect(() => {
    if (startOverConfirmOpen) {
      cancelRef.current?.focus();
    } else if (wasOpen.current) {
      startOverRef.current?.focus();
    }
    wasOpen.current = startOverConfirmOpen;
  }, [startOverConfirmOpen]);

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
              ref={startOverRef}
              type="button"
              disabled={isBusy}
              onClick={onRequestStartOver}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD8D1] bg-white px-3 py-2 text-sm font-medium text-[#17251F] transition hover:bg-[#F8FAF8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236B4D] disabled:opacity-50"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Start Over</span>
            </button>
          )}
        </div>
      </div>

      {startOverConfirmOpen && (
        <div
          role="alertdialog"
          aria-labelledby="start-over-title"
          aria-describedby="start-over-description"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !isBusy) {
              onCancelStartOver();
            }
          }}
          className="border-t border-amber-200 bg-amber-50 px-4 py-3 sm:px-6"
        >
          <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p
              id="start-over-description"
              className="text-xs font-medium text-amber-950 sm:text-sm"
            >
              <span id="start-over-title" className="sr-only">
                Confirm starting over.{' '}
              </span>
              You have an active temporary report session. Confirm to remove this session from
              application memory and start over.
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={onConfirmStartOver}
                className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {isBusy ? 'Removing Session...' : 'Confirm & Remove Session'}
              </button>
              <button
                ref={cancelRef}
                type="button"
                disabled={isBusy}
                onClick={onCancelStartOver}
                className="rounded-lg border border-[#CBD8D1] bg-white px-3 py-1.5 text-xs font-medium text-[#17251F] hover:bg-[#F8FAF8] disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
