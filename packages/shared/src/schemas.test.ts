import { describe, expect, it } from 'vitest';
import {
  BiometricRegisterSchema,
  BiometricVerifySchema,
  ComputeRoutesSchema,
  CreateAoiSchema,
  CreateJournalSchema,
  CreateTripSchema,
  EndTripOdometerSchema,
  ForgotPasswordSchema,
  GoogleAuthSchema,
  ListTripsQuerySchema,
  LoginSchema,
  PlaceDetailsQuerySchema,
  PlacesAutocompleteQuerySchema,
  RecordOdometerSchema,
  RefreshTokenSchema,
  RegisterSchema,
  RerouteDayStopSchema,
  ResetPasswordSchema,
  ReverseGeocodeQuerySchema,
  ShareTripSchema,
  UpdateAoiSchema,
  UpdateJournalSchema,
  UpdateTripDaySchema,
  WebPushSubscribeSchema,
} from './schemas.js';

describe('Feature: Shared Validation Schemas (BDD)', () => {
  it('validates registration payload and rejects invalid email or short password', () => {
    expect(
      RegisterSchema.safeParse({
        email: 'traveler@example.com',
        username: 'roadrunner',
        password: 'Password123!',
        name: 'Road Runner',
      }).success,
    ).toBe(true);

    expect(
      RegisterSchema.safeParse({
        email: 'not-an-email',
        username: 'rr',
        password: '123',
      }).success,
    ).toBe(false);
  });

  it('validates login, google auth, and biometric schemas', () => {
    expect(LoginSchema.safeParse({ identifier: 'roadrunner', password: 'Password123!' }).success).toBe(true);
    expect(GoogleAuthSchema.safeParse({ idToken: 'token-123' }).success).toBe(true);
    expect(
      BiometricRegisterSchema.safeParse({ deviceId: 'device-1', publicKey: 'pk-abc' }).success,
    ).toBe(true);
    expect(
      BiometricVerifySchema.safeParse({
        email: 'traveler@example.com',
        deviceId: 'device-1',
        signature: 'sig-xyz',
        challenge: 'chal-1',
      }).success,
    ).toBe(true);
  });

  it('validates route computation with optional custom waypoints', () => {
    const valid = ComputeRoutesSchema.safeParse({
      origin: { lat: 19.076, lng: 72.8777 },
      destination: { lat: 18.5204, lng: 73.8567 },
      waypoints: [{ lat: 18.7557, lng: 73.4091 }],
    });
    expect(valid.success).toBe(true);

    const invalidLat = ComputeRoutesSchema.safeParse({
      origin: { lat: 120, lng: 72.8777 },
      destination: { lat: 18.5204, lng: 73.8567 },
    });
    expect(invalidLat.success).toBe(false);
  });

  it('validates trip creation, multi-day rerouting, and sharing', () => {
    expect(
      CreateTripSchema.safeParse({
        originName: 'Mumbai',
        originLat: 19.076,
        originLng: 72.8777,
        destinationName: 'Goa',
        destinationLat: 15.2993,
        destinationLng: 74.124,
        isMultiDay: true,
        days: [
          {
            dayNumber: 1,
            plannedDate: '2026-11-26T08:00:00.000Z',
            plannedDestinationName: 'Ratnagiri',
            plannedLat: 16.9902,
            plannedLng: 73.312,
          },
        ],
      }).success,
    ).toBe(true);

    expect(
      RerouteDayStopSchema.safeParse({
        actualStopName: 'Chiplun',
        actualStopLat: 17.5323,
        actualStopLng: 73.5177,
        nextDayPlannedDate: '2026-11-27T08:00:00.000Z',
      }).success,
    ).toBe(true);

    expect(
      ShareTripSchema.safeParse({
        collaboratorEmails: ['friend@example.com'],
        role: 'EDITOR',
      }).success,
    ).toBe(true);
  });

  it('enforces journal entry content rules based on note type (TEXT vs AUDIO/VIDEO)', () => {
    expect(
      CreateJournalSchema.safeParse({
        type: 'TEXT',
        textContent: 'Amazing mountain pass!',
        latitude: 18.75,
        longitude: 73.4,
      }).success,
    ).toBe(true);

    expect(
      CreateJournalSchema.safeParse({
        type: 'TEXT',
        latitude: 18.75,
        longitude: 73.4,
      }).success,
    ).toBe(false);

    expect(
      CreateJournalSchema.safeParse({
        type: 'AUDIO',
        mediaUrl: '/uploads/audio-1.m4a',
        latitude: 18.75,
        longitude: 73.4,
      }).success,
    ).toBe(true);

    expect(
      CreateJournalSchema.safeParse({
        type: 'VIDEO',
        latitude: 18.75,
        longitude: 73.4,
      }).success,
    ).toBe(false);
  });

  it('validates AOI and odometer completion payloads', () => {
    expect(
      CreateAoiSchema.safeParse({
        title: 'Tea Stall Viewpoint',
        comment: 'Best masala chai overlooking the valley',
        latitude: 18.75,
        longitude: 73.4,
      }).success,
    ).toBe(true);

    expect(
      EndTripOdometerSchema.safeParse({
        imageUrl: '/uploads/odo-1.jpg',
        distanceKm: 420.5,
        avgFuelConsumption: 18.4,
        verifiedByUser: true,
      }).success,
    ).toBe(true);
  });

  it('validates refresh, password reset, places, CRUD updates, mid-trip odometer, list filters, and push schemas', () => {
    expect(RefreshTokenSchema.safeParse({ refreshToken: 'rt-123' }).success).toBe(true);
    expect(ForgotPasswordSchema.safeParse({ email: 'rider@example.com' }).success).toBe(true);
    expect(
      ResetPasswordSchema.safeParse({ token: 'reset-tok', newPassword: 'NewPassword123!' }).success,
    ).toBe(true);
    expect(
      PlacesAutocompleteQuerySchema.safeParse({ input: 'Mumbai', sessionToken: 'sess-1' }).success,
    ).toBe(true);
    expect(PlaceDetailsQuerySchema.safeParse({ placeId: 'place-123' }).success).toBe(true);
    expect(ReverseGeocodeQuerySchema.safeParse({ lat: '19.076', lng: '72.8777' }).success).toBe(true);
    expect(UpdateTripDaySchema.safeParse({ plannedDestinationName: 'Kolhapur' }).success).toBe(true);
    expect(UpdateAoiSchema.safeParse({ title: 'Updated Spot', comment: 'Even better at dusk' }).success).toBe(true);
    expect(UpdateJournalSchema.safeParse({ textContent: 'Edited entry' }).success).toBe(true);
    expect(
      RecordOdometerSchema.safeParse({
        readingKind: 'SEGMENT',
        label: 'Pune to Satara stretch',
        imageUrl: '/api/uploads/media/odo.jpg',
        distanceKm: 112.4,
        avgFuelConsumption: 19.1,
      }).success,
    ).toBe(true);
    expect(ListTripsQuerySchema.safeParse({ status: 'COMPLETED', year: '2026', q: 'Goa' }).success).toBe(true);
    expect(
      WebPushSubscribeSchema.safeParse({
        endpoint: 'https://push.example.com/sub/123',
        keys: { p256dh: 'key1', auth: 'key2' },
      }).success,
    ).toBe(true);
    expect(
      RerouteDayStopSchema.safeParse({
        actualStopName: 'Chiplun',
        actualStopLat: 17.5323,
        actualStopLng: 73.5177,
        nextDayDestinationName: 'Kankavli',
        nextDayLat: 16.2667,
        nextDayLng: 73.7,
      }).success,
    ).toBe(true);
    expect(
      RerouteDayStopSchema.safeParse({
        actualStopName: 'Chiplun',
        actualStopLat: 17.5323,
        actualStopLng: 73.5177,
        nextDayDestinationName: 'Kankavli',
      }).success,
    ).toBe(false);
  });
});
