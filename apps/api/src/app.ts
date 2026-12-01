import fs from 'node:fs';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import { ZodError } from 'zod';
import type { PrismaClient } from '@prisma/client';
import { loadConfig, type AppConfig } from './config.js';
import { getPrismaClient } from './lib/prisma.js';
import { RedisCacheService, type CacheClient } from './lib/redis.js';
import { AppError } from './lib/errors.js';
import { AuthService } from './services/auth.service.js';
import { TripsService } from './services/trips.service.js';
import { RoutesService } from './services/routes.service.js';
import { PlacesService } from './services/places.service.js';
import { OdometerService } from './services/odometer.service.js';
import { DashboardService } from './services/dashboard.service.js';
import { LocalDiskStorageProvider } from './services/storage.service.js';
import { registerAuthRoutes } from './routes/auth.routes.js';
import { registerTripsRoutes } from './routes/trips.routes.js';
import { registerPlacesRoutes } from './routes/places.routes.js';
import { registerDashboardRoutes } from './routes/dashboard.routes.js';
import { registerUploadsRoutes } from './routes/uploads.routes.js';

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; email: string };
    user: { sub: string; email: string };
  }
}

export interface BuildAppOptions {
  config?: AppConfig;
  prisma?: PrismaClient;
  cache?: CacheClient;
  routesService?: RoutesService;
  placesService?: PlacesService;
  odometerService?: OdometerService;
  googleClient?: { verifyIdToken: (opts: { idToken: string; audience?: string }) => Promise<unknown> };
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const config = options.config ?? loadConfig();
  const prisma = options.prisma ?? getPrismaClient();
  const cache = options.cache ?? new RedisCacheService(config.redisUrl);

  fs.mkdirSync(config.uploadDir, { recursive: true });

  const app = Fastify({ logger: false });

  await app.register(cors, {
    origin: config.webOrigin,
    credentials: true,
  });

  await app.register(jwt, {
    secret: config.jwtSecret,
  });

  await app.register(multipart, {
    limits: {
      fileSize: 50 * 1024 * 1024, // 50MB for audio/video/odometer uploads
    },
  });

  app.decorate('authenticate', async (request: FastifyRequest) => {
    try {
      await request.jwtVerify();
    } catch {
      throw new AppError('Unauthorized', 401, 'UNAUTHORIZED');
    }
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({
        error: error.code,
        message: error.message,
      });
    }
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: 'VALIDATION_ERROR',
        message: 'Invalid request payload',
        issues: error.issues,
      });
    }
    return reply.code(500).send({
      error: 'INTERNAL_SERVER_ERROR',
      message: error instanceof Error ? error.message : 'Unexpected server error',
    });
  });

  const authService = new AuthService({
    prisma,
    cache,
    signToken: async (payload) => app.jwt.sign(payload),
    googleClientId: config.googleClientId || undefined,
    googleClient: options.googleClient as never,
  });
  const tripsService = new TripsService({ prisma, cache });
  const routesService =
    options.routesService ??
    new RoutesService({ apiKey: config.googleMapsApiKey, cache });
  const placesService =
    options.placesService ??
    new PlacesService({ apiKey: config.googleMapsApiKey, cache });
  const odometerService =
    options.odometerService ?? new OdometerService({ apiKey: config.geminiApiKey });
  const dashboardService = new DashboardService({ prisma, cache });
  const storageService = new LocalDiskStorageProvider(config.uploadDir);

  app.get('/health', async () => ({ status: 'ok' }));

  registerAuthRoutes(app, authService);
  registerTripsRoutes(app, tripsService, routesService);
  registerPlacesRoutes(app, placesService);
  registerDashboardRoutes(app, dashboardService);
  registerUploadsRoutes(app, storageService, odometerService);

  return app;
}
