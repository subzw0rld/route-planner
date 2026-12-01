import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AuthService } from './auth.service.js';

function createMockPrisma() {
  const tx = {
    user: { update: vi.fn() },
    passwordResetToken: { update: vi.fn() },
    refreshToken: { updateMany: vi.fn() },
  };
  return {
    $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    _tx: tx,
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    tripCollaborator: {
      updateMany: vi.fn(),
    },
    refreshToken: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    passwordResetToken: {
      create: vi.fn(),
      findUnique: vi.fn(),
    },
    webPushSubscription: {
      upsert: vi.fn(),
    },
  };
}

function createMockCache() {
  const store = new Map<string, unknown>();
  return {
    get: vi.fn(async <T>(key: string) => (store.get(key) as T) ?? null),
    set: vi.fn(async (key: string, val: unknown) => {
      store.set(key, val);
    }),
    del: vi.fn(async (key: string) => {
      store.delete(key);
    }),
    delByPattern: vi.fn(async () => {}),
  };
}

describe('Feature: Authentication & Registration (BDD)', () => {
  let prisma: ReturnType<typeof createMockPrisma>;
  let cache: ReturnType<typeof createMockCache>;
  let googleVerifier: { verifyIdToken: ReturnType<typeof vi.fn> };
  let service: AuthService;
  const signToken = vi.fn(async (payload: { sub: string; email: string }) => `jwt-${payload.sub}`);

  beforeEach(() => {
    prisma = createMockPrisma();
    cache = createMockCache();
    googleVerifier = { verifyIdToken: vi.fn() };
    service = new AuthService({
      prisma: prisma as never,
      cache: cache as never,
      signToken,
      googleClientId: 'google-client-id',
      googleClient: googleVerifier as never,
    });
  });

  describe('Scenario: Checking email existence during registration', () => {
    it('returns available=true when email is not in the database', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(null);
      const result = await service.checkEmail('new@example.com');
      expect(result).toEqual({ email: 'new@example.com', exists: false, available: true });
    });

    it('returns available=false when email already exists in the database', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({ id: 'u1', email: 'taken@example.com' });
      const result = await service.checkEmail('TAKEN@example.com');
      expect(result).toEqual({ email: 'taken@example.com', exists: true, available: false });
    });
  });

  describe('Scenario: Registering a new user & auto-linking collaborator invites', () => {
    it('creates a hashed-password user, links pending invites, and issues access + refresh tokens', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
      prisma.user.create.mockResolvedValueOnce({
        id: 'u1',
        email: 'alice@example.com',
        username: 'alice',
        name: 'Alice',
        avatarUrl: null,
        createdAt: new Date(),
      });

      const res = await service.register({
        email: 'Alice@example.com',
        username: 'alice',
        password: 'StrongPassword123!',
        name: 'Alice',
      });

      expect(res.user.email).toBe('alice@example.com');
      expect(res.token).toBe('jwt-u1');
      expect(res.refreshToken).toBeTruthy();
      expect(prisma.tripCollaborator.updateMany).toHaveBeenCalledWith({
        where: { invitedEmail: 'alice@example.com', userId: null },
        data: { userId: 'u1' },
      });
      expect(prisma.refreshToken.create).toHaveBeenCalledTimes(1);

      prisma.user.findUnique.mockResolvedValueOnce(null);
      prisma.user.create.mockResolvedValueOnce({
        id: 'u2',
        email: 'noname@example.com',
        username: null,
        name: 'noname',
        avatarUrl: null,
      });
      const resNoName = await service.register({
        email: 'noname@example.com',
        password: 'StrongPassword123!',
      });
      expect(resNoName.user.name).toBe('noname');

      const serviceWithDefaultGoogle = new AuthService({
        prisma: prisma as never,
        cache: cache as never,
        signToken,
        googleClientId: 'google-client-id',
      });
      expect(serviceWithDefaultGoogle).toBeDefined();
    });

    it('throws 409 CONFLICT if email already exists', async () => {
      prisma.user.findUnique.mockResolvedValueOnce({ id: 'u1', email: 'alice@example.com' });
      await expect(
        service.register({
          email: 'alice@example.com',
          username: 'alice2',
          password: 'StrongPassword123!',
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'EMAIL_EXISTS' });
    });

    it('throws 409 CONFLICT if username already exists', async () => {
      prisma.user.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'u2', username: 'alice' });
      await expect(
        service.register({
          email: 'new@example.com',
          username: 'alice',
          password: 'StrongPassword123!',
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'USERNAME_EXISTS' });
    });
  });

  describe('Scenario: Logging in, refreshing tokens, logging out, and profile lookup', () => {
    it('authenticates valid credentials, rotates refresh tokens, and logs out', async () => {
      const bcrypt = await import('bcryptjs');
      const passwordHash = await bcrypt.hash('MySecret123!', 4);
      prisma.user.findFirst.mockResolvedValueOnce({
        id: 'u1',
        email: 'alice@example.com',
        username: 'alice',
        name: 'Alice',
        avatarUrl: null,
        passwordHash,
      });

      const res = await service.login({ identifier: 'alice', password: 'MySecret123!' });
      expect(res.token).toBe('jwt-u1');
      expect(res.refreshToken).toBeTruthy();

      prisma.refreshToken.findUnique.mockResolvedValueOnce({
        id: 'rt-1',
        userId: 'u1',
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        user: {
          id: 'u1',
          email: 'alice@example.com',
          username: 'alice',
          name: 'Alice',
          avatarUrl: null,
        },
      });
      const refreshed = await service.refreshSession('raw-rt');
      expect(refreshed.token).toBe('jwt-u1');
      expect(prisma.refreshToken.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'rt-1' } }),
      );

      prisma.refreshToken.findUnique.mockResolvedValueOnce(null);
      await expect(service.refreshSession('bad-rt')).rejects.toMatchObject({
        statusCode: 401,
        code: 'INVALID_REFRESH_TOKEN',
      });

      prisma.refreshToken.findUnique.mockResolvedValueOnce({
        id: 'rt-2',
        revokedAt: new Date(),
        expiresAt: new Date(Date.now() + 60_000),
      });
      await expect(service.refreshSession('revoked-rt')).rejects.toMatchObject({ statusCode: 401 });

      const out = await service.logout('raw-rt');
      expect(out).toEqual({ loggedOut: true });
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledTimes(1);

      prisma.user.findUnique.mockResolvedValueOnce({
        id: 'u1',
        email: 'alice@example.com',
        username: 'alice',
        name: 'Alice',
        avatarUrl: null,
      });
      const profile = await service.getProfile('u1');
      expect(profile.email).toBe('alice@example.com');

      prisma.user.findUnique.mockResolvedValueOnce(null);
      await expect(service.getProfile('missing')).rejects.toMatchObject({ statusCode: 404 });
    });

    it('updates user nickname via updateProfile and rejects blank names', async () => {
      prisma.user.update.mockResolvedValueOnce({
        id: 'u1',
        email: 'alice@example.com',
        phone: null,
        username: 'alice',
        name: 'Explorer Alice',
        avatarUrl: null,
      });

      const updated = await service.updateProfile('u1', { name: '  Explorer Alice  ' });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u1' },
        data: { name: 'Explorer Alice' },
      });
      expect(updated).toEqual({
        id: 'u1',
        email: 'alice@example.com',
        phone: null,
        username: 'alice',
        name: 'Explorer Alice',
        avatarUrl: null,
      });

      await expect(service.updateProfile('u1', { name: '   ' })).rejects.toMatchObject({
        statusCode: 400,
        code: 'INVALID_NAME',
      });
    });

    it('rejects invalid password, wrong password, or social-only account with 401', async () => {
      prisma.user.findFirst.mockResolvedValueOnce(null);
      await expect(
        service.login({ identifier: 'unknown', password: 'pw' }),
      ).rejects.toMatchObject({ statusCode: 401 });

      const bcrypt = await import('bcryptjs');
      const passwordHash = await bcrypt.hash('CorrectPass123!', 4);
      prisma.user.findFirst.mockResolvedValueOnce({
        id: 'u1',
        email: 'alice@example.com',
        passwordHash,
      });
      await expect(
        service.login({ identifier: 'alice@example.com', password: 'WrongPassword!' }),
      ).rejects.toMatchObject({ statusCode: 401 });

      prisma.user.findFirst.mockResolvedValueOnce({
        id: 'u2',
        email: 'oauth@example.com',
        passwordHash: null,
      });
      await expect(
        service.login({ identifier: 'oauth@example.com', password: 'pw' }),
      ).rejects.toMatchObject({ statusCode: 401 });
    });
  });

  describe('Scenario: Password reset and web push subscription', () => {
    it('creates reset token and resets password while revoking active refresh tokens', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(null);
      const unknownRes = await service.requestPasswordReset('nobody@example.com');
      expect(unknownRes).toEqual({ accepted: true });

      prisma.user.findUnique.mockResolvedValueOnce({ id: 'u1', email: 'alice@example.com' });
      const prevEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'test';
      const knownRes = await service.requestPasswordReset('Alice@example.com');
      expect(knownRes.accepted).toBe(true);
      expect(knownRes.resetToken).toBeTruthy();

      process.env.NODE_ENV = 'production';
      prisma.user.findUnique.mockResolvedValueOnce({ id: 'u1', email: 'alice@example.com' });
      const prodRes = await service.requestPasswordReset('Alice@example.com');
      expect(prodRes.resetToken).toBeUndefined();
      process.env.NODE_ENV = prevEnv;

      prisma.passwordResetToken.findUnique.mockResolvedValueOnce({
        id: 'prt-1',
        userId: 'u1',
        usedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
      });
      const resetRes = await service.resetPassword('tok-1', 'BrandNewPass123!');
      expect(resetRes).toEqual({ reset: true });
      expect(prisma._tx.user.update).toHaveBeenCalledTimes(1);
      expect(prisma._tx.refreshToken.updateMany).toHaveBeenCalledTimes(1);

      prisma.passwordResetToken.findUnique.mockResolvedValueOnce(null);
      await expect(service.resetPassword('bad-tok', 'BrandNewPass123!')).rejects.toMatchObject({
        statusCode: 400,
      });

      prisma.webPushSubscription.upsert.mockResolvedValueOnce({ id: 'sub-1' });
      const sub = await service.saveWebPushSubscription('u1', {
        endpoint: 'https://push.example.com/1',
        keys: { p256dh: 'p', auth: 'a' },
      });
      expect(sub.id).toBe('sub-1');
    });
  });

  describe('Scenario: Google social login', () => {
    it('verifies Google token, creates/updates user, and links pending invites', async () => {
      googleVerifier.verifyIdToken.mockResolvedValueOnce({
        getPayload: () => ({
          sub: 'g-123',
          email: 'guser@example.com',
          name: 'Google User',
          picture: 'https://example.com/pic.png',
        }),
      });
      prisma.user.findFirst.mockResolvedValueOnce(null);
      prisma.user.create.mockResolvedValueOnce({
        id: 'u3',
        email: 'guser@example.com',
        username: null,
        name: 'Google User',
        avatarUrl: 'https://example.com/pic.png',
      });

      const res = await service.googleLogin('valid-id-token');
      expect(res.user.email).toBe('guser@example.com');
      expect(res.token).toBe('jwt-u3');
      expect(prisma.tripCollaborator.updateMany).toHaveBeenCalledWith({
        where: { invitedEmail: 'guser@example.com', userId: null },
        data: { userId: 'u3' },
      });
    });

    it('links existing user on Google login', async () => {
      googleVerifier.verifyIdToken.mockResolvedValueOnce({
        getPayload: () => ({
          sub: 'g-123',
          email: 'existing@example.com',
          name: 'Existing',
        }),
      });
      prisma.user.findFirst.mockResolvedValueOnce({
        id: 'u1',
        email: 'existing@example.com',
        googleId: null,
      });
      prisma.user.update.mockResolvedValueOnce({
        id: 'u1',
        email: 'existing@example.com',
        username: 'existing',
        name: 'Existing',
        avatarUrl: null,
      });

      const res = await service.googleLogin('valid-id-token');
      expect(res.user.id).toBe('u1');
    });

    it('rejects missing google config or invalid payload', async () => {
      const noGoogle = new AuthService({
        prisma: prisma as never,
        cache: cache as never,
        signToken,
      });
      await expect(noGoogle.googleLogin('tok')).rejects.toMatchObject({ statusCode: 503 });

      googleVerifier.verifyIdToken.mockResolvedValueOnce({ getPayload: () => null });
      await expect(service.googleLogin('bad')).rejects.toMatchObject({ statusCode: 401 });
    });
  });

  describe('Scenario: Mobile biometric enrollment and login', () => {
    it('enrolls public key, issues challenge, and verifies cryptographic signature', async () => {
      const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
      const pemPublic = publicKey.export({ type: 'spki', format: 'pem' }).toString();

      prisma.user.update.mockResolvedValueOnce({ id: 'u1', biometricDeviceId: 'dev-1' });
      await service.registerBiometric('u1', { deviceId: 'dev-1', publicKey: pemPublic });

      prisma.user.findUnique.mockResolvedValueOnce({
        id: 'u1',
        email: 'mobile@example.com',
        biometricDeviceId: 'dev-1',
        biometricPublicKey: pemPublic,
      });
      const { challenge } = await service.createBiometricChallenge('mobile@example.com', 'dev-1');
      expect(challenge).toBeTruthy();

      const sig = sign('sha256', Buffer.from(challenge), privateKey).toString('base64');
      prisma.user.findUnique.mockResolvedValueOnce({
        id: 'u1',
        email: 'mobile@example.com',
        username: 'mob',
        name: 'Mob',
        avatarUrl: null,
        biometricDeviceId: 'dev-1',
        biometricPublicKey: pemPublic,
      });

      const verified = await service.verifyBiometricLogin({
        email: 'mobile@example.com',
        deviceId: 'dev-1',
        challenge,
        signature: sig,
      });
      expect(verified.token).toBe('jwt-u1');
    });

    it('rejects expired/missing challenge, unenrolled device, or invalid signature', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.createBiometricChallenge('none@example.com', 'dev-1'),
      ).rejects.toMatchObject({ statusCode: 404 });

      await expect(
        service.verifyBiometricLogin({
          email: 'mobile@example.com',
          deviceId: 'dev-1',
          challenge: 'missing-challenge',
          signature: 'bad',
        }),
      ).rejects.toMatchObject({ statusCode: 401 });

      const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
      const pemPublic = publicKey.export({ type: 'spki', format: 'pem' }).toString();
      await cache.set('biometric:challenge:mobile@example.com:dev-1', 'valid-chal');

      prisma.user.findUnique.mockResolvedValueOnce(null);
      await expect(
        service.verifyBiometricLogin({
          email: 'mobile@example.com',
          deviceId: 'dev-1',
          challenge: 'valid-chal',
          signature: Buffer.from('bad').toString('base64'),
        }),
      ).rejects.toMatchObject({ statusCode: 401, code: 'BIOMETRIC_NOT_ENROLLED' });

      prisma.user.findUnique.mockResolvedValueOnce({
        id: 'u1',
        email: 'mobile@example.com',
        biometricDeviceId: 'dev-1',
        biometricPublicKey: pemPublic,
      });
      await expect(
        service.verifyBiometricLogin({
          email: 'mobile@example.com',
          deviceId: 'dev-1',
          challenge: 'valid-chal',
          signature: Buffer.from('invalid-sig').toString('base64'),
        }),
      ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_SIGNATURE' });
    });
  });

  describe('Scenario: Simplified OTP login via email or mobile number', () => {
    it('requests an OTP for email or mobile and verifies it to create/sign in user', async () => {
      (prisma as unknown as Record<string, unknown>).otpChallenge = {
        create: vi.fn().mockResolvedValue({ id: 'otp-1' }),
        findFirst: vi.fn(),
        update: vi.fn().mockResolvedValue({ id: 'otp-1' }),
      };

      const otpMock = (prisma as unknown as { otpChallenge: { create: ReturnType<typeof vi.fn>; findFirst: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> } }).otpChallenge;

      const emailRes = await service.requestOtp('User@Example.com');
      expect(emailRes.sent).toBe(true);
      expect(emailRes.channel).toBe('EMAIL');
      expect(emailRes.identifier).toBe('user@example.com');
      expect(emailRes.devOtp).toMatch(/^\d{6}$/);

      const createdData = otpMock.create.mock.calls[0][0].data;
      otpMock.findFirst.mockResolvedValueOnce({
        id: 'otp-1',
        identifier: 'user@example.com',
        channel: 'EMAIL',
        codeHash: createdData.codeHash,
        attempts: 0,
        expiresAt: new Date(Date.now() + 60_000),
        consumedAt: null,
      });

      prisma.user.findUnique.mockResolvedValueOnce(null);
      prisma.user.create.mockResolvedValueOnce({
        id: 'u-otp-1',
        email: 'user@example.com',
        phone: null,
        username: null,
        name: null,
        avatarUrl: null,
      });

      const session = await service.verifyOtp('user@example.com', emailRes.devOtp!);
      expect(session.token).toBe('jwt-u-otp-1');
      expect(session.user.email).toBe('user@example.com');

      const smsRes = await service.requestOtp('+1 (555) 123-4567');
      expect(smsRes.channel).toBe('SMS');
      expect(smsRes.identifier).toBe('+15551234567');
    });

    it('rejects invalid identifiers, wrong OTP codes, and locked challenges', async () => {
      await expect(service.requestOtp('not-valid')).rejects.toMatchObject({
        statusCode: 400,
        code: 'INVALID_IDENTIFIER',
      });

      (prisma as unknown as Record<string, unknown>).otpChallenge = {
        create: vi.fn(),
        findFirst: vi.fn().mockResolvedValueOnce(null),
        update: vi.fn(),
      };
      await expect(service.verifyOtp('user@example.com', '123456')).rejects.toMatchObject({
        statusCode: 401,
        code: 'INVALID_OTP',
      });

      const otpMock = (prisma as unknown as { otpChallenge: { findFirst: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> } }).otpChallenge;
      otpMock.findFirst.mockResolvedValueOnce({
        id: 'otp-2',
        codeHash: 'different-hash',
        attempts: 0,
      });
      await expect(service.verifyOtp('user@example.com', '000000')).rejects.toMatchObject({
        statusCode: 401,
        code: 'INVALID_OTP',
      });
      expect(otpMock.update).toHaveBeenCalledWith({
        where: { id: 'otp-2' },
        data: { attempts: { increment: 1 } },
      });

      otpMock.findFirst.mockResolvedValueOnce({
        id: 'otp-3',
        codeHash: 'any',
        attempts: 5,
      });
      await expect(service.verifyOtp('user@example.com', '000000')).rejects.toMatchObject({
        statusCode: 429,
        code: 'OTP_LOCKED',
      });
    });
  });
});
