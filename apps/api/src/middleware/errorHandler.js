import { AppError } from '../lib/errors.js';

export function errorHandler(logger) {
  // Express identifies error handlers by their four arguments.
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, _next) => {
    let appError = err;
    if (!(err instanceof AppError)) {
      if (err?.type === 'entity.parse.failed')
        appError = new AppError('VALIDATION_FAILED', 'Malformed JSON body');
      else if (err?.code === 'LIMIT_FILE_SIZE')
        appError = new AppError('VALIDATION_FAILED', 'File is too large (max 20 MB)');
      else {
        logger.error({ err, requestId: req.id }, 'unhandled error');
        appError = new AppError('INTERNAL', 'Something went wrong');
      }
    }
    res.status(appError.status).json({
      error: {
        code: appError.code,
        message: appError.message,
        details: appError.details,
        requestId: req.id,
      },
    });
  };
}
