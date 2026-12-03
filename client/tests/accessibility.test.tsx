// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { ExtractionReviewScreen } from '../src/features/extraction-review/ExtractionReviewScreen';
import { ManualEntryRow } from '../src/components/report/ManualEntryRow';
import { PdfDropzone } from '../src/components/upload/PdfDropzone';
import type { ClarioApiClient } from '../src/services/apiClient';
import { makeMockClient } from './mock-client';

afterEach(() => {
  cleanup();
});

function unusedClient(): ClarioApiClient {
  const unused = vi.fn().mockRejectedValue(new Error('not used in this test'));
  return {
    createManualSession: unused,
    uploadPdfReport: unused,
    addManualObservation: unused,
    confirmObservation: unused,
    runAnalysis: unused,
    generateExplanations: unused,
    deleteSession: unused,
  };
}

describe('Accessibility: navigation and focus', () => {
  it('offers a skip link that targets a focusable main landmark', () => {
    render(<App apiClient={unusedClient()} />);
    const skip = screen.getByRole('link', { name: /skip to main content/i });
    expect(skip.getAttribute('href')).toBe('#main-content');
    const main = screen.getByRole('main');
    expect(main.id).toBe('main-content');
    expect(main.getAttribute('tabindex')).toBe('-1');
  });

  it('updates the document title and moves focus to the new heading on navigation', async () => {
    render(<App apiClient={unusedClient()} />);
    expect(document.title).toMatch(/Medical Reports, Made Understandable/);

    fireEvent.click(screen.getByRole('button', { name: /Enter Values Manually/i }));

    await waitFor(() => {
      expect(document.title).toMatch(/Enter CBC values/);
    });
    const heading = screen.getAllByRole('heading', { level: 1 })[0];
    expect(heading).toBeDefined();
    expect(document.activeElement).toBe(heading);
  });
});

describe('Accessibility: forms and controls', () => {
  it('links invalid manual-entry fields to their error messages', () => {
    render(
      <ManualEntryRow
        index={0}
        row={{ rawTestName: '', rawValue: '', rawUnit: '', rawReferenceRange: '' }}
        errors={{ rawTestName: 'Test name is required', rawValue: 'Value is required' }}
        canRemove
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />,
    );
    const nameInput = screen.getByLabelText(/CBC Test Name/i);
    expect(nameInput.getAttribute('aria-invalid')).toBe('true');
    const describedBy = nameInput.getAttribute('aria-describedby');
    expect(describedBy).not.toBeNull();
    expect(document.getElementById(describedBy ?? '')?.textContent).toBe('Test name is required');
  });

  it('describes the PDF dropzone honestly: digital and scanned PDFs, 5 MB', () => {
    render(<PdfDropzone selectedFileName={null} isUploading={false} onFileSelected={vi.fn()} />);
    expect(screen.getByText(/scanned PDFs \(up to 5 pages\)/i)).toBeTruthy();
    expect(screen.queryByText(/Text-based digital PDFs are supported/i)).toBeNull();
  });

  it('gives each edit field a name that identifies its row', () => {
    render(
      <ExtractionReviewScreen
        observations={[
          {
            id: '22222222-2222-4222-8222-222222222222',
            rawTestName: 'Hemoglobin',
            rawValue: '10.6',
            rawUnit: 'g/dL',
            rawReferenceRange: '12.0 - 16.0',
            verificationStatus: 'UNVERIFIED',
            confirmedAt: null,
          },
        ]}
        normalized={[]}
        warnings={[]}
        unmatchedLines={[]}
        isBusy={false}
        errorMessage={null}
        onConfirmOrEdit={vi.fn().mockResolvedValue(true)}
        onAddManualObservation={vi.fn().mockResolvedValue(true)}
        onProceedToAnalysis={vi.fn()}
      />,
    );
    expect(
      screen.getByRole('heading', { level: 2, name: /Extracted values to review/i }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Hemoglobin value' }));
    const form = screen.getByRole('form', { name: 'Edit Hemoglobin' });
    expect(within(form).getByLabelText('Value')).toBeTruthy();
    expect(within(form).getByLabelText('Reference Range')).toBeTruthy();
  });
});

describe('Accessibility: start over confirmation', () => {
  it('moves focus to Cancel, closes on Escape and returns focus to Start Over', async () => {
    render(<App apiClient={makeMockClient()} />);
    fireEvent.click(screen.getByRole('button', { name: /Enter Values Manually/i }));
    fireEvent.change(screen.getByLabelText(/CBC Test Name/i), { target: { value: 'Hemoglobin' } });
    fireEvent.change(screen.getByLabelText(/Result Value/i), { target: { value: '11.2' } });
    fireEvent.click(screen.getByRole('button', { name: /Review Entries/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Submit/i }));
    await waitFor(() => {
      expect(screen.getByText(/CBC Report Summary/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Start Over/i }));
    const dialog = await screen.findByRole('alertdialog', { name: /Confirm starting over/i });
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Cancel$/i }));
    });

    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Start Over/i }));
  });
});
