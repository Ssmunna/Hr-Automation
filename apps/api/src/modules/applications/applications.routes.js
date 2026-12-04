import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { hit } from '../../lib/rateLimit.js';
import { verifyUploadToken } from '../../lib/signedLink.js';
import { validate } from '../../middleware/validate.js';
import { MAX_FILE_BYTES } from '../files/files.service.js';

const slugParam = z.object({
  slug: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(160),
});
const tokenParam = z.object({ token: z.string().min(20).max(200) });
const submitBody = z.object({ versionId: z.uuid(), answers: z.record(z.string(), z.unknown()) });
const editBody = z.object({
  answers: z.record(z.string(), z.unknown()),
  revision: z.number().int().positive(),
});
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
});

/** Candidate endpoints: no session; limited per IP; files only with an upload token from the form request. */
export function publicApplicationsRouter(service, filesService, { redis, env }) {
  const router = Router();
  const limit = (name, max, windowSec) => async (req, _res, next) => {
    try {
      await hit(redis, `${name}:${req.ip}`, { limit: max, windowSec });
      next();
    } catch (e) {
      next(e);
    }
  };
  const uploadTid = (req) => {
    const header = req.get('x-upload-token');
    if (!header) return undefined;
    return verifyUploadToken(env.SESSION_SECRET, header).tid;
  };

  router.get(
    '/public/jobs/:slug/application-form',
    limit('pub-read', 120, 60),
    validate({ params: slugParam }),
    async (req, res) => res.json({ data: await service.formFor(req.valid.params.slug) }),
  );

  router.post(
    '/public/files',
    limit('pub-upload', 20, 600),
    upload.single('file'),
    async (req, res) => {
      const token = req.get('x-upload-token');
      if (!token)
        throw new AppError('TOKEN_INVALID', 'The upload session is missing. Reload the page.');
      const { tid } = verifyUploadToken(env.SESSION_SECRET, token);
      const file = await filesService.upload(null, {
        buffer: req.file?.buffer,
        originalName: req.file?.originalname ?? 'file',
        tokenId: tid,
      });
      res.status(201).json({
        data: {
          fileId: file.id,
          name: file.originalName,
          size: file.sizeBytes,
          mimeType: file.mimeType,
        },
      });
    },
  );

  router.post(
    '/public/jobs/:slug/applications',
    limit('pub-apply', 5, 600),
    validate({ params: slugParam, body: submitBody }),
    async (req, res) => {
      const result = await service.submit({
        slug: req.valid.params.slug,
        ...req.valid.body,
        uploadTid: uploadTid(req),
        ip: req.ip,
      });
      res.status(201).json({ data: { statusUrl: result.statusPath } });
    },
  );

  router.get(
    '/public/status/:token',
    limit('pub-status', 60, 60),
    validate({ params: tokenParam }),
    async (req, res) => res.json({ data: await service.status(req.valid.params.token) }),
  );
  router.get(
    '/public/status/:token/application',
    limit('pub-status', 60, 60),
    validate({ params: tokenParam }),
    async (req, res) => res.json({ data: await service.editView(req.valid.params.token) }),
  );
  router.put(
    '/public/status/:token/application',
    limit('pub-edit', 20, 600),
    validate({ params: tokenParam, body: editBody }),
    async (req, res) => {
      res.json({
        data: await service.edit(req.valid.params.token, {
          ...req.valid.body,
          uploadTid: uploadTid(req),
          ip: req.ip,
        }),
      });
    },
  );
  return router;
}
