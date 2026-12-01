import { randomUUID } from 'node:crypto';
import { createReadStream, type ReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../lib/errors.js';

export interface SavedMediaFile {
  filename: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
}

export interface StoredFileInfo {
  filename: string;
  sizeBytes: number;
  mimeType: string;
}

export interface StorageProvider {
  saveFile(buffer: Buffer, mimeType: string, originalName?: string): Promise<SavedMediaFile>;
  getFileInfo(filename: string): Promise<StoredFileInfo>;
  createReadStream(filename: string, options?: { start?: number; end?: number }): ReadStream;
  deleteFile(filename: string): Promise<void>;
}

const ALLOWED_PREFIXES = ['image/', 'audio/', 'video/'];

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/webm': '.webm',
  'audio/wav': '.wav',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

export class LocalDiskStorageProvider implements StorageProvider {
  private readonly uploadDir: string;

  constructor(uploadDir: string) {
    this.uploadDir = path.resolve(uploadDir);
  }

  private resolveSafePath(filename: string): string {
    const safeName = path.basename(filename);
    if (!safeName || safeName !== filename || safeName.includes('..')) {
      throw new AppError('Invalid media filename', 400, 'INVALID_FILENAME');
    }
    const fullPath = path.resolve(this.uploadDir, safeName);
    if (!fullPath.startsWith(this.uploadDir + path.sep) && fullPath !== this.uploadDir) {
      throw new AppError('Invalid media filename', 400, 'INVALID_FILENAME');
    }
    return fullPath;
  }

  async saveFile(buffer: Buffer, mimeType: string, originalName?: string): Promise<SavedMediaFile> {
    if (!ALLOWED_PREFIXES.some((prefix) => mimeType.startsWith(prefix))) {
      throw new AppError(`Unsupported media type: ${mimeType}`, 415, 'UNSUPPORTED_MEDIA_TYPE');
    }

    await fs.mkdir(this.uploadDir, { recursive: true });
    const fallbackExt = originalName ? path.extname(originalName) : '';
    const ext = MIME_TO_EXT[mimeType] || fallbackExt || '.bin';
    const filename = `${randomUUID()}${ext}`;
    const fullPath = path.join(this.uploadDir, filename);

    await fs.writeFile(fullPath, buffer);

    return {
      filename,
      url: `/api/uploads/media/${filename}`,
      mimeType,
      sizeBytes: buffer.byteLength,
    };
  }

  async getFileInfo(filename: string): Promise<StoredFileInfo> {
    const fullPath = this.resolveSafePath(filename);
    try {
      const stat = await fs.stat(fullPath);
      const ext = path.extname(filename).toLowerCase();
      return {
        filename,
        sizeBytes: stat.size,
        mimeType: EXT_TO_MIME[ext] || 'application/octet-stream',
      };
    } catch {
      throw new AppError('Media file not found', 404, 'MEDIA_NOT_FOUND');
    }
  }

  createReadStream(filename: string, options?: { start?: number; end?: number }): ReadStream {
    const fullPath = this.resolveSafePath(filename);
    return createReadStream(fullPath, options);
  }

  async deleteFile(filename: string): Promise<void> {
    const fullPath = this.resolveSafePath(filename);
    await fs.rm(fullPath, { force: true });
  }
}

export { LocalDiskStorageProvider as LocalStorageService };
