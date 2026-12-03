import type { NextFunction, Request, Response } from 'express';
import multer, { MulterError } from 'multer';
import { MAX_PDF_BYTES } from '../modules/extraction/index.js';
import { AppError, BadRequestError } from '../utils/errors.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PDF_BYTES,
    files: 1,
    fields: 0,
    parts: 2,
  },
});

const singlePdfHandler = upload.single('file');

export function pdfUploadMiddleware(req: Request, res: Response, next: NextFunction): void {
  singlePdfHandler(req, res, (err: unknown) => {
    if (err === undefined || err === null) {
      next();
      return;
    }

    if (err instanceof MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        next(
          new AppError({
            message: `Uploaded PDF exceeds maximum size of ${String(MAX_PDF_BYTES / (1024 * 1024))} MB`,
            statusCode: 413,
            code: 'PAYLOAD_TOO_LARGE',
          }),
        );
        return;
      }
      next(new BadRequestError(`Invalid file upload: ${err.message}`));
      return;
    }

    next(new BadRequestError('Invalid multipart PDF upload'));
  });
}
