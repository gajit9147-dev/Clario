import { useState, type ReactElement } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { PdfDropzone } from '../../components/upload/PdfDropzone';
import { validatePdfFile } from '../../utils/validation';

export interface ReportUploadScreenProps {
  readonly isUploading: boolean;
  readonly serverError: string | null;
  readonly onUploadPdf: (file: File) => Promise<void>;
  readonly onSwitchToManual: () => void;
}

export function ReportUploadScreen({
  isUploading,
  serverError,
  onUploadPdf,
  onSwitchToManual,
}: ReportUploadScreenProps): ReactElement {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const [isValidating, setIsValidating] = useState(false);

  async function handleFileSelection(file: File | null): Promise<void> {
    setClientError(null);
    setSelectedFile(file);
    if (file === null) {
      return;
    }

    setIsValidating(true);
    const validation = await validatePdfFile(file);
    setIsValidating(false);
    if (!validation.valid) {
      setClientError(validation.error);
      setSelectedFile(null);
    }
  }

  async function handleSubmit(): Promise<void> {
    setClientError(null);
    const validation = await validatePdfFile(selectedFile);
    if (!validation.valid || selectedFile === null) {
      setClientError(validation.error ?? 'Please select a valid PDF file.');
      return;
    }
    await onUploadPdf(selectedFile);
  }

  const displayError = clientError ?? serverError;
  // One live region that is always mounted: screen readers announce text changes inside a region
  // that already exists, but often miss a status element that appears together with its text.
  const statusMessage = isUploading
    ? 'Uploading the PDF and extracting CBC values. This can take up to a minute for scanned files.'
    : isValidating
      ? 'Checking the selected file.'
      : selectedFile !== null
        ? `${selectedFile.name} is ready. Choose Extract CBC Values to continue.`
        : '';

  return (
    <section className="space-y-6 rounded-3xl border border-[#D7F0E2] bg-white p-6 shadow-xs sm:p-8">
      <div>
        <h1 className="font-[var(--font-heading)] text-2xl font-bold text-[#17251F]">
          Upload CBC Report (PDF)
        </h1>
        <p className="mt-1.5 text-sm text-[#3C5247]">
          Upload a digital PDF copy of your Complete Blood Count report. You will review and confirm
          all extracted values before analysis runs.
        </p>
      </div>

      <PdfDropzone
        selectedFileName={selectedFile?.name ?? null}
        selectedFileSizeBytes={selectedFile?.size ?? null}
        isUploading={isUploading || isValidating}
        onFileSelected={(file) => {
          void handleFileSelection(file);
        }}
      />

      <p role="status" aria-live="polite" className="sr-only">
        {statusMessage}
      </p>

      {isUploading && (
        <div className="flex items-center gap-3 rounded-xl border border-[#D7F0E2] bg-[#F8FAF8] p-4 text-sm text-[#17251F]">
          <Loader2 className="h-5 w-5 animate-spin text-[#236B4D]" aria-hidden="true" />
          <span>Uploading PDF and extracting CBC observations...</span>
        </div>
      )}

      {displayError !== null && (
        <AlertBanner variant="error" title="Upload Could Not Be Completed">
          {displayError}
        </AlertBanner>
      )}

      <AlertBanner variant="info" title="About Scanned PDFs">
        Scanned image-only PDFs (up to 5 pages) are read with OCR on the server. OCR can misread
        digits, units and ranges, so every value stays unverified until you check it against your
        original report. Unclear lines are listed for you instead of being guessed.
      </AlertBanner>

      <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={onSwitchToManual}
          disabled={isUploading}
          className="text-left text-sm font-semibold text-[#236B4D] underline underline-offset-2 hover:text-[#1B543C] disabled:opacity-50"
        >
          Prefer to type values manually?
        </button>

        <button
          type="button"
          disabled={isUploading || isValidating || selectedFile === null}
          onClick={() => {
            void handleSubmit();
          }}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#236B4D] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#1B543C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236B4D] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          <span>{isUploading ? 'Extracting...' : 'Extract CBC Values'}</span>
        </button>
      </div>
    </section>
  );
}
