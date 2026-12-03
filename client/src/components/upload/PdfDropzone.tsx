import { useId, useState, type DragEvent, type ReactElement } from 'react';
import { FileUp } from 'lucide-react';

export interface PdfDropzoneProps {
  readonly selectedFileName: string | null;
  readonly selectedFileSizeBytes?: number | null;
  readonly isUploading: boolean;
  readonly onFileSelected: (file: File | null) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${String(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PdfDropzone({
  selectedFileName,
  selectedFileSizeBytes = null,
  isUploading,
  onFileSelected,
}: PdfDropzoneProps): ReactElement {
  const inputId = useId();
  const [isDragActive, setIsDragActive] = useState(false);

  function handleDragOver(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    if (!isUploading) {
      setIsDragActive(true);
    }
  }

  function handleDragLeave(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    setIsDragActive(false);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>): void {
    event.preventDefault();
    setIsDragActive(false);
    if (isUploading) {
      return;
    }
    const dropped = event.dataTransfer.files[0] ?? null;
    onFileSelected(dropped);
  }

  return (
    <div>
      <label
        htmlFor={inputId}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition focus-within:ring-2 focus-within:ring-[#236B4D] focus-within:ring-offset-2 ${
          isDragActive
            ? 'border-[#236B4D] bg-[#D7F0E2]/50'
            : 'border-[#B9D6C6] bg-[#F8FAF8] hover:border-[#236B4D] hover:bg-[#D7F0E2]/25'
        } ${isUploading ? 'cursor-not-allowed opacity-70' : ''}`}
      >
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#D7F0E2] text-[#236B4D]">
          <FileUp className="h-6 w-6" aria-hidden="true" />
        </div>
        <span className="font-[var(--font-heading)] text-base font-semibold text-[#17251F]">
          {selectedFileName !== null
            ? selectedFileSizeBytes !== null
              ? `Selected: ${selectedFileName} (${formatFileSize(selectedFileSizeBytes)})`
              : `Selected: ${selectedFileName}`
            : 'Drag and drop your CBC PDF here, or click to browse'}
        </span>
        <span className="mt-1.5 text-xs text-[#3C5247]">
          PDF files only (.pdf), up to 5 MB. Digital PDFs and scanned PDFs (up to 5 pages) are
          supported.
        </span>
        <input
          id={inputId}
          type="file"
          accept="application/pdf,.pdf"
          disabled={isUploading}
          onChange={(event) => {
            const file = event.target.files?.[0] ?? null;
            onFileSelected(file);
          }}
          className="sr-only"
        />
      </label>
    </div>
  );
}
