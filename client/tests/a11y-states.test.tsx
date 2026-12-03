// @vitest-environment jsdom

import axe from 'axe-core';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { ProcessingScreen } from '../src/features/analysis/ProcessingScreen';
import { ResultsDashboardScreen } from '../src/features/explanations/ResultsDashboardScreen';
import { ExtractionReviewScreen } from '../src/features/extraction-review/ExtractionReviewScreen';
import { ReportUploadScreen } from '../src/features/report-upload/ReportUploadScreen';
import { LandingPage } from '../src/pages/LandingPage';
import { ManualEntryPage } from '../src/pages/ManualEntryPage';
import type { AnalysisResult, ExtractedObservation } from '../src/types/api';
import { humanizeStatusTokens, verificationLabel } from '../src/utils/patientLabels';
import { makeMockClient } from './mock-client';

beforeAll(() => {
  // axe probes canvas for icon-font detection; jsdom has none and only logs noise.
  HTMLCanvasElement.prototype.getContext = () => null;
});

afterEach(() => {
  cleanup();
});

// Synthetic values only. No patient data.
function obs(
  id: string,
  name: string,
  status: ExtractedObservation['verificationStatus'],
): ExtractedObservation {
  return {
    id,
    rawTestName: name,
    rawValue: '10.6',
    rawUnit: 'g/dL',
    rawReferenceRange: '12.0 - 16.0',
    verificationStatus: status,
    confirmedAt: null,
  };
}

function result(
  id: string,
  name: string,
  status: AnalysisResult['comparisonStatus'],
  reason = `Deterministic comparison status: ${status}.`,
): AnalysisResult {
  return {
    observationId: id,
    canonicalConceptCode: null,
    medicalName: name,
    originalValue: '10.6',
    originalUnit: 'g/dL',
    parsedNumericValue: 10.6,
    normalizedUnit: 'g/dL',
    originalReferenceRangeText: '12.0 - 16.0',
    parsedRangeBounds: null,
    comparisonStatus: status,
    assessmentReason: reason,
    verificationStatus: status === 'NOT_ASSESSED' ? 'UNVERIFIED' : 'CONFIRMED',
  };
}

async function violations(container: HTMLElement): Promise<string[]> {
  // jsdom has no layout, so colour contrast is covered by the real-browser audit in qa/a11y-audit.mjs.
  const res = await axe.run(container, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    rules: { 'color-contrast': { enabled: false } },
  });
  return res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

const noop = vi.fn();

describe('patient-facing labels', () => {
  it('never shows the raw verification enum', () => {
    for (const status of ['UNVERIFIED', 'CONFIRMED', 'CORRECTED', 'REJECTED'] as const) {
      expect(verificationLabel(status).text).not.toMatch(/[A-Z]{5,}/);
    }
  });

  it('replaces internal status codes with words but leaves other text alone', () => {
    expect(humanizeStatusTokens('Status: BELOW_RANGE. Value (10.6) is below 12.')).toBe(
      'Status: below range. Value (10.6) is below 12.',
    );
    expect(humanizeStatusTokens('ABOVE_RANGE and NOT_ASSESSED and WITHIN_RANGE')).toBe(
      'above range and not assessed and within range',
    );
    expect(humanizeStatusTokens('no codes here')).toBe('no codes here');
  });
});

describe('review screen: confirmation before values are accepted', () => {
  function renderReview(
    observations: ExtractedObservation[],
    onProceed = vi.fn(),
    onConfirm = vi.fn().mockResolvedValue(true),
  ): { onProceed: typeof onProceed; onConfirm: typeof onConfirm } {
    render(
      <ExtractionReviewScreen
        observations={observations}
        normalized={[]}
        warnings={[]}
        isBusy={false}
        errorMessage={null}
        onConfirmOrEdit={onConfirm}
        onAddManualObservation={vi.fn().mockResolvedValue(true)}
        onProceedToAnalysis={onProceed}
      />,
    );
    return { onProceed, onConfirm };
  }

  it('gives every action button the test name so a screen reader can tell rows apart', () => {
    renderReview([obs('a', 'Hemoglobin', 'UNVERIFIED'), obs('b', 'Platelets', 'UNVERIFIED')]);
    expect(screen.getByRole('button', { name: 'Confirm Hemoglobin value' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirm Platelets value' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Exclude Platelets from the analysis' }),
    ).toBeTruthy();
  });

  it('reports progress as text and warns that unchecked values are not compared', () => {
    renderReview([obs('a', 'Hemoglobin', 'CONFIRMED'), obs('b', 'Platelets', 'UNVERIFIED')]);
    const progress = screen
      .getAllByRole('status')
      .find((el) => /values checked/.test(el.textContent));
    expect(progress?.textContent).toMatch(/1 of 2 values checked by you/);
    expect(progress?.textContent).toMatch(/1 not checked yet will not be compared/);
  });

  it('announces a successful confirmation and a failed save in a live region', async () => {
    const onConfirm = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    renderReview(
      [obs('a', 'Hemoglobin', 'UNVERIFIED'), obs('b', 'Platelets', 'UNVERIFIED')],
      vi.fn(),
      onConfirm,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Hemoglobin value' }));
    await waitFor(() => {
      expect(screen.getByText('Hemoglobin confirmed by you.')).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Platelets value' }));
    await waitFor(() => {
      expect(screen.getByText('Platelets could not be saved. Please try again.')).toBeTruthy();
    });
  });

  it('asks before analysing with unchecked values, and keeps the safe choice first', async () => {
    const { onProceed } = renderReview([
      obs('a', 'Hemoglobin', 'CONFIRMED'),
      obs('b', 'Platelets', 'UNVERIFIED'),
    ]);
    fireEvent.click(screen.getByRole('button', { name: /Run Analysis/ }));
    const dialog = await screen.findByRole('alertdialog', { name: /Continue without checking 1/ });
    expect(onProceed).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(document.activeElement).toBe(
        within(dialog).getByRole('button', { name: 'Go back and check values' }),
      );
    });

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onProceed).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Run Analysis/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Continue anyway' }));
    expect(onProceed).toHaveBeenCalledTimes(1);
  });

  it('does not ask when every value has been checked or excluded', () => {
    const { onProceed } = renderReview([
      obs('a', 'Hemoglobin', 'CONFIRMED'),
      obs('b', 'Platelets', 'REJECTED'),
    ]);
    fireEvent.click(screen.getByRole('button', { name: /Run Analysis/ }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onProceed).toHaveBeenCalledTimes(1);
  });

  it('returns focus to the Edit button after a correction is saved', async () => {
    renderReview([obs('a', 'Hemoglobin', 'UNVERIFIED')]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Hemoglobin value' }));
    const form = screen.getByRole('form', { name: 'Edit Hemoglobin' });
    expect(document.activeElement).toBe(within(form).getByLabelText('Value'));
    fireEvent.click(within(form).getByRole('button', { name: 'Save Correction' }));
    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Edit Hemoglobin value' }),
      );
    });
  });
});

describe('manual entry: validation feedback', () => {
  it('moves focus to the first invalid field and marks required fields', async () => {
    render(
      <ManualEntryPage
        isSubmitting={false}
        serverError={null}
        onSubmitRows={vi.fn()}
        onSwitchToUpload={noop}
      />,
    );
    const name = screen.getByLabelText(/CBC Test Name/);
    expect(name.getAttribute('aria-required')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /Review Entries/ }));
    await waitFor(() => {
      expect(document.activeElement).toBe(name);
    });
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(
      document.getElementById(name.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toMatch(/required/i);
  });

  it('keeps keyboard focus on a stable control after removing a row', async () => {
    render(
      <ManualEntryPage
        isSubmitting={false}
        serverError={null}
        onSubmitRows={vi.fn()}
        onSwitchToUpload={noop}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Add CBC Row/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove observation 2' }));
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('button', { name: /Add CBC Row/ }));
    });
  });
});

describe('upload: status announcements', () => {
  it('keeps one live region mounted and updates its text for each state', async () => {
    const { rerender } = render(
      <ReportUploadScreen
        isUploading={false}
        serverError={null}
        onUploadPdf={vi.fn()}
        onSwitchToManual={noop}
      />,
    );
    const live = screen.getAllByRole('status')[0];
    expect(live?.textContent).toBe('');

    const file = new File(['%PDF-1.4 synthetic'], 'synthetic-cbc.pdf', { type: 'application/pdf' });
    fireEvent.change(document.querySelector('input[type=file]') as HTMLInputElement, {
      target: { files: [file] },
    });
    await waitFor(() => {
      expect(live?.textContent).toMatch(/synthetic-cbc\.pdf is ready/);
    });

    rerender(
      <ReportUploadScreen
        isUploading
        serverError={null}
        onUploadPdf={vi.fn()}
        onSwitchToManual={noop}
      />,
    );
    expect(screen.getAllByRole('status')[0]).toBe(live);
    expect(live?.textContent).toMatch(/Uploading the PDF/);
  });

  it('shows a rejected file as an alert and leaves nothing selected', async () => {
    render(
      <ReportUploadScreen
        isUploading={false}
        serverError={null}
        onUploadPdf={vi.fn()}
        onSwitchToManual={noop}
      />,
    );
    const bad = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(document.querySelector('input[type=file]') as HTMLInputElement, {
      target: { files: [bad] },
    });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/Only PDF files/);
    expect(
      screen.getByRole('button', { name: /Extract CBC Values/ }).hasAttribute('disabled'),
    ).toBe(true);
  });
});

describe('processing: progress is not colour or icon only', () => {
  it('marks the current step and gives each step a text state', () => {
    render(
      <ProcessingScreen
        stage="RUNNING_ANALYSIS"
        errorMessage={null}
        canRetry
        onRetry={noop}
        onReturnHome={noop}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items[0]?.textContent).toMatch(/\(done\)/);
    expect(items[1]?.getAttribute('aria-current')).toBe('step');
    expect(items[1]?.textContent).toMatch(/\(in progress\)/);
    expect(items[2]?.textContent).toMatch(/\(waiting\)/);
    expect(screen.getAllByRole('status')[0]?.textContent).toMatch(/Step 2 of 3/);
  });

  it('offers retry and home on failure, and says so in the live region', () => {
    render(
      <ProcessingScreen
        stage="FAILED"
        errorMessage="Synthetic failure"
        canRetry
        onRetry={noop}
        onReturnHome={noop}
      />,
    );
    expect(screen.getByRole('alert').textContent).toMatch(/Synthetic failure/);
    expect(screen.getByRole('button', { name: /Retry Processing/ })).toBeTruthy();
    expect(screen.getAllByRole('status')[0]?.textContent).toMatch(/Processing stopped/);
  });
});

describe('results: overview table and plain language', () => {
  const results = [
    result('1', 'Hemoglobin', 'WITHIN_RANGE'),
    result('2', 'Platelets', 'ABOVE_RANGE'),
    result('3', 'MCV', 'NOT_ASSESSED'),
    result('4', 'WBC', 'BELOW_RANGE'),
  ];

  function renderResults(list: AnalysisResult[]): void {
    render(
      <ResultsDashboardScreen
        credentials={null}
        analysisResults={list}
        explanations={[]}
        isDeleting={false}
        errorMessage={null}
        sessionExpiredNotice={null}
        onDeleteSession={noop}
        onStartNew={noop}
      />,
    );
  }

  it('is a real table with a caption and row headers, listing out-of-range values first', () => {
    renderResults(results);
    const table = screen.getByRole('table', { name: /Your CBC values at a glance/ });
    const rows = within(table).getAllByRole('row').slice(1);
    const order = rows.map((row) => within(row).getAllByRole('rowheader')[0]?.textContent);
    // Outside range first (keeps report order inside a group), then within range, then not assessed.
    expect(order).toEqual(['Platelets', 'WBC', 'Hemoglobin', 'MCV']);
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Test', 'Your value', 'Lab reference range', 'Result']);
  });

  it('states each result in words, so colour is never the only signal', () => {
    renderResults(results);
    const table = screen.getByRole('table');
    expect(within(table).getByText('Above Range')).toBeTruthy();
    expect(within(table).getByText('Below Range')).toBeTruthy();
    expect(within(table).getByText('Within Range')).toBeTruthy();
    expect(within(table).getByText('Not Assessed')).toBeTruthy();
  });

  it('links each table row to its full explanation card', () => {
    renderResults(results);
    const link = within(screen.getByRole('table')).getByRole('link', { name: 'Platelets' });
    const target = document.getElementById((link.getAttribute('href') ?? '').slice(1));
    expect(target).not.toBeNull();
    expect(within(target as HTMLElement).getByRole('heading', { name: 'Platelets' })).toBeTruthy();
  });

  it('shows words instead of internal status codes in the explanation cards', () => {
    renderResults(results);
    expect(document.body.textContent).not.toMatch(
      /BELOW_RANGE|ABOVE_RANGE|NOT_ASSESSED|UNVERIFIED/,
    );
  });

  it('shows an empty-state message and no table when nothing came back', () => {
    renderResults([]);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText(/zero observations/i)).toBeTruthy();
  });
});

describe('automated axe-core checks (structure, names, roles, states)', () => {
  it('landing page has no violations', async () => {
    const { container } = render(
      <LandingPage
        deletionConfirmedMessage={null}
        sessionExpiredNotice="Your session expired."
        onStartUpload={noop}
        onStartManual={noop}
      />,
    );
    expect(await violations(container)).toEqual([]);
  });

  it('manual entry with validation errors has no violations', async () => {
    const { container } = render(
      <ManualEntryPage
        isSubmitting={false}
        serverError={null}
        onSubmitRows={vi.fn()}
        onSwitchToUpload={noop}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Review Entries/ }));
    expect(await violations(container)).toEqual([]);
  });

  it('upload screen with an error has no violations', async () => {
    const { container } = render(
      <ReportUploadScreen
        isUploading={false}
        serverError="Synthetic server error"
        onUploadPdf={vi.fn()}
        onSwitchToManual={noop}
      />,
    );
    expect(await violations(container)).toEqual([]);
  });

  it('review screen with the continue-anyway prompt open has no violations', async () => {
    const { container } = render(
      <ExtractionReviewScreen
        observations={[obs('a', 'Hemoglobin', 'UNVERIFIED'), obs('b', 'Platelets', 'CONFIRMED')]}
        normalized={[]}
        warnings={['Synthetic notice']}
        unmatchedLines={[{ text: 'Hb 1O.6', reason: 'AMBIGUOUS_CHARACTERS', page: 1 }]}
        isBusy={false}
        errorMessage={null}
        onConfirmOrEdit={vi.fn().mockResolvedValue(true)}
        onAddManualObservation={vi.fn().mockResolvedValue(true)}
        onProceedToAnalysis={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Run Analysis/ }));
    await screen.findByRole('alertdialog');
    expect(await violations(container)).toEqual([]);
  });

  it('processing screen has no violations while running and after failure', async () => {
    const running = render(
      <ProcessingScreen
        stage="GENERATING_EXPLANATIONS"
        errorMessage={null}
        canRetry
        onRetry={noop}
        onReturnHome={noop}
      />,
    );
    expect(await violations(running.container)).toEqual([]);
    running.unmount();
    const failed = render(
      <ProcessingScreen
        stage="FAILED"
        errorMessage="Synthetic failure"
        canRetry
        onRetry={noop}
        onReturnHome={noop}
      />,
    );
    expect(await violations(failed.container)).toEqual([]);
  });

  it('results with the overview table have no violations', async () => {
    const { container } = render(
      <ResultsDashboardScreen
        credentials={null}
        analysisResults={[
          result('1', 'Hemoglobin', 'BELOW_RANGE'),
          result('2', 'MCV', 'NOT_ASSESSED'),
        ]}
        explanations={[]}
        isDeleting={false}
        errorMessage={null}
        sessionExpiredNotice={null}
        onDeleteSession={noop}
        onStartNew={noop}
      />,
    );
    expect(await violations(container)).toEqual([]);
  });

  it('the full app shell has no violations on first render', async () => {
    const { container } = render(<App apiClient={makeMockClient()} />);
    expect(await violations(container)).toEqual([]);
  });
});
