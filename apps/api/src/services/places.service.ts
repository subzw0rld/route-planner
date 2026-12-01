import { createHash } from 'node:crypto';
import type { CacheClient } from '../lib/redis.js';
import { AppError } from '../lib/errors.js';

export interface PlaceSuggestion {
  placeId: string;
  primaryText: string;
  secondaryText: string;
  description: string;
}

export interface PlaceLocationResult {
  placeId: string;
  name: string;
  formattedAddress: string;
  lat: number;
  lng: number;
}

export interface PlacesServiceDeps {
  apiKey: string;
  cache: Pick<CacheClient, 'get' | 'set'>;
  fetchFn?: typeof fetch;
}

export class PlacesService {
  private readonly apiKey: string;
  private readonly cache: Pick<CacheClient, 'get' | 'set'>;
  private readonly fetchFn: typeof fetch;

  constructor(deps: PlacesServiceDeps) {
    this.apiKey = deps.apiKey;
    this.cache = deps.cache;
    this.fetchFn = deps.fetchFn ?? fetch;
  }

  private assertConfigured() {
    if (!this.apiKey) {
      throw new AppError(
        'GOOGLE_MAPS_API_KEY is not configured',
        503,
        'MAPS_KEY_UNCONFIGURED',
      );
    }
  }

  async autocomplete(
    input: string,
    sessionToken?: string,
  ): Promise<{ suggestions: PlaceSuggestion[]; cached: boolean }> {
    const normalized = input.trim().toLowerCase();
    const cacheKey = `places:ac:${createHash('sha256').update(normalized).digest('hex')}`;
    const cached = await this.cache.get<PlaceSuggestion[]>(cacheKey);
    if (cached) {
      return { suggestions: cached, cached: true };
    }

    this.assertConfigured();

    const response = await this.fetchFn(
      'https://places.googleapis.com/v1/places:autocomplete',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': this.apiKey,
        },
        body: JSON.stringify({
          input: input.trim(),
          ...(sessionToken ? { sessionToken } : {}),
        }),
      },
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new AppError(
        `Google Places autocomplete failed (${response.status}): ${errorText}`,
        502,
        'PLACES_UPSTREAM_ERROR',
      );
    }

    const data = (await response.json()) as {
      suggestions?: Array<{
        placePrediction?: {
          placeId?: string;
          text?: { text?: string };
          structuredFormat?: {
            mainText?: { text?: string };
            secondaryText?: { text?: string };
          };
        };
      }>;
    };

    const suggestions: PlaceSuggestion[] = (data.suggestions ?? [])
      .map((item) => item.placePrediction)
      .filter((p): p is NonNullable<typeof p> => Boolean(p?.placeId))
      .map((p) => {
        const primaryText = p.structuredFormat?.mainText?.text || p.text?.text || '';
        const secondaryText = p.structuredFormat?.secondaryText?.text || '';
        return {
          placeId: p.placeId!,
          primaryText,
          secondaryText,
          description: p.text?.text || [primaryText, secondaryText].filter(Boolean).join(', '),
        };
      });

    await this.cache.set(cacheKey, suggestions, 900);
    return { suggestions, cached: false };
  }

  async getPlaceDetails(
    placeId: string,
    sessionToken?: string,
  ): Promise<{ place: PlaceLocationResult; cached: boolean }> {
    const cacheKey = `places:detail:${placeId}`;
    const cached = await this.cache.get<PlaceLocationResult>(cacheKey);
    if (cached) {
      return { place: cached, cached: true };
    }

    this.assertConfigured();

    const url = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`);
    if (sessionToken) {
      url.searchParams.set('sessionToken', sessionToken);
    }

    const response = await this.fetchFn(url.toString(), {
      method: 'GET',
      headers: {
        'X-Goog-Api-Key': this.apiKey,
        'X-Goog-FieldMask': 'id,displayName,formattedAddress,location',
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new AppError(
        `Google Place details failed (${response.status}): ${errorText}`,
        502,
        'PLACES_UPSTREAM_ERROR',
      );
    }

    const data = (await response.json()) as {
      id?: string;
      displayName?: { text?: string };
      formattedAddress?: string;
      location?: { latitude?: number; longitude?: number };
    };

    if (
      typeof data.location?.latitude !== 'number' ||
      typeof data.location?.longitude !== 'number'
    ) {
      throw new AppError('Place coordinates not available', 404, 'PLACE_NOT_FOUND');
    }

    const place: PlaceLocationResult = {
      placeId: data.id || placeId,
      name: data.displayName?.text || data.formattedAddress || placeId,
      formattedAddress: data.formattedAddress || data.displayName?.text || '',
      lat: data.location.latitude,
      lng: data.location.longitude,
    };

    await this.cache.set(cacheKey, place, 86400);
    return { place, cached: false };
  }

  async reverseGeocode(
    lat: number,
    lng: number,
  ): Promise<{ name: string; formattedAddress: string; lat: number; lng: number; cached: boolean }> {
    const roundedLat = Number(lat.toFixed(4));
    const roundedLng = Number(lng.toFixed(4));
    const cacheKey = `places:rev:${roundedLat}:${roundedLng}`;
    const cached = await this.cache.get<{
      name: string;
      formattedAddress: string;
      lat: number;
      lng: number;
    }>(cacheKey);
    if (cached) {
      return { ...cached, cached: true };
    }

    this.assertConfigured();

    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${encodeURIComponent(this.apiKey)}`;
    const response = await this.fetchFn(url);
    if (!response.ok) {
      const errorText = await response.text();
      throw new AppError(
        `Google Geocoding failed (${response.status}): ${errorText}`,
        502,
        'GEOCODE_UPSTREAM_ERROR',
      );
    }

    const data = (await response.json()) as {
      results?: Array<{
        formatted_address?: string;
        address_components?: Array<{ long_name?: string }>;
      }>;
    };

    const top = data.results?.[0];
    const formattedAddress = top?.formatted_address || `${roundedLat}, ${roundedLng}`;
    const name = top?.address_components?.[0]?.long_name || formattedAddress;

    const payload = { name, formattedAddress, lat, lng };
    await this.cache.set(cacheKey, payload, 86400);
    return { ...payload, cached: false };
  }
}
