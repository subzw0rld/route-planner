import { createHash } from 'node:crypto';
import type { ComputeRoutesInput } from '@route-planner/shared';
import type { CacheClient } from '../lib/redis.js';
import { AppError } from '../lib/errors.js';

export interface RouteAlternative {
  routeId: string;
  description: string;
  distanceMeters: number;
  durationSeconds: number;
  encodedPolyline: string;
  waypoints: Array<{ lat: number; lng: number }>;
  isRecommended?: undefined;
}

export interface RoutesServiceDeps {
  apiKey: string;
  cache: Pick<CacheClient, 'get' | 'set'>;
  fetchFn?: typeof fetch;
}

export class RoutesService {
  private readonly apiKey: string;
  private readonly cache: Pick<CacheClient, 'get' | 'set'>;
  private readonly fetchFn: typeof fetch;

  constructor(deps: RoutesServiceDeps) {
    this.apiKey = deps.apiKey;
    this.cache = deps.cache;
    this.fetchFn = deps.fetchFn ?? fetch;
  }

  async computeRoutes(
    input: ComputeRoutesInput,
  ): Promise<{ routes: RouteAlternative[]; cached: boolean }> {
    const cacheKey = `routes:${createHash('sha256').update(JSON.stringify(input)).digest('hex')}`;
    const cachedRoutes = await this.cache.get<RouteAlternative[]>(cacheKey);
    if (cachedRoutes) {
      return { routes: cachedRoutes, cached: true };
    }

    if (!this.apiKey) {
      throw new AppError(
        'GOOGLE_MAPS_API_KEY is not configured',
        503,
        'MAPS_KEY_UNCONFIGURED',
      );
    }

    const body = {
      origin: {
        location: { latLng: { latitude: input.origin.lat, longitude: input.origin.lng } },
      },
      destination: {
        location: {
          latLng: { latitude: input.destination.lat, longitude: input.destination.lng },
        },
      },
      intermediates: (input.waypoints ?? []).map((wp) => ({
        via: true,
        location: { latLng: { latitude: wp.lat, longitude: wp.lng } },
      })),
      travelMode: 'DRIVE',
      computeAlternativeRoutes: true,
      units: 'METRIC',
    };

    const response = await this.fetchFn(
      'https://routes.googleapis.com/directions/v2:computeRoutes',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': this.apiKey,
          'X-Goog-FieldMask':
            'routes.duration,routes.distanceMeters,routes.description,routes.polyline.encodedPolyline',
        },
        body: JSON.stringify(body),
      },
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new AppError(
        `Google Routes API failed (${response.status}): ${errorText}`,
        502,
        'ROUTES_UPSTREAM_ERROR',
      );
    }

    const data = (await response.json()) as {
      routes?: Array<{
        description?: string;
        distanceMeters?: number;
        duration?: string;
        polyline?: { encodedPolyline?: string };
      }>;
    };

    const routes: RouteAlternative[] = (data.routes ?? []).map((route, idx) => ({
      routeId: `route-${idx + 1}`,
      description: route.description || `Route Option ${idx + 1}`,
      distanceMeters: route.distanceMeters ?? 0,
      durationSeconds: Number.parseInt((route.duration ?? '0s').replace('s', ''), 10) || 0,
      encodedPolyline: route.polyline?.encodedPolyline ?? '',
      waypoints: input.waypoints ?? [],
    }));

    await this.cache.set(cacheKey, routes, 3600);
    return { routes, cached: false };
  }
}
