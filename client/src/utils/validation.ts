import type { ObservationDraftInput } from '../types/api';

export const MAX_PDF_SIZE_BYTES = 5 * 1024 * 1024;
export const MAX_OBSERVATIONS_PER_SESSION = 30;

export interface PdfValidationResult {
  readonly valid: boolean;
  readonly error: string | null;
}

async function readHeaderBytes(file: File): Promise<ArrayBuffer | null> {
  if (typeof file.slice !== 'function') {
    return null;
  }
  const slice = file.slice(0, 5);
  if (typeof slice.arrayBuffer === 'function') {
    return slice.arrayBuffer();
  }
  if (typeof FileReader !== 'undefined') {
    return new Promise<ArrayBuffer | null>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        resolve(reader.result instanceof ArrayBuffer ? reader.result : null);
      };
      reader.onerror = () => {
        reject(new Error('Failed to read file header'));
      };
      reader.readAsArrayBuffer(slice);
    });
  }
  return null;
}

export async function validatePdfFile(file: File | null | undefined): Promise<PdfValidationResult> {
  if (file === null || file === undefined) {
    return { valid: false, error: 'Please select a PDF laboratory report to upload.' };
  }

  const lowerName = file.name.toLowerCase();
  const isPdfMime = file.type === '' || file.type === 'application/pdf';
  if (!lowerName.endsWith('.pdf') && !isPdfMime) {
    return { valid: false, error: 'Only PDF files (.pdf) are supported.' };
  }

  if (file.size === 0) {
    return { valid: false, error: 'The selected PDF file is empty.' };
  }

  if (file.size > MAX_PDF_SIZE_BYTES) {
    return {
      valid: false,
      error: 'PDF file exceeds the 5 MB upload limit.',
    };
  }

  try {
    const headerBuffer = await readHeaderBytes(file);
    if (headerBuffer !== null) {
      const header = new TextDecoder('ascii').decode(headerBuffer);
      if (header !== '%PDF-') {
        return {
          valid: false,
          error: 'The selected file does not appear to be a valid PDF document.',
        };
      }
    }
  } catch {
    // Allow server-side magic-byte check if browser blob slice fails
  }

  return { valid: true, error: null };
}

export interface RowValidationErrors {
  readonly rawTestName?: string;
  readonly rawValue?: string;
  readonly rawUnit?: string;
  readonly rawReferenceRange?: string;
}

export interface ManualFormValidationResult {
  readonly valid: boolean;
  readonly formError: string | null;
  readonly rowErrors: Readonly<Record<number, RowValidationErrors>>;
}

export function validateManualObservationRows(
  rows: readonly ObservationDraftInput[],
): ManualFormValidationResult {
  if (rows.length === 0) {
    return {
      valid: false,
      formError: 'Add at least one CBC test observation before continuing.',
      rowErrors: {},
    };
  }

  if (rows.length > MAX_OBSERVATIONS_PER_SESSION) {
    return {
      valid: false,
      formError: `At most ${String(MAX_OBSERVATIONS_PER_SESSION)} observations can be submitted per session.`,
      rowErrors: {},
    };
  }

  const rowErrors: Record<number, RowValidationErrors> = {};

  rows.forEach((row, index) => {
    const errors: {
      rawTestName?: string;
      rawValue?: string;
      rawUnit?: string;
      rawReferenceRange?: string;
    } = {};

    const name = row.rawTestName.trim();
    const val = row.rawValue.trim();
    const unit = row.rawUnit.trim();
    const range = row.rawReferenceRange.trim();

    if (name.length === 0) {
      errors.rawTestName = 'Test name is required (e.g., HGB or Hemoglobin).';
    } else if (name.length > 120) {
      errors.rawTestName = 'Test name must be 120 characters or fewer.';
    }

    if (val.length === 0) {
      errors.rawValue = 'Observed value is required.';
    } else if (val.length > 64) {
      errors.rawValue = 'Observed value must be 64 characters or fewer.';
    }

    if (unit.length > 40) {
      errors.rawUnit = 'Unit must be 40 characters or fewer.';
    }

    if (range.length > 80) {
      errors.rawReferenceRange = 'Reference range must be 80 characters or fewer.';
    }

    if (Object.keys(errors).length > 0) {
      rowErrors[index] = errors;
    }
  });

  const hasErrors = Object.keys(rowErrors).length > 0;

  return {
    valid: !hasErrors,
    formError: hasErrors ? 'Please fix the highlighted observation fields.' : null,
    rowErrors,
  };
}
