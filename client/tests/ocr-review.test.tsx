// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExtractionReviewScreen } from '../src/features/extraction-review/ExtractionReviewScreen';

afterEach(() => {
  cleanup();
});

describe('OCR review display', () => {
  it('shows OCR provenance, low-confidence warnings and unconverted lines', () => {
    render(
      <ExtractionReviewScreen
        observations={[
          {
            id: '22222222-2222-4222-8222-222222222222',
            rawTestName: 'Hemoglobin',
            rawValue: '10.6',
            rawUnit: 'g/dL',
            rawReferenceRange: null,
            verificationStatus: 'UNVERIFIED',
            confirmedAt: null,
            provenance: {
              source: 'OCR',
              confidence: 78,
              page: 2,
              reviewFlags: ['LOW_OCR_CONFIDENCE', 'MISSING_REFERENCE_RANGE'],
            },
          },
        ]}
        normalized={[]}
        warnings={['This report was read with OCR from a scanned image.']}
        unmatchedLines={[
          { text: 'Hemoglobin: 1O.6 g/dL', page: 2, reason: 'AMBIGUOUS_CHARACTERS' },
        ]}
        isBusy={false}
        errorMessage={null}
        onConfirmOrEdit={vi.fn().mockResolvedValue(true)}
        onAddManualObservation={vi.fn().mockResolvedValue(true)}
        onProceedToAnalysis={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    expect(screen.getByText(/Read by OCR from page 2 \(78% confidence\)/)).toBeTruthy();
    expect(screen.getByText(/Low OCR confidence/)).toBeTruthy();
    expect(screen.getByText('Hemoglobin: 1O.6 g/dL')).toBeTruthy();
    expect(screen.getByText(/letters mixed into a number, not corrected/)).toBeTruthy();
    expect(screen.getAllByText('Not checked yet').length).toBeGreaterThan(0);
  });
});
