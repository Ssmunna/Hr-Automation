import { createHash, randomUUID } from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import { AppError } from '../../lib/errors.js';
import { createFileToken, verifyFileToken } from '../../lib/signedLink.js';

export const MAX_FILE_BYTES = 20 * 1024 * 1024;

// Detected from the bytes, never from the client's header or file name.
const ALLOWED_TYPES = new Map([
  ['application/pdf', 'pdf'],
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['application/x-cfb', 'doc'], // legacy .doc (OLE container)
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
]);

export function createFilesService({ prisma, storage, secret }) {
  return {
    async upload(ctx, { buffer, originalName, tokenId }) {
      if (!buffer?.length) throw new AppError('VALIDATION_FAILED', 'Empty file');
      if (buffer.length > MAX_FILE_BYTES)
        throw new AppError('VALIDATION_FAILED', 'File is too large (max 20 MB)');
      const detected = await fileTypeFromBuffer(buffer);
      const ext = detected && ALLOWED_TYPES.get(detected.mime);
      if (!ext) throw new AppError('VALIDATION_FAILED', 'This file type is not allowed');

      const objectKey = `${randomUUID()}.${ext}`;
      await storage.put(objectKey, buffer, detected.mime);
      return prisma.file.create({
        data: {
          bucket: storage.bucket,
          objectKey,
          originalName: originalName.slice(0, 255),
          mimeType: detected.mime,
          sizeBytes: buffer.length,
          sha256: createHash('sha256').update(buffer).digest('hex'),
          uploadedByUserId: ctx?.userId ?? null,
          uploadedViaToken: tokenId ?? null,
        },
      });
    },

    // Until RBAC (F-06) and the modules that own files exist, only the uploader may link a file.
    async createLink(ctx, fileId) {
      const file = await prisma.file.findFirst({
        where: { id: fileId, deletedAt: null, uploadedByUserId: ctx.userId },
      });
      if (!file) throw new AppError('NOT_FOUND', 'File not found');
      const { token, expiresAt } = createFileToken(secret, { fileId, userId: ctx.userId });
      return { url: `/api/v1/files/download?t=${token}`, expiresAt };
    },

    async open(ctx, token) {
      const { fileId, userId } = verifyFileToken(secret, token);
      if (userId !== ctx.userId) throw new AppError('NOT_FOUND', 'File not found');
      const file = await prisma.file.findFirst({ where: { id: fileId, deletedAt: null } });
      if (!file) throw new AppError('NOT_FOUND', 'File not found');
      const { stream } = await storage.get(file.objectKey);
      return { file, stream };
    },
  };
}
