import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth } from '../../middleware/requireAuth.js';
import { validate } from '../../middleware/validate.js';
import { MAX_FILE_BYTES } from './files.service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
});
const idParam = z.object({ id: z.uuid() });
const downloadQuery = z.object({ t: z.string().min(10), inline: z.enum(['1']).optional() });

export function filesRouter(service) {
  const router = Router();

  router.post('/files', requireAuth, upload.single('file'), async (req, res) => {
    const file = await service.upload(req.ctx, {
      buffer: req.file?.buffer,
      originalName: req.file?.originalname ?? 'file',
    });
    res.status(201).json({
      data: {
        id: file.id,
        name: file.originalName,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
      },
    });
  });

  router.get('/files/:id/link', requireAuth, validate({ params: idParam }), async (req, res) => {
    res.json({ data: await service.createLink(req.ctx, req.valid.params.id) });
  });

  router.get(
    '/files/download',
    requireAuth,
    validate({ query: downloadQuery }),
    async (req, res) => {
      const { file, stream } = await service.open(req.ctx, req.valid.query.t);
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Content-Length', String(file.sizeBytes));
      // PDFs can open in the page viewer (?inline=1); everything else is always a download.
      const inline = req.valid.query.inline === '1' && file.mimeType === 'application/pdf';
      res.setHeader(
        'Content-Disposition',
        `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      stream.pipe(res);
    },
  );

  return router;
}
