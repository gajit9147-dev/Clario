export type ErrorCode =
  | 'BAD_REQUEST'
  | 'VALIDATION_ERROR'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'OCR_TIMEOUT'
  | 'PDF_TIMEOUT'
  | 'SERVICE_UNAVAILABLE'
  | 'AI_UNAVAILABLE'
  | 'AI_TIMEOUT'
  | 'AI_RATE_LIMITED'
  | 'AI_INVALID_OUTPUT'
  | 'INTERNAL_ERROR';

export interface ErrorDetail {
  path: string;
  message: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details: readonly ErrorDetail[] | undefined;
  public readonly isOperational: boolean;

  constructor(options: {
    message: string;
    statusCode: number;
    code: ErrorCode;
    details?: readonly ErrorDetail[];
    isOperational?: boolean;
  }) {
    super(options.message);
    this.name = new.target.name;
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.details = options.details;
    this.isOperational = options.isOperational ?? true;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Bad request', details?: readonly ErrorDetail[]) {
    super({
      message,
      statusCode: 400,
      code: 'BAD_REQUEST',
      ...(details !== undefined ? { details } : {}),
    });
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details?: readonly ErrorDetail[]) {
    super({
      message,
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      ...(details !== undefined ? { details } : {}),
    });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Access denied') {
    super({
      message,
      statusCode: 403,
      code: 'FORBIDDEN',
    });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super({
      message,
      statusCode: 404,
      code: 'NOT_FOUND',
    });
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource conflict') {
    super({
      message,
      statusCode: 409,
      code: 'CONFLICT',
    });
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = 'Service temporarily unavailable') {
    super({
      message,
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
    });
  }
}

export class InternalError extends AppError {
  constructor(message = 'Internal server error') {
    super({
      message,
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      isOperational: false,
    });
  }
}
