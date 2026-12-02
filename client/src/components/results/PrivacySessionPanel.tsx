import type { ReactElement } from 'react';
import { Clock, Lock, Trash2 } from 'lucide-react';

export interface PrivacySessionPanelProps {
  readonly sessionId: string;
  readonly expiresAt: string;
  readonly isDeleting: boolean;
  readonly onDeleteSession: () => void;
}

export function PrivacySessionPanel({
  sessionId,
  expiresAt,
  isDeleting,
  onDeleteSession,
}: PrivacySessionPanelProps): ReactElement {
  const formattedExpiry = Number.isNaN(Date.parse(expiresAt))
    ? expiresAt
    : new Date(expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <section
      aria-label="Privacy and session controls"
      className="rounded-2xl border border-[#D7F0E2] bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[#236B4D]">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <h2 className="font-[var(--font-heading)] text-base font-bold text-[#17251F]">
              Temporary Privacy Session
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-[#3C5247]">
            Your report values are held only in temporary application memory—never stored in browser{' '}
            <code>localStorage</code> or the medical knowledge database. Session{' '}
            <span className="font-mono text-[#17251F]">{sessionId.slice(0, 8)}</span> expires
            automatically around <strong>{formattedExpiry}</strong>.
          </p>
          <p className="flex items-center gap-1.5 text-xs text-[#3C5247]">
            <Clock className="h-3.5 w-3.5 text-[#236B4D]" aria-hidden="true" />
            <span>
              You can remove this active session from temporary application memory below. When
              approved knowledge is used, minimized non-identifying fields sent to Gemini are
              governed by the external provider’s retention policy.
            </span>
          </p>
        </div>

        <button
          type="button"
          disabled={isDeleting}
          onClick={onDeleteSession}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-900 transition hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700 disabled:opacity-60"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          <span>{isDeleting ? 'Removing Session...' : 'Delete Report Session'}</span>
        </button>
      </div>
    </section>
  );
}
