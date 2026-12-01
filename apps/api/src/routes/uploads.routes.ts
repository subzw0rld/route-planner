import type { FastifyInstance } from 'fastify';
import { AppError } from '../lib/errors.js';
import type { StorageProvider } from '../services/storage.service.js';
import type { OdometerService } from '../services/odometer.service.js';

function parseByteRange(
  rangeHeader: string,
  sizeBytes: number,
): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;

  const start = rawStart ? Number.parseInt(rawStart, 10) : Math.max(0, sizeBytes - Number.parseInt(rawEnd, 10));
  const end = rawStart
    ? rawEnd
      ? Math.min(sizeBytes - 1, Number.parseInt(rawEnd, 10))
      : sizeBytes - 1
    : sizeBytes - 1;

  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= sizeBytes) {
    return null;
  }
  return { start, end };
}

export function registerUploadsRoutes(
  app: FastifyInstance,
  storageService: StorageProvider,
  odometerService: OdometerService,
) {
  app.post(
    '/api/uploads/media',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const file = await request.file();
      if (!file) {
        throw new AppError('No file uploaded', 400, 'FILE_REQUIRED');
      }
      const buffer = await file.toBuffer();
      const saved = await storageService.saveFile(buffer, file.mimetype, file.filename);
      return reply.code(201).send(saved);
    },
  );

  app.get('/api/uploads/media/:filename', async (request, reply) => {
    const { token } = request.query as { token?: string };
    if (!request.headers.authorization && token) {
      request.headers.authorization = `Bearer ${token}`;
    }
    await app.authenticate(request, reply);

    const { filename } = request.params as { filename: string };
    const info = await storageService.getFileInfo(filename);
    const rangeHeader = request.headers.range;

    if (rangeHeader) {
      const parsed = parseByteRange(rangeHeader, info.sizeBytes);
      if (!parsed) {
        return reply
          .code(416)
          .type('application/json')
          .header('Content-Range', `bytes */${info.sizeBytes}`)
          .send({ error: 'RANGE_NOT_SATISFIABLE', message: 'Invalid byte range' });
      }
      const chunkLength = parsed.end - parsed.start + 1;
      return reply
        .code(206)
        .header('Accept-Ranges', 'bytes')
        .header('Content-Type', info.mimeType)
        .header('Content-Range', `bytes ${parsed.start}-${parsed.end}/${info.sizeBytes}`)
        .header('Content-Length', chunkLength)
        .send(storageService.createReadStream(filename, parsed));
    }

    return reply
      .header('Accept-Ranges', 'bytes')
      .header('Content-Type', info.mimeType)
      .header('Content-Length', info.sizeBytes)
      .send(storageService.createReadStream(filename));
  });

  app.post(
    '/api/uploads/odometer',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const file = await request.file();
      if (!file) {
        throw new AppError('Odometer image is required', 400, 'FILE_REQUIRED');
      }
      if (!file.mimetype.startsWith('image/')) {
        throw new AppError('Odometer upload must be an image', 415, 'INVALID_IMAGE');
      }

      const buffer = await file.toBuffer();
      const saved = await storageService.saveFile(buffer, file.mimetype, file.filename);
      const extraction = await odometerService.extractFromImageBuffer(buffer, file.mimetype);
      return reply.code(201).send({
        imageUrl: saved.url,
        extraction,
      });
    },
  );
}
