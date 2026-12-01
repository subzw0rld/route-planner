import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

export interface AppConfig {
  port: number;
  databaseUrl: string;
  redisUrl: string;
  jwtSecret: string;
  webOrigin: string;
  googleMapsApiKey: string;
  googleClientId: string;
  geminiApiKey: string;
  uploadDir: string;
}

export function loadConfig(): AppConfig {
  return {
    port: Number(process.env.API_PORT || 4000),
    databaseUrl:
      process.env.DATABASE_URL ||
      'postgresql://subroto@localhost:5432/route_planner?schema=public',
    redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
    jwtSecret: process.env.JWT_SECRET || 'dev-route-planner-jwt-secret-change-in-prod',
    webOrigin: process.env.WEB_ORIGIN || 'http://localhost:3000',
    googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || '',
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || './uploads'),
  };
}
