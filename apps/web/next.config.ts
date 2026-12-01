import fs from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';

function readRootEnvKey(key: string): string {
  if (process.env[key]) return process.env[key]!;
  try {
    const envPath = path.resolve(process.cwd(), '../../.env');
    if (!fs.existsSync(envPath)) return '';
    const content = fs.readFileSync(envPath, 'utf8');
    const match = content.match(new RegExp(`^${key}=(.+)$`, 'm'));
    return match ? match[1].trim().replace(/^['"]|['"]$/g, '') : '';
  } catch {
    return '';
  }
}

const nextConfig: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@route-planner/shared'],
  env: {
    NEXT_PUBLIC_GOOGLE_MAPS_API_KEY:
      readRootEnvKey('NEXT_PUBLIC_GOOGLE_MAPS_API_KEY') ||
      readRootEnvKey('GOOGLE_MAPS_API_KEY'),
  },
};

export default nextConfig;
