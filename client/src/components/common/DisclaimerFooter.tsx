import type { ReactElement } from 'react';
import { ShieldAlert } from 'lucide-react';

export function DisclaimerFooter(): ReactElement {
  return (
    <footer className="mt-12 border-t border-[#D7F0E2] bg-white">
      <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 py-5 text-xs text-[#3C5247] sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-start gap-2 sm:items-center">
          <ShieldAlert
            className="mt-0.5 h-4 w-4 shrink-0 text-[#236B4D] sm:mt-0"
            aria-hidden="true"
          />
          <p>
            <strong>Medical Disclaimer:</strong> Clario provides educational explanations only. It
            does not diagnose diseases, recommend treatment, or replace a qualified healthcare
            professional.
          </p>
        </div>
        <span className="shrink-0 font-medium text-[#236B4D]">Clario CBC MVP</span>
      </div>
    </footer>
  );
}
