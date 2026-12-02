import type { ReactElement } from 'react';
import { ClipboardEdit, FileUp, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { AlertBanner } from '../components/common/AlertBanner';

export interface LandingPageProps {
  readonly deletionConfirmedMessage: string | null;
  readonly sessionExpiredNotice: string | null;
  readonly onStartUpload: () => void;
  readonly onStartManual: () => void;
}

export function LandingPage({
  deletionConfirmedMessage,
  sessionExpiredNotice,
  onStartUpload,
  onStartManual,
}: LandingPageProps): ReactElement {
  return (
    <div className="space-y-8">
      {deletionConfirmedMessage !== null && (
        <AlertBanner variant="success" title="Session Deleted">
          {deletionConfirmedMessage}
        </AlertBanner>
      )}
      {sessionExpiredNotice !== null && (
        <AlertBanner variant="warning" title="Session Expired">
          {sessionExpiredNotice}
        </AlertBanner>
      )}

      <section className="rounded-3xl border border-[#D7F0E2] bg-white p-6 shadow-xs sm:p-10">
        <div className="inline-flex items-center gap-2 rounded-full bg-[#D7F0E2] px-3.5 py-1 text-xs font-semibold text-[#236B4D]">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          <span>Complete Blood Count (CBC) Assistant</span>
        </div>

        <h1 className="mt-4 font-[var(--font-heading)] text-3xl font-extrabold tracking-tight text-[#17251F] sm:text-4xl">
          Medical reports, made understandable.
        </h1>

        <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#3C5247]">
          Clario helps you review your CBC laboratory values in plain language. Every number is
          compared strictly against the reference range printed on your own report—never guessed
          universal norms—and paired with neutral questions you can bring to your clinician.
        </p>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={onStartUpload}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#236B4D] px-5 py-3.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1B543C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236B4D]"
          >
            <FileUp className="h-4 w-4" aria-hidden="true" />
            <span>Upload CBC PDF Report</span>
          </button>

          <button
            type="button"
            onClick={onStartManual}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#236B4D] bg-[#F8FAF8] px-5 py-3.5 text-sm font-semibold text-[#236B4D] transition hover:bg-[#D7F0E2]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236B4D]"
          >
            <ClipboardEdit className="h-4 w-4" aria-hidden="true" />
            <span>Enter Values Manually</span>
          </button>
        </div>
      </section>

      <section
        aria-label="Privacy and safety guarantees"
        className="grid grid-cols-1 gap-4 sm:grid-cols-3"
      >
        <div className="rounded-2xl border border-[#D7F0E2] bg-white p-5">
          <Lock className="h-5 w-5 text-[#236B4D]" aria-hidden="true" />
          <h2 className="mt-3 font-[var(--font-heading)] text-base font-bold text-[#17251F]">
            Temporary & Private
          </h2>
          <p className="mt-1.5 text-sm text-[#3C5247]">
            Report data is kept only in temporary application memory—never in browser{' '}
            <code>localStorage</code>—and you can remove an active session from app memory at any
            time.
          </p>
        </div>

        <div className="rounded-2xl border border-[#D7F0E2] bg-white p-5">
          <ShieldCheck className="h-5 w-5 text-[#236B4D]" aria-hidden="true" />
          <h2 className="mt-3 font-[var(--font-heading)] text-base font-bold text-[#17251F]">
            Deterministic Range Check
          </h2>
          <p className="mt-1.5 text-sm text-[#3C5247]">
            Comparison statuses (Below, Within, Above, or Not Assessed) come strictly from
            deterministic rules using your lab’s own reference range.
          </p>
        </div>

        <div className="rounded-2xl border border-[#D7F0E2] bg-white p-5">
          <Sparkles className="h-5 w-5 text-[#236B4D]" aria-hidden="true" />
          <h2 className="mt-3 font-[var(--font-heading)] text-base font-bold text-[#17251F]">
            Educational Only
          </h2>
          <p className="mt-1.5 text-sm text-[#3C5247]">
            Clario does not diagnose conditions, predict diseases, or replace a qualified healthcare
            professional.
          </p>
        </div>
      </section>

      <AlertBanner variant="info" title="Important Medical Notice">
        Clario does not diagnose or replace a healthcare professional. Always review laboratory
        results and clinical decisions with your doctor or qualified care team.
      </AlertBanner>
    </div>
  );
}
