import { z } from 'zod';

export const LatitudeSchema = z.number().min(-90).max(90);
export const LongitudeSchema = z.number().min(-180).max(180);

export const LatLngSchema = z.object({
  lat: LatitudeSchema,
  lng: LongitudeSchema,
});

export const RegisterSchema = z.object({
  email: z.string().trim().email(),
  username: z.string().trim().min(3).max(40).optional(),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(100).optional(),
});

export const CheckEmailQuerySchema = z.object({
  email: z.string().trim().email(),
});

export const LoginSchema = z.object({
  identifier: z.string().trim().min(1),
  password: z.string().min(1),
});

export const OtpRequestSchema = z.object({
  identifier: z.string().trim().min(3).max(160),
});

export const OtpVerifySchema = z.object({
  identifier: z.string().trim().min(3).max(160),
  code: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

export const UpdateProfileSchema = z.object({
  name: z.string().trim().min(1, 'Nickname is required').max(60),
});

export const GoogleAuthSchema = z.object({
  idToken: z.string().min(1),
});

export const BiometricRegisterSchema = z.object({
  deviceId: z.string().trim().min(1),
  publicKey: z.string().trim().min(1),
});

export const BiometricVerifySchema = z.object({
  email: z.string().trim().email(),
  deviceId: z.string().trim().min(1),
  signature: z.string().trim().min(1),
  challenge: z.string().trim().min(1),
});

export const ComputeRoutesSchema = z.object({
  origin: LatLngSchema,
  destination: LatLngSchema,
  waypoints: z.array(LatLngSchema).max(20).optional().default([]),
});

export const CreateTripDaySchema = z.object({
  dayNumber: z.number().int().min(1),
  plannedDate: z.string().datetime(),
  plannedDestinationName: z.string().trim().min(1).max(200),
  plannedLat: LatitudeSchema,
  plannedLng: LongitudeSchema,
  notes: z.string().max(2000).optional(),
});

export const SelectedRouteMetadataSchema = z.object({
  routeId: z.string().min(1),
  distanceMeters: z.number().nonnegative(),
  durationSeconds: z.number().nonnegative(),
  summary: z.string().optional(),
  waypoints: z.array(LatLngSchema).optional().default([]),
});

export const CreateTripSchema = z.object({
  customName: z.string().trim().max(150).optional().nullable(),
  originName: z.string().trim().min(1).max(200),
  originLat: LatitudeSchema,
  originLng: LongitudeSchema,
  destinationName: z.string().trim().min(1).max(200),
  destinationLat: LatitudeSchema,
  destinationLng: LongitudeSchema,
  isMultiDay: z.boolean().optional().default(false),
  startedAt: z.string().datetime().optional(),
  selectedRoutePolyline: z.string().optional().nullable(),
  selectedRouteMetadata: SelectedRouteMetadataSchema.optional().nullable(),
  totalDistanceKm: z.number().nonnegative().optional().default(0),
  days: z.array(CreateTripDaySchema).optional().default([]),
});

export const UpdateTripSchema = z.object({
  customName: z.string().trim().max(150).optional().nullable(),
  originName: z.string().trim().min(1).max(200).optional(),
  originLat: LatitudeSchema.optional(),
  originLng: LongitudeSchema.optional(),
  destinationName: z.string().trim().min(1).max(200).optional(),
  destinationLat: LatitudeSchema.optional(),
  destinationLng: LongitudeSchema.optional(),
  isMultiDay: z.boolean().optional(),
  days: z.array(CreateTripDaySchema).optional(),
  status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED']).optional(),
  selectedRoutePolyline: z.string().optional().nullable(),
  selectedRouteMetadata: SelectedRouteMetadataSchema.optional().nullable(),
  totalDistanceKm: z.number().nonnegative().optional(),
});

export const RerouteDayStopSchema = z
  .object({
    actualStopName: z.string().trim().min(1).max(200),
    actualStopLat: LatitudeSchema,
    actualStopLng: LongitudeSchema,
    nextDayPlannedDate: z.string().datetime().optional(),
    nextDayDestinationName: z.string().trim().min(1).max(200).optional(),
    nextDayLat: LatitudeSchema.optional(),
    nextDayLng: LongitudeSchema.optional(),
    notes: z.string().max(2000).optional(),
  })
  .superRefine((data, ctx) => {
    const hasCustomNext =
      data.nextDayDestinationName !== undefined ||
      data.nextDayLat !== undefined ||
      data.nextDayLng !== undefined;
    if (
      hasCustomNext &&
      (!data.nextDayDestinationName ||
        data.nextDayLat === undefined ||
        data.nextDayLng === undefined)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'nextDayDestinationName, nextDayLat, and nextDayLng must all be provided together',
        path: ['nextDayDestinationName'],
      });
    }
  });

export const UpdateTripDaySchema = z.object({
  plannedDate: z.string().datetime().optional(),
  plannedDestinationName: z.string().trim().min(1).max(200).optional(),
  plannedLat: LatitudeSchema.optional(),
  plannedLng: LongitudeSchema.optional(),
  notes: z.string().max(2000).optional().nullable(),
});

export const RefreshTokenSchema = z.object({
  refreshToken: z.string().min(1),
});

export const ForgotPasswordSchema = z.object({
  email: z.string().trim().email(),
});

export const ResetPasswordSchema = z.object({
  token: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

export const PlacesAutocompleteQuerySchema = z.object({
  input: z.string().trim().min(1).max(200),
  sessionToken: z.string().trim().max(128).optional(),
});

export const PlaceDetailsQuerySchema = z.object({
  placeId: z.string().trim().min(1).max(256),
  sessionToken: z.string().trim().max(128).optional(),
});

export const ReverseGeocodeQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

export const ListTripsQuerySchema = z.object({
  status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED']).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  q: z.string().trim().max(120).optional(),
});

export const WebPushSubscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

export const ShareTripSchema = z.object({
  collaboratorEmails: z.array(z.string().trim().email()).optional().default([]),
  role: z.enum(['VIEWER', 'EDITOR']).optional().default('EDITOR'),
});

export const CreateAoiSchema = z.object({
  title: z.string().trim().min(1).max(150),
  comment: z.string().trim().min(1).max(2000),
  latitude: LatitudeSchema,
  longitude: LongitudeSchema,
});

export const UpdateAoiSchema = z.object({
  title: z.string().trim().min(1).max(150).optional(),
  comment: z.string().trim().min(1).max(2000).optional(),
  latitude: LatitudeSchema.optional(),
  longitude: LongitudeSchema.optional(),
});

export const JournalTypeSchema = z.enum(['TEXT', 'AUDIO', 'VIDEO']);

export const CreateJournalSchema = z
  .object({
    tripDayId: z.string().optional().nullable(),
    type: JournalTypeSchema,
    textContent: z.string().trim().max(5000).optional().nullable(),
    mediaUrl: z.string().trim().min(1).optional().nullable(),
    latitude: LatitudeSchema,
    longitude: LongitudeSchema,
    recordedAt: z.string().datetime().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === 'TEXT' && (!data.textContent || data.textContent.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'textContent is required when journal type is TEXT',
        path: ['textContent'],
      });
    }
    if ((data.type === 'AUDIO' || data.type === 'VIDEO') && (!data.mediaUrl || data.mediaUrl.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'mediaUrl is required when journal type is AUDIO or VIDEO',
        path: ['mediaUrl'],
      });
    }
  });

export const UpdateJournalSchema = z.object({
  tripDayId: z.string().optional().nullable(),
  textContent: z.string().trim().max(5000).optional().nullable(),
  latitude: LatitudeSchema.optional(),
  longitude: LongitudeSchema.optional(),
});

export const OdometerReadingKindSchema = z.enum(['START', 'SEGMENT', 'END']);

export const RecordOdometerSchema = z.object({
  tripDayId: z.string().optional().nullable(),
  readingKind: OdometerReadingKindSchema.optional().default('SEGMENT'),
  label: z.string().trim().max(150).optional().nullable(),
  imageUrl: z.string().trim().min(1),
  distanceKm: z.number().nonnegative(),
  avgFuelConsumption: z.number().positive().optional().nullable(),
  latitude: LatitudeSchema.optional().nullable(),
  longitude: LongitudeSchema.optional().nullable(),
  verifiedByUser: z.boolean().optional().default(true),
  rawExtraction: z.record(z.unknown()).optional(),
});

export const EndTripOdometerSchema = z.object({
  tripDayId: z.string().optional().nullable(),
  imageUrl: z.string().trim().min(1),
  distanceKm: z.number().positive(),
  avgFuelConsumption: z.number().positive(),
  isTotalOdometer: z.boolean().optional().default(false),
  verifiedByUser: z.boolean().optional().default(true),
  rawExtraction: z.record(z.unknown()).optional(),
});

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type RefreshTokenInput = z.infer<typeof RefreshTokenSchema>;
export type ForgotPasswordInput = z.infer<typeof ForgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof ResetPasswordSchema>;
export type CreateTripInput = z.infer<typeof CreateTripSchema>;
export type UpdateTripInput = z.infer<typeof UpdateTripSchema>;
export type UpdateTripDayInput = z.infer<typeof UpdateTripDaySchema>;
export type ComputeRoutesInput = z.infer<typeof ComputeRoutesSchema>;
export type RerouteDayStopInput = z.infer<typeof RerouteDayStopSchema>;
export type ShareTripInput = z.infer<typeof ShareTripSchema>;
export type CreateAoiInput = z.infer<typeof CreateAoiSchema>;
export type UpdateAoiInput = z.infer<typeof UpdateAoiSchema>;
export type CreateJournalInput = z.infer<typeof CreateJournalSchema>;
export type UpdateJournalInput = z.infer<typeof UpdateJournalSchema>;
export type RecordOdometerInput = z.infer<typeof RecordOdometerSchema>;
export type EndTripOdometerInput = z.infer<typeof EndTripOdometerSchema>;
export type ListTripsQuery = z.infer<typeof ListTripsQuerySchema>;
export type WebPushSubscribeInput = z.infer<typeof WebPushSubscribeSchema>;
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;
