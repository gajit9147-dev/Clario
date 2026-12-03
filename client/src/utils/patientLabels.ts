import type { VerificationStatus } from '../types/api';

export interface VerificationLabel {
  /** Short patient-facing words for the status. Never the raw enum. */
  readonly text: string;
  /** Which of the three visual treatments the label uses. A glyph backs the colour. */
  readonly tone: 'pending' | 'verified' | 'excluded';
  /** Sentence announced to screen-reader users after the status changes. */
  readonly announcement: string;
}

const LABELS: Record<VerificationStatus, VerificationLabel> = {
  UNVERIFIED: {
    text: 'Not checked yet',
    tone: 'pending',
    announcement: 'is not checked yet',
  },
  CONFIRMED: {
    text: 'Confirmed by you',
    tone: 'verified',
    announcement: 'confirmed by you',
  },
  CORRECTED: {
    text: 'Corrected by you',
    tone: 'verified',
    announcement: 'corrected and saved',
  },
  REJECTED: {
    text: 'Excluded',
    tone: 'excluded',
    announcement: 'excluded from the analysis',
  },
};

export function verificationLabel(status: VerificationStatus): VerificationLabel {
  return LABELS[status];
}

const TOKEN_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bBELOW_RANGE\b/g, 'below range'],
  [/\bABOVE_RANGE\b/g, 'above range'],
  [/\bWITHIN_RANGE\b/g, 'within range'],
  [/\bNOT_ASSESSED\b/g, 'not assessed'],
  [/\bPENDING_REVIEW\b/g, 'pending review'],
  [/\bUNVERIFIED\b/g, 'not checked yet'],
];

/**
 * Server messages sometimes carry internal status codes such as BELOW_RANGE. Show patients words.
 * Display only: the status values used for logic are never changed.
 */
export function humanizeStatusTokens(text: string): string {
  return TOKEN_WORDS.reduce((acc, [pattern, words]) => acc.replace(pattern, words), text);
}
