// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import {
  ApiClientError,
  createClarioApiClient,
  type ClarioApiClient,
} from '../src/services/apiClient';
import {
  MAX_PDF_SIZE_BYTES,
  validateManualObservationRows,
  validatePdfFile,
} from '../src/utils/validation';
import { matchExplanationsToResults } from '../src/utils/explanationMatcher';
import type { AnalysisResult, GroundedExplanation } from '../src/types/api';

afterEach(() => {
  cleanup();
});

function makeMockClient(overrides: Partial<ClarioApiClient> = {}): ClarioApiClient {
  return {
    createManualSession: vi.fn().mockResolvedValue({
      sessionId: '11111111-1111-4111-8111-111111111111',
      accessToken: 'tok-secret-in-memory',
      createdAt: '2026-12-02T12:00:00.000Z',
      updatedAt: '2026-12-02T12:00:00.000Z',
      expiresAt: '2026-12-02T12:30:00.000Z',
      observations: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          rawTestName: 'Hemoglobin',
          rawValue: '11.2',
          rawUnit: 'g/dL',
          rawReferenceRange: '12.0 - 16.0',
          verificationStatus: 'CONFIRMED',
          confirmedAt: '2026-12-02T12:00:00.000Z',
        },
      ],
      normalized: [],
    }),
    uploadPdfReport: vi.fn().mockResolvedValue({
      sessionId: '11111111-1111-4111-8111-111111111111',
      accessToken: 'tok-secret-in-memory',
      createdAt: '2026-12-02T12:00:00.000Z',
      updatedAt: '2026-12-02T12:00:00.000Z',
      expiresAt: '2026-12-02T12:30:00.000Z',
      totalPages: 1,
      skippedLinesCount: 1,
      warnings: [],
      observations: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          rawTestName: 'Hemoglobin',
          rawValue: '11.2',
          rawUnit: 'g/dL',
          rawReferenceRange: '12.0 - 16.0',
          verificationStatus: 'UNVERIFIED',
          confirmedAt: null,
        },
      ],
      normalized: [
        {
          observationId: '22222222-2222-4222-8222-222222222222',
          rawTestName: 'Hemoglobin',
          canonicalConceptCode: 'HGB',
          medicalName: 'Hemoglobin',
          originalUnit: 'g/dL',
          normalizedUnit: 'g/dL',
          unitDimension: 'MASS_CONCENTRATION',
          isUnitSupportedForConcept: true,
          normalizationStatus: 'MATCHED',
          verificationStatus: 'UNVERIFIED',
        },
      ],
    }),
    addManualObservation: vi.fn(),
    confirmObservation: vi.fn().mockResolvedValue({
      sessionId: '11111111-1111-4111-8111-111111111111',
      createdAt: '2026-12-02T12:00:00.000Z',
      updatedAt: '2026-12-02T12:01:00.000Z',
      expiresAt: '2026-12-02T12:30:00.000Z',
      observations: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          rawTestName: 'Hemoglobin',
          rawValue: '11.2',
          rawUnit: 'g/dL',
          rawReferenceRange: '12.0 - 16.0',
          verificationStatus: 'CONFIRMED',
          confirmedAt: '2026-12-02T12:01:00.000Z',
        },
      ],
      normalized: [],
    }),
    runAnalysis: vi.fn().mockResolvedValue({
      sessionId: '11111111-1111-4111-8111-111111111111',
      results: [
        {
          canonicalConceptCode: 'HGB',
          medicalName: 'Hemoglobin',
          originalValue: '11.2',
          originalUnit: 'g/dL',
          parsedNumericValue: 11.2,
          normalizedUnit: 'g/dL',
          originalReferenceRangeText: '12.0 - 16.0',
          parsedRangeBounds: null,
          comparisonStatus: 'BELOW_RANGE',
          assessmentReason: 'Value (11.2) is below the inclusive lower bound (12)',
          verificationStatus: 'CONFIRMED',
        },
        {
          canonicalConceptCode: 'MCV',
          medicalName: 'Mean Corpuscular Volume',
          originalValue: '88',
          originalUnit: null,
          parsedNumericValue: 88,
          normalizedUnit: null,
          originalReferenceRangeText: null,
          parsedRangeBounds: null,
          comparisonStatus: 'NOT_ASSESSED',
          assessmentReason: 'Result unit is missing',
          verificationStatus: 'CONFIRMED',
        },
      ],
    }),
    generateExplanations: vi.fn().mockResolvedValue({
      sessionId: '11111111-1111-4111-8111-111111111111',
      analysisResults: [
        {
          canonicalConceptCode: 'HGB',
          medicalName: 'Hemoglobin',
          originalValue: '11.2',
          originalUnit: 'g/dL',
          parsedNumericValue: 11.2,
          normalizedUnit: 'g/dL',
          originalReferenceRangeText: '12.0 - 16.0',
          parsedRangeBounds: null,
          comparisonStatus: 'BELOW_RANGE',
          assessmentReason: 'Value (11.2) is below the inclusive lower bound (12)',
          verificationStatus: 'CONFIRMED',
        },
        {
          canonicalConceptCode: 'MCV',
          medicalName: 'Mean Corpuscular Volume',
          originalValue: '88',
          originalUnit: null,
          parsedNumericValue: 88,
          normalizedUnit: null,
          originalReferenceRangeText: null,
          parsedRangeBounds: null,
          comparisonStatus: 'NOT_ASSESSED',
          assessmentReason: 'Result unit is missing',
          verificationStatus: 'CONFIRMED',
        },
      ],
      explanations: [
        {
          conceptCode: 'HGB',
          medicalName: 'Hemoglobin',
          simpleExplanation: 'Hemoglobin carries oxygen in red blood cells.',
          measurementMeaning: 'Measures hemoglobin concentration.',
          comparisonStatus: 'BELOW_RANGE',
          comparisonExplanation:
            'Deterministic comparison status: BELOW_RANGE. Value (11.2) is below the inclusive lower bound (12).',
          limitations: ['A single laboratory result cannot establish a diagnosis.'],
          doctorQuestions: ['What could influence this Hemoglobin result?'],
          chunkIds: ['chunk:cbc:HGB:overview'],
          sourceIds: ['src:medlineplus:cbc'],
          sources: [
            {
              id: 'src:medlineplus:cbc',
              name: 'MedlinePlus — CBC',
              url: 'https://medlineplus.gov/lab-tests/complete-blood-count-cbc/',
              reviewStatus: 'APPROVED',
            },
          ],
          groundingStatus: 'GROUNDED_APPROVED_KNOWLEDGE',
          promptVersion: 'cbc-explanation-v1.1.0',
        },
        {
          conceptCode: 'MCV',
          medicalName: 'Mean Corpuscular Volume',
          simpleExplanation:
            'Reviewed and approved educational knowledge for this measurement is not currently available.',
          measurementMeaning: 'Pending clinical review.',
          comparisonStatus: 'NOT_ASSESSED',
          comparisonExplanation:
            'Deterministic comparison status: NOT_ASSESSED. Result unit is missing.',
          limitations: ['A single laboratory result cannot establish a diagnosis.'],
          doctorQuestions: ['What factors could influence this measurement?'],
          chunkIds: [],
          sourceIds: [],
          sources: [],
          groundingStatus: 'FALLBACK_UNVERIFIED_KNOWLEDGE',
          promptVersion: 'cbc-explanation-v1.1.0',
        },
      ],
    }),
    deleteSession: vi.fn().mockResolvedValue({
      deleted: true,
      sessionId: '11111111-1111-4111-8111-111111111111',
    }),
    ...overrides,
  };
}

describe('Frontend Validation Utilities', () => {
  it('validates PDF file type, emptiness, size limit, and %PDF- magic bytes', async () => {
    expect((await validatePdfFile(null)).valid).toBe(false);

    const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    expect((await validatePdfFile(textFile)).error).toMatch(/Only PDF files/);

    const emptyPdf = new File([], 'empty.pdf', { type: 'application/pdf' });
    expect((await validatePdfFile(emptyPdf)).error).toMatch(/empty/);

    const fakePdf = new File(['not-a-pdf-header'], 'fake.pdf', { type: 'application/pdf' });
    expect((await validatePdfFile(fakePdf)).error).toMatch(/valid PDF/);

    const oversized = new File([new Uint8Array(MAX_PDF_SIZE_BYTES + 1)], 'big.pdf', {
      type: 'application/pdf',
    });
    expect((await validatePdfFile(oversized)).error).toMatch(/5 MB/);

    const validPdf = new File(['%PDF-1.4\nbody'], 'cbc.pdf', { type: 'application/pdf' });
    expect((await validatePdfFile(validPdf)).valid).toBe(true);
  });

  it('validates manual CBC observation rows clearly', () => {
    expect(validateManualObservationRows([]).valid).toBe(false);

    const missing = validateManualObservationRows([
      { rawTestName: '  ', rawValue: '', rawUnit: '', rawReferenceRange: '' },
    ]);
    expect(missing.valid).toBe(false);
    expect(missing.rowErrors[0]?.rawTestName).toMatch(/required/i);
    expect(missing.rowErrors[0]?.rawValue).toMatch(/required/i);

    const valid = validateManualObservationRows([
      { rawTestName: 'HGB', rawValue: '13.5', rawUnit: 'g/dL', rawReferenceRange: '12 - 16' },
    ]);
    expect(valid.valid).toBe(true);
  });
});

describe('Frontend API Client Validation & Error Handling', () => {
  it('rejects malformed JSON and schema-mismatched payloads cleanly', async () => {
    const malformedClient = createClarioApiClient({
      fetchFn: vi.fn().mockResolvedValue(new Response('{broken-json', { status: 200 })),
    });
    await expect(
      malformedClient.runAnalysis({
        sessionId: '11111111-1111-4111-8111-111111111111',
        accessToken: 'tok',
        expiresAt: '2026-12-02T12:30:00.000Z',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    const wrongShapeClient = createClarioApiClient({
      fetchFn: vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ data: { unexpected: true }, meta: { requestId: 'r1' } }), {
          status: 200,
        }),
      ),
    });
    await expect(
      wrongShapeClient.runAnalysis({
        sessionId: '11111111-1111-4111-8111-111111111111',
        accessToken: 'tok',
        expiresAt: '2026-12-02T12:30:00.000Z',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('marks 404 session errors as expired and maps timeouts cleanly', async () => {
    const expiredClient = createClarioApiClient({
      fetchFn: vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: 'NOT_FOUND', message: 'Report session has expired', requestId: 'r1' },
          }),
          { status: 404 },
        ),
      ),
    });

    await expect(
      expiredClient.runAnalysis({
        sessionId: '11111111-1111-4111-8111-111111111111',
        accessToken: 'tok',
        expiresAt: '2026-12-02T12:30:00.000Z',
      }),
    ).rejects.toMatchObject({ isSessionExpired: true, statusCode: 404 });

    const abortErr = new Error('aborted');
    abortErr.name = 'AbortError';
    const timeoutClient = createClarioApiClient({
      fetchFn: vi.fn().mockRejectedValue(abortErr),
    });
    await expect(
      timeoutClient.generateExplanations({
        sessionId: '11111111-1111-4111-8111-111111111111',
        accessToken: 'tok',
        expiresAt: '2026-12-02T12:30:00.000Z',
      }),
    ).rejects.toMatchObject({ code: 'TIMEOUT', statusCode: 504 });
  });
});

describe('Clario Frontend Screens, Accessibility & Integration Flows', () => {
  it('renders accessible Landing Page landmarks and medical disclaimer', () => {
    render(<App apiClient={makeMockClient()} />);

    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByRole('contentinfo')).toBeTruthy();
    expect(screen.getByText(/Medical reports, made understandable\./i)).toBeTruthy();
    expect(
      screen.getByText(/Clario does not diagnose or replace a healthcare professional/i),
    ).toBeTruthy();
  });

  it('handles Manual Entry validation, processing, NOT_ASSESSED preservation, and real session deletion without using localStorage', async () => {
    const localStorageSpy = vi.spyOn(Storage.prototype, 'setItem');
    const deleteSpy = vi.fn<ClarioApiClient['deleteSession']>().mockResolvedValue({
      deleted: true,
      sessionId: '11111111-1111-4111-8111-111111111111',
    });
    const mockClient = makeMockClient({ deleteSession: deleteSpy });

    render(<App apiClient={mockClient} />);
    fireEvent.click(screen.getByRole('button', { name: /Enter Values Manually/i }));

    // Add and remove row
    fireEvent.click(screen.getByRole('button', { name: /Add CBC Row/i }));
    expect(screen.getAllByText(/Observation #/i)).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: /Remove observation 2/i }));

    // Submit empty -> validation error
    fireEvent.click(screen.getByRole('button', { name: /Review Entries/i }));
    expect(screen.getAllByRole('alert')[0]?.textContent).toMatch(/Please fix the highlighted/);

    // Fill valid row, review confirmation step, and submit
    fireEvent.change(screen.getByLabelText(/CBC Test Name/i), { target: { value: 'Hemoglobin' } });
    fireEvent.change(screen.getByLabelText(/Result Value/i), { target: { value: '11.2' } });
    fireEvent.change(screen.getByLabelText(/^Unit$/i), { target: { value: 'g/dL' } });
    fireEvent.change(screen.getByLabelText(/Lab Reference Range/i), {
      target: { value: '12.0 - 16.0' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Review Entries/i }));
    expect(screen.getByText(/Confirm Your Manual Entries/i)).toBeTruthy();
    expect(screen.getByText('11.2')).toBeTruthy();
    expect(screen.getByText('12.0 - 16.0')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Submit/i }));

    // Results Dashboard preserves both BELOW_RANGE and NOT_ASSESSED
    await waitFor(() => {
      expect(screen.getByText(/CBC Report Summary/i)).toBeTruthy();
    });
    expect(screen.getByText('Below Range')).toBeTruthy();
    expect(screen.getAllByText('Not Assessed').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/What could influence this Hemoglobin result\?/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /MedlinePlus — CBC/i })).toBeTruthy();

    // Delete session calls backend and shows confirmation only after backend returns deleted: true
    fireEvent.click(screen.getByRole('button', { name: /Delete Report Session/i }));
    await waitFor(() => {
      expect(screen.getByText(/removed from temporary application memory/i)).toBeTruthy();
    });
    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect(localStorageSpy).not.toHaveBeenCalled();
    localStorageSpy.mockRestore();
  });

  it('shows PDF upload error without fake success, handles expired session on processing, and supports PDF review confirmation', async () => {
    const failingUploadClient = makeMockClient({
      uploadPdfReport: vi.fn().mockRejectedValue(
        new ApiClientError({
          message: 'PDF appears to be a scanned image without selectable text',
          statusCode: 400,
          code: 'BAD_REQUEST',
        }),
      ),
    });

    const { unmount } = render(<App apiClient={failingUploadClient} />);
    fireEvent.click(screen.getByRole('button', { name: /Upload CBC PDF Report/i }));

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const validPdf = new File(['%PDF-1.4\ncontent'], 'scan.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [validPdf] } });

    await waitFor(() => {
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: /Extract CBC Values/i }).disabled,
      ).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: /Extract CBC Values/i }));

    await waitFor(() => {
      expect(screen.getByText(/scanned image without selectable text/i)).toBeTruthy();
    });
    expect(screen.queryByText(/Review Extracted CBC Values/i)).toBeNull();
    unmount();

    // Expired session during analysis shows clear processing error
    const confirmSpy = vi.fn<ClarioApiClient['confirmObservation']>().mockResolvedValue({
      sessionId: '11111111-1111-4111-8111-111111111111',
      createdAt: '2026-12-02T12:00:00.000Z',
      updatedAt: '2026-12-02T12:01:00.000Z',
      expiresAt: '2026-12-02T12:30:00.000Z',
      observations: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          rawTestName: 'Hemoglobin',
          rawValue: '11.2',
          rawUnit: 'g/dL',
          rawReferenceRange: '12.0 - 16.0',
          verificationStatus: 'CONFIRMED',
          confirmedAt: '2026-12-02T12:01:00.000Z',
        },
      ],
      normalized: [],
    });
    const expiredAnalysisClient = makeMockClient({
      confirmObservation: confirmSpy,
      runAnalysis: vi.fn().mockRejectedValue(
        new ApiClientError({
          message: 'Your temporary report session has expired or was already deleted.',
          statusCode: 404,
          code: 'NOT_FOUND',
          isSessionExpired: true,
        }),
      ),
    });
    render(<App apiClient={expiredAnalysisClient} />);
    fireEvent.click(screen.getByRole('button', { name: /Upload CBC PDF Report/i }));
    const fileInput2 = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput2, {
      target: { files: [new File(['%PDF-1.4\nbody'], 'ok.pdf', { type: 'application/pdf' })] },
    });
    await waitFor(() => {
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: /Extract CBC Values/i }).disabled,
      ).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: /Extract CBC Values/i }));

    await waitFor(() => {
      expect(screen.getByText(/Review Extracted CBC Values/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Confirm$/i }));
    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole('button', { name: /Run Analysis & Explanations/i }));
    await waitFor(() => {
      expect(screen.getByText(/Processing Interrupted/i)).toBeTruthy();
      expect(screen.getByText(/session has expired or was already deleted/i)).toBeTruthy();
    });
  });

  it('handles empty backend analysis results gracefully', async () => {
    const emptyResultsClient = makeMockClient({
      runAnalysis: vi.fn().mockResolvedValue({
        sessionId: '11111111-1111-4111-8111-111111111111',
        results: [],
      }),
      generateExplanations: vi.fn().mockResolvedValue({
        sessionId: '11111111-1111-4111-8111-111111111111',
        analysisResults: [],
        explanations: [],
      }),
    });

    render(<App apiClient={emptyResultsClient} />);
    fireEvent.click(screen.getByRole('button', { name: /Enter Values Manually/i }));
    fireEvent.change(screen.getByLabelText(/CBC Test Name/i), { target: { value: 'HGB' } });
    fireEvent.change(screen.getByLabelText(/Result Value/i), { target: { value: '13' } });
    fireEvent.click(screen.getByRole('button', { name: /Review Entries/i }));
    expect(screen.getAllByText('Not supplied').length).toBeGreaterThanOrEqual(2);
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Submit/i }));

    await waitFor(() => {
      expect(screen.getByText(/No Observations Returned/i)).toBeTruthy();
    });
  });

  it('supports editing back from manual confirmation without inventing missing fields', async () => {
    const createManualSpy = vi.fn<ClarioApiClient['createManualSession']>().mockResolvedValue({
      sessionId: '11111111-1111-4111-8111-111111111111',
      accessToken: 'tok-secret-in-memory',
      createdAt: '2026-12-02T12:00:00.000Z',
      updatedAt: '2026-12-02T12:00:00.000Z',
      expiresAt: '2026-12-02T12:30:00.000Z',
      observations: [],
      normalized: [],
    });
    const client = makeMockClient({ createManualSession: createManualSpy });

    render(<App apiClient={client} />);
    fireEvent.click(screen.getByRole('button', { name: /Enter Values Manually/i }));
    fireEvent.change(screen.getByLabelText(/CBC Test Name/i), { target: { value: 'Platelets' } });
    fireEvent.change(screen.getByLabelText(/Result Value/i), { target: { value: '240' } });

    fireEvent.click(screen.getByRole('button', { name: /Review Entries/i }));
    expect(screen.getByText(/Confirm Your Manual Entries/i)).toBeTruthy();
    expect(screen.getAllByText('Not supplied')).toHaveLength(2);
    expect(createManualSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Back to Edit/i }));
    expect(screen.getByLabelText<HTMLInputElement>(/CBC Test Name/i).value).toBe('Platelets');
    expect(screen.getByLabelText<HTMLInputElement>(/Result Value/i).value).toBe('240');
    expect(screen.getByLabelText<HTMLInputElement>(/^Unit$/i).value).toBe('');
    expect(screen.getByLabelText<HTMLInputElement>(/Lab Reference Range/i).value).toBe('');

    fireEvent.click(screen.getByRole('button', { name: /Review Entries/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Submit/i }));

    await waitFor(() => {
      expect(createManualSpy).toHaveBeenCalledTimes(1);
    });
    expect(createManualSpy).toHaveBeenCalledWith([
      {
        rawTestName: 'Platelets',
        rawValue: '240',
        rawUnit: '',
        rawReferenceRange: '',
      },
    ]);
  });

  it('requires confirmation on Start Over, handles failed and expired deletion safely, and never claims unverified deletion', async () => {
    const deleteSpy = vi
      .fn<ClarioApiClient['deleteSession']>()
      .mockRejectedValueOnce(
        new ApiClientError({
          message: 'Server temporarily unavailable',
          statusCode: 503,
          code: 'SERVICE_UNAVAILABLE',
        }),
      )
      .mockResolvedValueOnce({
        deleted: true,
        sessionId: '11111111-1111-4111-8111-111111111111',
      });

    const client = makeMockClient({ deleteSession: deleteSpy });
    render(<App apiClient={client} />);

    // Enter manual data and open results
    fireEvent.click(screen.getByRole('button', { name: /Enter Values Manually/i }));
    fireEvent.change(screen.getByLabelText(/CBC Test Name/i), { target: { value: 'Hemoglobin' } });
    fireEvent.change(screen.getByLabelText(/Result Value/i), { target: { value: '11.2' } });
    fireEvent.click(screen.getByRole('button', { name: /Review Entries/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Submit/i }));

    await waitFor(() => {
      expect(screen.getByText(/CBC Report Summary/i)).toBeTruthy();
    });

    // Clicking Start Over opens explicit confirmation; Cancel preserves active session
    fireEvent.click(screen.getByRole('button', { name: /Start Over/i }));
    expect(screen.getByRole('dialog', { name: /Confirm starting over/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(screen.queryByRole('dialog', { name: /Confirm starting over/i })).toBeNull();
    expect(deleteSpy).not.toHaveBeenCalled();

    // Privacy panel deletion failure shows error and does NOT claim session deletion
    fireEvent.click(screen.getByRole('button', { name: /Delete Report Session/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/Session removal could not be confirmed by the backend/i),
      ).toBeTruthy();
    });
    expect(screen.queryByText(/removed from temporary application memory/i)).toBeNull();

    // Confirming Start Over deletes active session cleanly
    fireEvent.click(screen.getByRole('button', { name: /Start Over/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Remove Session/i }));
    await waitFor(() => {
      expect(screen.getByText(/Medical reports, made understandable\./i)).toBeTruthy();
    });
    expect(deleteSpy).toHaveBeenCalledTimes(2);
  });

  it('handles expired session deletion safely on Start Over', async () => {
    const expiredDeleteSpy = vi.fn<ClarioApiClient['deleteSession']>().mockRejectedValue(
      new ApiClientError({
        message: 'Your temporary report session has expired or was already deleted.',
        statusCode: 404,
        code: 'NOT_FOUND',
        isSessionExpired: true,
      }),
    );
    const client = makeMockClient({ deleteSession: expiredDeleteSpy });
    render(<App apiClient={client} />);

    fireEvent.click(screen.getByRole('button', { name: /Enter Values Manually/i }));
    fireEvent.change(screen.getByLabelText(/CBC Test Name/i), { target: { value: 'Hemoglobin' } });
    fireEvent.change(screen.getByLabelText(/Result Value/i), { target: { value: '11.2' } });
    fireEvent.click(screen.getByRole('button', { name: /Review Entries/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Submit/i }));

    await waitFor(() => {
      expect(screen.getByText(/CBC Report Summary/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Start Over/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Remove Session/i }));
    await waitFor(() => {
      expect(screen.getByText(/Medical reports, made understandable\./i)).toBeTruthy();
    });
    expect(expiredDeleteSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/has expired or was already deleted/i)).toBeTruthy();
  });

  it('uses extended timeout for explanation generation and avoids duplicate runAnalysis on retry', async () => {
    const timeoutValues: number[] = [];
    const realSetTimeout = globalThis.setTimeout;
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      if (typeof timeout === 'number') {
        timeoutValues.push(timeout);
      }
      return realSetTimeout(handler, timeout, ...args);
    }) as typeof setTimeout);

    const apiClient = createClarioApiClient({
      fetchFn: vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              data: { sessionId: '11111111-1111-4111-8111-111111111111', results: [] },
              meta: { requestId: 'r1' },
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              data: {
                sessionId: '11111111-1111-4111-8111-111111111111',
                analysisResults: [],
                explanations: [],
              },
              meta: { requestId: 'r2' },
            }),
            { status: 200 },
          ),
        ),
    });

    await apiClient.runAnalysis({
      sessionId: '11111111-1111-4111-8111-111111111111',
      accessToken: 'tok',
      expiresAt: '2026-12-02T12:30:00.000Z',
    });
    await apiClient.generateExplanations({
      sessionId: '11111111-1111-4111-8111-111111111111',
      accessToken: 'tok',
      expiresAt: '2026-12-02T12:30:00.000Z',
    });
    setTimeoutSpy.mockRestore();

    expect(timeoutValues).toContain(25_000);
    expect(timeoutValues).toContain(60_000);

    const runAnalysisSpy = vi.fn<ClarioApiClient['runAnalysis']>().mockResolvedValue({
      sessionId: '11111111-1111-4111-8111-111111111111',
      results: [
        {
          canonicalConceptCode: 'HGB',
          medicalName: 'Hemoglobin',
          originalValue: '11.2',
          originalUnit: 'g/dL',
          parsedNumericValue: 11.2,
          normalizedUnit: 'g/dL',
          originalReferenceRangeText: '12.0 - 16.0',
          parsedRangeBounds: null,
          comparisonStatus: 'BELOW_RANGE',
          assessmentReason: 'Value (11.2) is below the inclusive lower bound (12)',
          verificationStatus: 'CONFIRMED',
        },
      ],
    });
    const generateExplanationsSpy = vi
      .fn<ClarioApiClient['generateExplanations']>()
      .mockRejectedValueOnce(
        new ApiClientError({
          message: 'The request timed out before the server responded. Please try again.',
          statusCode: 504,
          code: 'TIMEOUT',
        }),
      )
      .mockResolvedValueOnce({
        sessionId: '11111111-1111-4111-8111-111111111111',
        analysisResults: [
          {
            canonicalConceptCode: 'HGB',
            medicalName: 'Hemoglobin',
            originalValue: '11.2',
            originalUnit: 'g/dL',
            parsedNumericValue: 11.2,
            normalizedUnit: 'g/dL',
            originalReferenceRangeText: '12.0 - 16.0',
            parsedRangeBounds: null,
            comparisonStatus: 'BELOW_RANGE',
            assessmentReason: 'Value (11.2) is below the inclusive lower bound (12)',
            verificationStatus: 'CONFIRMED',
          },
        ],
        explanations: [
          {
            conceptCode: 'HGB',
            medicalName: 'Hemoglobin',
            simpleExplanation: 'Hemoglobin carries oxygen in red blood cells.',
            measurementMeaning: 'Measures hemoglobin concentration.',
            comparisonStatus: 'BELOW_RANGE',
            comparisonExplanation:
              'Deterministic comparison status: BELOW_RANGE. Value (11.2) is below the inclusive lower bound (12).',
            limitations: ['A single laboratory result cannot establish a diagnosis.'],
            doctorQuestions: ['What could influence this Hemoglobin result?'],
            chunkIds: ['chunk:cbc:HGB:overview'],
            sourceIds: ['src:medlineplus:cbc'],
            sources: [
              {
                id: 'src:medlineplus:cbc',
                name: 'MedlinePlus — CBC',
                url: 'https://medlineplus.gov/lab-tests/complete-blood-count-cbc/',
                reviewStatus: 'APPROVED',
              },
            ],
            groundingStatus: 'GROUNDED_APPROVED_KNOWLEDGE',
            promptVersion: 'cbc-explanation-v1.1.0',
          },
        ],
      });

    const retryClient = makeMockClient({
      runAnalysis: runAnalysisSpy,
      generateExplanations: generateExplanationsSpy,
    });
    render(<App apiClient={retryClient} />);
    fireEvent.click(screen.getByRole('button', { name: /Enter Values Manually/i }));
    fireEvent.change(screen.getByLabelText(/CBC Test Name/i), { target: { value: 'Hemoglobin' } });
    fireEvent.change(screen.getByLabelText(/Result Value/i), { target: { value: '11.2' } });
    fireEvent.click(screen.getByRole('button', { name: /Review Entries/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Submit/i }));

    await waitFor(() => {
      expect(screen.getByText(/Processing Interrupted/i)).toBeTruthy();
    });
    expect(runAnalysisSpy).toHaveBeenCalledTimes(1);
    expect(generateExplanationsSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Retry Processing/i }));
    await waitFor(() => {
      expect(screen.getByText(/CBC Report Summary/i)).toBeTruthy();
    });
    expect(runAnalysisSpy).toHaveBeenCalledTimes(1);
    expect(generateExplanationsSpy).toHaveBeenCalledTimes(2);
  });
});

describe('Result-Explanation Deterministic Matching', () => {
  const makeResult = (
    conceptCode: string | null,
    comparisonStatus: AnalysisResult['comparisonStatus'],
  ): AnalysisResult => ({
    canonicalConceptCode: conceptCode,
    medicalName: conceptCode ?? 'Unknown',
    originalValue: '11.2',
    originalUnit: 'g/dL',
    parsedNumericValue: 11.2,
    normalizedUnit: 'g/dL',
    originalReferenceRangeText: '12.0 - 16.0',
    parsedRangeBounds: null,
    comparisonStatus,
    assessmentReason: 'Deterministic assessment reason.',
    verificationStatus: 'CONFIRMED',
  });

  const makeExplanation = (
    conceptCode: string,
    comparisonStatus: GroundedExplanation['comparisonStatus'],
    simpleExplanation: string,
  ): GroundedExplanation => ({
    conceptCode,
    medicalName: conceptCode,
    simpleExplanation,
    measurementMeaning: `Meaning for ${conceptCode}`,
    comparisonStatus,
    comparisonExplanation: `Status: ${comparisonStatus}`,
    limitations: ['Limitation'],
    doctorQuestions: ['Question?'],
    chunkIds: ['chunk:1'],
    sourceIds: ['src:1'],
    sources: [],
    groundingStatus: 'GROUNDED_APPROVED_KNOWLEDGE',
    promptVersion: 'v1',
  });

  it('matches reordered explanations by conceptCode and comparisonStatus without index reliance', () => {
    const results = [makeResult('HGB', 'BELOW_RANGE'), makeResult('WBC', 'WITHIN_RANGE')];
    const reordered = [
      makeExplanation('WBC', 'WITHIN_RANGE', 'White blood cell explanation'),
      makeExplanation('HGB', 'BELOW_RANGE', 'Hemoglobin explanation'),
    ];

    const matched = matchExplanationsToResults(results, reordered);
    expect(matched[0]?.explanation?.simpleExplanation).toBe('Hemoglobin explanation');
    expect(matched[1]?.explanation?.simpleExplanation).toBe('White blood cell explanation');
    expect(matched[0]?.unavailableReason).toBeNull();
    expect(matched[1]?.unavailableReason).toBeNull();
  });

  it('shows a safe unavailable state when explanations are missing or duplicated', () => {
    const results = [
      makeResult('HGB', 'BELOW_RANGE'),
      makeResult('MCV', 'NOT_ASSESSED'),
      makeResult('PLT', 'WITHIN_RANGE'),
    ];
    const explanations = [
      makeExplanation('HGB', 'BELOW_RANGE', 'HGB 1'),
      makeExplanation('HGB', 'BELOW_RANGE', 'HGB duplicate'),
      // MCV missing; PLT unique match
      makeExplanation('PLT', 'WITHIN_RANGE', 'Platelets explanation'),
    ];

    const matched = matchExplanationsToResults(results, explanations);
    expect(matched[0]?.explanation).toBeUndefined();
    expect(matched[0]?.unavailableReason).toMatch(/Ambiguous or duplicate explanations/i);

    expect(matched[1]?.explanation).toBeUndefined();
    expect(matched[1]?.unavailableReason).toMatch(/No matching explanation was returned/i);

    expect(matched[2]?.explanation?.simpleExplanation).toBe('Platelets explanation');
    expect(matched[2]?.unavailableReason).toBeNull();
  });

  it('renders safe fallback in UI when explanation is missing or ambiguous rather than showing another test', async () => {
    const duplicateClient = makeMockClient({
      generateExplanations: vi.fn().mockResolvedValue({
        sessionId: '11111111-1111-4111-8111-111111111111',
        analysisResults: [
          {
            canonicalConceptCode: 'HGB',
            medicalName: 'Hemoglobin',
            originalValue: '11.2',
            originalUnit: 'g/dL',
            parsedNumericValue: 11.2,
            normalizedUnit: 'g/dL',
            originalReferenceRangeText: '12.0 - 16.0',
            parsedRangeBounds: null,
            comparisonStatus: 'BELOW_RANGE',
            assessmentReason: 'Value (11.2) is below the inclusive lower bound (12)',
            verificationStatus: 'CONFIRMED',
          },
          {
            canonicalConceptCode: 'MCV',
            medicalName: 'Mean Corpuscular Volume',
            originalValue: '88',
            originalUnit: null,
            parsedNumericValue: 88,
            normalizedUnit: null,
            originalReferenceRangeText: null,
            parsedRangeBounds: null,
            comparisonStatus: 'NOT_ASSESSED',
            assessmentReason: 'Result unit is missing',
            verificationStatus: 'CONFIRMED',
          },
        ],
        explanations: [
          makeExplanation('HGB', 'BELOW_RANGE', 'Duplicate HGB 1'),
          makeExplanation('HGB', 'BELOW_RANGE', 'Duplicate HGB 2'),
        ],
      }),
    });

    render(<App apiClient={duplicateClient} />);
    fireEvent.click(screen.getByRole('button', { name: /Enter Values Manually/i }));
    fireEvent.change(screen.getByLabelText(/CBC Test Name/i), { target: { value: 'Hemoglobin' } });
    fireEvent.change(screen.getByLabelText(/Result Value/i), { target: { value: '11.2' } });
    fireEvent.click(screen.getByRole('button', { name: /Review Entries/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Submit/i }));

    await waitFor(() => {
      expect(screen.getByText(/CBC Report Summary/i)).toBeTruthy();
    });

    expect(screen.getAllByText(/Educational explanation unavailable/i)).toHaveLength(2);
    expect(screen.queryByText('Duplicate HGB 1')).toBeNull();
    expect(screen.queryByText('Duplicate HGB 2')).toBeNull();
  });
});
