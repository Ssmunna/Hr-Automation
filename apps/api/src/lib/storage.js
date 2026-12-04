import { Readable } from 'node:stream';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
} from '@aws-sdk/client-s3';

/** MinIO (S3 API). Interface: put(key, buffer, contentType), get(key) → { stream, size }, remove(key), ping(). */
export function createStorage({ endpoint, accessKey, secretKey, bucket }) {
  const s3 = new S3Client({
    endpoint,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: accessKey, secretAccessKey: secretKey },
  });
  return {
    bucket,
    async put(key, body, contentType) {
      await s3.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
      );
    },
    async get(key) {
      const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return { stream: res.Body, size: res.ContentLength };
    },
    async remove(key) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async ping() {
      await s3.send(new HeadBucketCommand({ Bucket: bucket }));
    },
  };
}

/** In-memory storage for tests. */
export function createMemoryStorage(bucket = 'test') {
  const objects = new Map();
  return {
    bucket,
    objects,
    async put(key, body) {
      objects.set(key, Buffer.from(body));
    },
    async get(key) {
      const buf = objects.get(key);
      if (!buf) throw new Error('NoSuchKey');
      return { stream: Readable.from(buf), size: buf.length };
    },
    async remove(key) {
      objects.delete(key);
    },
    async ping() {},
  };
}
