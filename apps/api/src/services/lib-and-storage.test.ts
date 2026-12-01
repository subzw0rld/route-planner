import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { RedisCacheService } from '../lib/redis.js';
import { LocalDiskStorageProvider } from '../services/storage.service.js';
import { loadConfig } from '../config.js';
import { getPrismaClient } from '../lib/prisma.js';

describe('RedisCacheService, Config, Prisma & LocalDiskStorageProvider', () => {
  const createdDirs: string[] = [];

  afterAll(async () => {
    for (const dir of createdDirs) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('loads config defaults and overrides, and creates singleton PrismaClient', () => {
    const prevEnv = { ...process.env };
    delete process.env.API_PORT;
    delete process.env.DATABASE_URL;
    delete process.env.REDIS_URL;
    delete process.env.JWT_SECRET;
    delete process.env.WEB_ORIGIN;
    delete process.env.GOOGLE_MAPS_API_KEY;
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GEMINI_API_KEY;
    delete process.env.UPLOAD_DIR;

    const defaults = loadConfig();
    expect(defaults.port).toBe(4000);
    expect(defaults.databaseUrl).toContain('postgresql://');

    process.env.API_PORT = '4500';
    process.env.GOOGLE_MAPS_API_KEY = 'gm-key';
    process.env.GOOGLE_CLIENT_ID = 'gc-id';
    process.env.GEMINI_API_KEY = 'gem-key';
    process.env.UPLOAD_DIR = './custom-uploads';

    const custom = loadConfig();
    expect(custom.port).toBe(4500);
    expect(custom.googleMapsApiKey).toBe('gm-key');

    Object.assign(process.env, prevEnv);

    const p1 = getPrismaClient();
    const p2 = getPrismaClient();
    expect(p1).toBe(p2);
  });

  it('handles get, set, del, delByPattern, corrupt JSON, and disconnect', async () => {
    const mockRedis = {
      get: vi.fn(),
      set: vi.fn(),
      del: vi.fn(),
      keys: vi.fn(),
      quit: vi.fn(),
    };
    const cache = new RedisCacheService(mockRedis as never);

    mockRedis.get.mockResolvedValueOnce(null);
    expect(await cache.get('k1')).toBeNull();

    mockRedis.get.mockResolvedValueOnce('{"a":1}');
    expect(await cache.get('k1')).toEqual({ a: 1 });

    mockRedis.get.mockResolvedValueOnce('not-json');
    expect(await cache.get('k1')).toBeNull();

    await cache.set('k1', { a: 1 }, 60);
    expect(mockRedis.set).toHaveBeenCalledWith('k1', '{"a":1}', 'EX', 60);

    await cache.set('k2', { b: 2 }, 0);
    expect(mockRedis.set).toHaveBeenCalledWith('k2', '{"b":2}');

    await cache.del('k1');
    expect(mockRedis.del).toHaveBeenCalledWith('k1');

    mockRedis.keys.mockResolvedValueOnce(['d:1', 'd:2']);
    await cache.delByPattern('d:*');
    expect(mockRedis.del).toHaveBeenCalledWith('d:1', 'd:2');

    mockRedis.keys.mockResolvedValueOnce([]);
    await cache.delByPattern('empty:*');

    await cache.disconnect();
    expect(mockRedis.quit).toHaveBeenCalled();
  });

  it('saves, stats, streams, deletes media files, and prevents path traversal', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rp-uploads-'));
    createdDirs.push(tmpDir);
    const storage = new LocalDiskStorageProvider(tmpDir);

    const saved = await storage.saveFile(Buffer.from('hello-world'), 'image/jpeg', 'odo.jpg');
    expect(saved.url).toMatch(/^\/api\/uploads\/media\/.+\.jpg$/);
    expect(saved.sizeBytes).toBe(11);

    const info = await storage.getFileInfo(saved.filename);
    expect(info.sizeBytes).toBe(11);
    expect(info.mimeType).toBe('image/jpeg');

    const stream = storage.createReadStream(saved.filename, { start: 0, end: 4 });
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.from(chunk));
    }
    expect(Buffer.concat(chunks).toString()).toBe('hello');

    await storage.deleteFile(saved.filename);
    await expect(storage.getFileInfo(saved.filename)).rejects.toMatchObject({ statusCode: 404 });
    await expect(storage.getFileInfo('../secret.txt')).rejects.toMatchObject({ statusCode: 400 });

    const savedFallback = await storage.saveFile(Buffer.from('gif'), 'image/gif', 'anim.gif');
    expect(savedFallback.url).toMatch(/^\/api\/uploads\/media\/.+\.gif$/);

    const savedBin = await storage.saveFile(Buffer.from('bin'), 'image/x-custom');
    expect(savedBin.url).toMatch(/^\/api\/uploads\/media\/.+\.bin$/);
    expect((await storage.getFileInfo(savedBin.filename)).mimeType).toBe('application/octet-stream');

    await expect(
      storage.saveFile(Buffer.from('bad'), 'application/x-msdownload', 'bad.exe'),
    ).rejects.toMatchObject({ statusCode: 415 });
  });
});
