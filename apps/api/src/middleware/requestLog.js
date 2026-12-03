/** One log line per request. The query string is dropped because download links carry a token. */
export function requestLog(logger) {
  return (req, res, next) => {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      logger.info(
        {
          requestId: req.id,
          method: req.method,
          path: req.originalUrl.split('?')[0],
          status: res.statusCode,
          ms: Number((process.hrtime.bigint() - started) / 1_000_000n),
          userId: req.ctx?.userId,
        },
        'request',
      );
    });
    next();
  };
}
