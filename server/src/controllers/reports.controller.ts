import type { NextFunction, Request, Response } from 'express';
import {
  buildObservationsFingerprint,
  createProcessLocalExplanationJobCache,
  type ExplanationJobCache,
  type ExplanationService,
} from '../modules/ai/index.js';
import type { AnalysisService } from '../modules/analysis/index.js';
import type { OcrService } from '../modules/ocr/index.js';
import {
  inspectAndExtractPdf,
  parseCbcReportLines,
  parseCbcReportText,
  parseCbcSourceLines,
  type ExtractedObservationInput,
  type ObservationConfirmationPatch,
} from '../modules/extraction/index.js';
import { SessionAccessDeniedError, type ReportSessionStore } from '../modules/ingestion/index.js';
import type { NormalizationService } from '../modules/normalization/index.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';

const MAX_EXPLANATION_SNAPSHOT_ATTEMPTS = 3;

interface ValidatedLocals<TParams = unknown, TBody = unknown> {
  params?: TParams;
  body?: TBody;
}

function getValidated<TParams = unknown, TBody = unknown>(
  res: Response,
): ValidatedLocals<TParams, TBody> | undefined {
  return res.locals['validated'] as ValidatedLocals<TParams, TBody> | undefined;
}

function readSessionAccessToken(req: Request): string {
  const token = req.header('x-session-token');
  return typeof token === 'string' ? token.trim() : '';
}

function readSessionParam(req: Request, res: Response): string {
  const validated = getValidated<{ sessionId?: string }>(res);
  return (
    validated?.params?.sessionId ??
    (typeof req.params['sessionId'] === 'string' ? req.params['sessionId'] : '')
  );
}

function forwardSessionError(err: unknown, next: NextFunction, onNotFound?: () => void): void {
  if (err instanceof NotFoundError) {
    onNotFound?.();
  }
  if (err instanceof SessionAccessDeniedError) {
    next(new ForbiddenError(err.message));
    return;
  }
  next(err);
}

export function createReportsController(deps: {
  sessionStore: ReportSessionStore;
  normalizationService: NormalizationService;
  analysisService: AnalysisService;
  explanationService: ExplanationService;
  ocrService: OcrService;
  explanationJobCache?: ExplanationJobCache;
}) {
  const jobCache = deps.explanationJobCache ?? createProcessLocalExplanationJobCache();

  return {
    createSession: (req: Request, res: Response): void => {
      const validated = getValidated<unknown, { observations: ExtractedObservationInput[] }>(res);
      const body = validated?.body ?? (req.body as { observations: ExtractedObservationInput[] });
      const session = deps.sessionStore.createSession(body.observations);
      const normalized = deps.normalizationService.normalizeObservations(session.observations);
      sendSuccess(res, 201, {
        ...session,
        normalized,
      });
    },

    uploadPdfSession: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const uploadedFile = req.file;
        if (uploadedFile === undefined) {
          throw new BadRequestError('PDF file is required in multipart field "file"');
        }

        const outcome = await inspectAndExtractPdf(uploadedFile.buffer);
        let parsed: ReturnType<typeof parseCbcReportLines>;
        let totalPages: number;
        let extractionMethod: 'TEXT_LAYER' | 'OCR';
        let ocrSummary: { pagesProcessed: number; averageConfidence: number } | undefined;

        if (outcome.kind === 'TEXT_LAYER') {
          extractionMethod = 'TEXT_LAYER';
          totalPages = outcome.result.totalPages;
          parsed = parseCbcReportLines(
            outcome.result.lines,
            deps.normalizationService,
            'PDF_TEXT',
            outcome.result.linePages,
          );
        } else if (outcome.kind === 'SCANNED') {
          const ocr = await deps.ocrService.recognizePdf(
            new Uint8Array(uploadedFile.buffer),
            outcome.totalPages,
          );
          extractionMethod = 'OCR';
          totalPages = outcome.totalPages;
          ocrSummary = {
            pagesProcessed: ocr.pagesProcessed,
            averageConfidence: Math.round(ocr.averageConfidence),
          };
          parsed = parseCbcSourceLines(
            ocr.lines.map((line) => ({
              text: line.text,
              page: line.page,
              source: 'OCR' as const,
              confidence: line.confidence,
              minWordConfidence: line.minWordConfidence,
            })),
            deps.normalizationService,
          );
          if (ocr.lines.length === 0) {
            throw new BadRequestError(
              'No readable text was found in this scanned PDF; please enter CBC values manually',
            );
          }
        } else {
          throw new BadRequestError('PDF contains no extractable text');
        }

        const session = deps.sessionStore.createSession(parsed.observations);
        const normalized = deps.normalizationService.normalizeObservations(session.observations);
        const warnings =
          extractionMethod === 'OCR'
            ? [
                'This report was read with OCR from a scanned image. OCR can misread digits, units and ranges. Every value is unverified: compare each row with your original report before confirming.',
                ...parsed.warnings,
              ]
            : parsed.warnings;

        sendSuccess(res, 201, {
          ...session,
          totalPages,
          extractionMethod,
          ...(ocrSummary !== undefined ? { ocr: ocrSummary } : {}),
          skippedLinesCount: parsed.skippedLinesCount,
          warnings,
          unmatchedLines: parsed.unmatchedLines,
          normalized,
        });
      } catch (err) {
        next(err);
      }
    },

    parseTextSession: (_req: Request, res: Response): void => {
      const validated = getValidated<unknown, { reportText: string }>(res);
      const reportText = validated?.body?.reportText ?? '';
      const parsed = parseCbcReportText(reportText, deps.normalizationService);
      const session = deps.sessionStore.createSession(parsed.observations);
      const normalized = deps.normalizationService.normalizeObservations(session.observations);

      sendSuccess(res, 201, {
        ...session,
        skippedLinesCount: parsed.skippedLinesCount,
        warnings: parsed.warnings,
        unmatchedLines: parsed.unmatchedLines,
        normalized,
      });
    },

    getSession: (req: Request, res: Response, next: NextFunction): void => {
      const sessionId = readSessionParam(req, res);
      try {
        const token = readSessionAccessToken(req);
        const session = deps.sessionStore.getSession(sessionId, token);
        sendSuccess(res, 200, session);
      } catch (err) {
        forwardSessionError(err, next, () => {
          jobCache.invalidate(sessionId);
        });
      }
    },

    deleteSession: (req: Request, res: Response, next: NextFunction): void => {
      const sessionId = readSessionParam(req, res);
      try {
        const token = readSessionAccessToken(req);
        deps.sessionStore.deleteSession(sessionId, token);
        jobCache.invalidate(sessionId);
        sendSuccess(res, 200, { deleted: true, sessionId });
      } catch (err) {
        forwardSessionError(err, next, () => {
          jobCache.invalidate(sessionId);
        });
      }
    },

    addManualObservation: (req: Request, res: Response, next: NextFunction): void => {
      const sessionId = readSessionParam(req, res);
      try {
        const validated = getValidated<{ sessionId: string }, ExtractedObservationInput>(res);
        const observationInput = validated?.body ?? (req.body as ExtractedObservationInput);
        const token = readSessionAccessToken(req);

        const updated = deps.sessionStore.addObservation(sessionId, token, {
          ...observationInput,
          provenance: { source: 'MANUAL', confidence: null, page: null, reviewFlags: [] },
        });
        jobCache.invalidate(sessionId);
        const normalized = deps.normalizationService.normalizeObservations(updated.observations);
        sendSuccess(res, 201, {
          ...updated,
          normalized,
        });
      } catch (err) {
        forwardSessionError(err, next, () => {
          jobCache.invalidate(sessionId);
        });
      }
    },

    confirmObservation: (req: Request, res: Response, next: NextFunction): void => {
      const sessionId = readSessionParam(req, res);
      try {
        const validated = getValidated<
          { sessionId: string; observationId: string },
          ObservationConfirmationPatch
        >(res);
        const observationId =
          validated?.params?.observationId ??
          (typeof req.params['observationId'] === 'string' ? req.params['observationId'] : '');
        const patch = validated?.body ?? (req.body as ObservationConfirmationPatch);
        const token = readSessionAccessToken(req);

        const updated = deps.sessionStore.confirmObservation(
          sessionId,
          token,
          observationId,
          patch,
        );
        jobCache.invalidate(sessionId);
        const normalized = deps.normalizationService.normalizeObservations(updated.observations);
        sendSuccess(res, 200, {
          ...updated,
          normalized,
        });
      } catch (err) {
        forwardSessionError(err, next, () => {
          jobCache.invalidate(sessionId);
        });
      }
    },

    getNormalizedObservations: (req: Request, res: Response, next: NextFunction): void => {
      const sessionId = readSessionParam(req, res);
      try {
        const token = readSessionAccessToken(req);
        const session = deps.sessionStore.getSession(sessionId, token);
        const normalized = deps.normalizationService.normalizeObservations(session.observations);

        sendSuccess(res, 200, {
          sessionId: session.sessionId,
          normalized,
        });
      } catch (err) {
        forwardSessionError(err, next, () => {
          jobCache.invalidate(sessionId);
        });
      }
    },

    analyzeSession: (req: Request, res: Response, next: NextFunction): void => {
      const sessionId = readSessionParam(req, res);
      try {
        const token = readSessionAccessToken(req);
        const session = deps.sessionStore.getSession(sessionId, token);
        const results = deps.analysisService.analyzeObservations(session.observations);

        sendSuccess(res, 200, {
          sessionId: session.sessionId,
          results,
        });
      } catch (err) {
        forwardSessionError(err, next, () => {
          jobCache.invalidate(sessionId);
        });
      }
    },

    explainSession: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      const sessionId = readSessionParam(req, res);
      const token = readSessionAccessToken(req);

      try {
        for (let attempt = 0; attempt < MAX_EXPLANATION_SNAPSHOT_ATTEMPTS; attempt += 1) {
          const snapshotSession = deps.sessionStore.getSession(sessionId, token);
          const targetFingerprint = buildObservationsFingerprint(snapshotSession.observations);

          const result = await jobCache.runOrReuse(
            sessionId,
            snapshotSession.observations,
            async () => {
              const analysisResults = deps.analysisService.analyzeObservations(
                snapshotSession.observations,
              );
              const explanations =
                await deps.explanationService.explainAnalysisResults(analysisResults);
              return { analysisResults, explanations };
            },
          );

          // Re-verify session existence, authorization, and matching observation snapshot
          // after EVERY asynchronous computation to ensure outdated or deleted snapshots
          // are never returned.
          const verifiedSession = deps.sessionStore.getSession(sessionId, token);
          const postFingerprint = buildObservationsFingerprint(verifiedSession.observations);

          if (postFingerprint === targetFingerprint) {
            if (!res.writableEnded) {
              sendSuccess(res, 200, {
                sessionId: verifiedSession.sessionId,
                analysisResults: result.analysisResults,
                explanations: result.explanations,
              });
            }
            return;
          }

          jobCache.invalidate(sessionId, targetFingerprint);
        }

        jobCache.invalidate(sessionId);
        throw new ConflictError(
          'Session observations were modified concurrently while explanations were generating; please retry after completing edits.',
        );
      } catch (err) {
        forwardSessionError(err, next, () => {
          jobCache.invalidate(sessionId);
        });
      }
    },
  };
}
