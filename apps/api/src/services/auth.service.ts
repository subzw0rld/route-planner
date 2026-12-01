import { createHash, randomBytes, randomInt, verify as verifySignature } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { OAuth2Client } from 'google-auth-library';
import type { PrismaClient } from '@prisma/client';
import type {
  LoginInput,
  RegisterInput,
  WebPushSubscribeInput,
} from '@route-planner/shared';
import type { CacheClient } from '../lib/redis.js';
import { AppError } from '../lib/errors.js';

export interface SafeUser {
  id: string;
  email: string | null;
  phone: string | null;
  username: string | null;
  name: string | null;
  avatarUrl: string | null;
}

export interface AuthSessionResult {
  user: SafeUser;
  token: string;
  refreshToken: string;
}

export interface AuthServiceDeps {
  prisma: PrismaClient;
  cache: CacheClient;
  signToken: (payload: { sub: string; email: string }) => Promise<string>;
  googleClientId?: string;
  googleClient?: Pick<OAuth2Client, 'verifyIdToken'>;
  refreshTokenTtlDays?: number;
}

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

function toSafeUser(user: {
  id: string;
  email: string | null;
  phone?: string | null;
  username: string | null;
  name: string | null;
  avatarUrl: string | null;
}): SafeUser {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone ?? null,
    username: user.username,
    name: user.name,
    avatarUrl: user.avatarUrl,
  };
}

export class AuthService {
  private readonly prisma: PrismaClient;
  private readonly cache: CacheClient;
  private readonly signToken: (payload: { sub: string; email: string }) => Promise<string>;
  private readonly googleClientId?: string;
  private readonly googleClient?: Pick<OAuth2Client, 'verifyIdToken'>;
  private readonly refreshTokenTtlDays: number;

  constructor(deps: AuthServiceDeps) {
    this.prisma = deps.prisma;
    this.cache = deps.cache;
    this.signToken = deps.signToken;
    this.googleClientId = deps.googleClientId;
    this.googleClient =
      deps.googleClient ??
      (deps.googleClientId ? new OAuth2Client(deps.googleClientId) : undefined);
    this.refreshTokenTtlDays = deps.refreshTokenTtlDays ?? 30;
  }

  private async linkPendingCollaboratorInvites(userId: string, email: string): Promise<void> {
    if (!this.prisma.tripCollaborator?.updateMany) return;
    await this.prisma.tripCollaborator.updateMany({
      where: {
        invitedEmail: email.trim().toLowerCase(),
        userId: null,
      },
      data: { userId },
    });
  }

  private async issueSession(user: {
    id: string;
    email: string | null;
    phone?: string | null;
    username: string | null;
    name: string | null;
    avatarUrl: string | null;
  }): Promise<AuthSessionResult> {
    const token = await this.signToken({
      sub: user.id,
      email: user.email ?? user.phone ?? user.id,
    });
    const rawRefresh = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.refreshTokenTtlDays * 24 * 60 * 60 * 1000);

    if (this.prisma.refreshToken?.create) {
      await this.prisma.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(rawRefresh),
          expiresAt,
        },
      });
    }

    return {
      user: toSafeUser(user),
      token,
      refreshToken: rawRefresh,
    };
  }

  async checkEmail(rawEmail: string): Promise<{ email: string; exists: boolean; available: boolean }> {
    const email = rawEmail.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    const exists = Boolean(existing);
    return { email, exists, available: !exists };
  }

  async getProfile(userId: string): Promise<SafeUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }
    return toSafeUser(user);
  }

  async updateProfile(userId: string, input: { name: string }): Promise<SafeUser> {
    const name = input.name.trim();
    if (!name) {
      throw new AppError('Nickname is required', 400, 'INVALID_NAME');
    }
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { name },
    });
    return toSafeUser(updated);
  }

  async register(input: RegisterInput): Promise<AuthSessionResult> {
    const email = input.email.trim().toLowerCase();
    const existingByEmail = await this.prisma.user.findUnique({ where: { email } });
    if (existingByEmail) {
      throw new AppError('Email address is already registered', 409, 'EMAIL_EXISTS');
    }

    const username = input.username?.trim() || null;
    if (username) {
      const existingByUsername = await this.prisma.user.findUnique({ where: { username } });
      if (existingByUsername) {
        throw new AppError('Username is already taken', 409, 'USERNAME_EXISTS');
      }
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const created = await this.prisma.user.create({
      data: {
        email,
        username,
        passwordHash,
        name: input.name?.trim() || username || email.split('@')[0],
      },
    });

    await this.linkPendingCollaboratorInvites(created.id, email);
    return this.issueSession(created);
  }

  async login(input: LoginInput): Promise<AuthSessionResult> {
    const identifier = input.identifier.trim();
    const normalizedEmail = identifier.toLowerCase();

    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ email: normalizedEmail }, { username: identifier }],
      },
    });

    if (!user || !user.passwordHash) {
      throw new AppError('Invalid credentials', 401, 'INVALID_CREDENTIALS');
    }

    const matches = await bcrypt.compare(input.password, user.passwordHash);
    if (!matches) {
      throw new AppError('Invalid credentials', 401, 'INVALID_CREDENTIALS');
    }

    await this.linkPendingCollaboratorInvites(user.id, user.email);
    return this.issueSession(user);
  }

  async googleLogin(idToken: string): Promise<AuthSessionResult> {
    if (!this.googleClient || !this.googleClientId) {
      throw new AppError('Google OAuth is not configured', 503, 'GOOGLE_OAUTH_UNCONFIGURED');
    }

    const ticket = await this.googleClient.verifyIdToken({
      idToken,
      audience: this.googleClientId,
    });
    const payload = ticket.getPayload();
    if (!payload || !payload.email || !payload.sub) {
      throw new AppError('Invalid Google ID token', 401, 'INVALID_GOOGLE_TOKEN');
    }

    const email = payload.email.toLowerCase();
    let user = await this.prisma.user.findFirst({
      where: {
        OR: [{ googleId: payload.sub }, { email }],
      },
    });

    if (!user) {
      user = await this.prisma.user.create({
        data: {
          email,
          googleId: payload.sub,
          name: payload.name ?? email.split('@')[0],
          avatarUrl: payload.picture ?? null,
        },
      });
    } else if (!user.googleId) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          googleId: payload.sub,
          avatarUrl: user.avatarUrl ?? payload.picture ?? null,
        },
      });
    }

    await this.linkPendingCollaboratorInvites(user.id, email);
    return this.issueSession(user);
  }

  async refreshSession(rawRefreshToken: string): Promise<AuthSessionResult> {
    const tokenHash = hashToken(rawRefreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!existing || existing.revokedAt || existing.expiresAt.getTime() <= Date.now()) {
      throw new AppError('Invalid or expired refresh token', 401, 'INVALID_REFRESH_TOKEN');
    }

    await this.prisma.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });

    return this.issueSession(existing.user);
  }

  async logout(rawRefreshToken: string): Promise<{ loggedOut: boolean }> {
    const tokenHash = hashToken(rawRefreshToken);
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { loggedOut: true };
  }

  async requestPasswordReset(
    rawEmail: string,
  ): Promise<{ accepted: boolean; resetToken?: string }> {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      return { accepted: true };
    }

    const rawToken = randomBytes(24).toString('base64url');
    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(rawToken),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    return {
      accepted: true,
      resetToken: process.env.NODE_ENV === 'production' ? undefined : rawToken,
    };
  }

  async resetPassword(rawToken: string, newPassword: string): Promise<{ reset: boolean }> {
    const tokenHash = hashToken(rawToken);
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
    });

    if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
      throw new AppError('Invalid or expired password reset token', 400, 'INVALID_RESET_TOKEN');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      });
      await tx.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      });
      await tx.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    return { reset: true };
  }

  async saveWebPushSubscription(userId: string, input: WebPushSubscribeInput) {
    return this.prisma.webPushSubscription.upsert({
      where: { endpoint: input.endpoint },
      update: {
        userId,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
      },
      create: {
        userId,
        endpoint: input.endpoint,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
      },
    });
  }

  async registerBiometric(
    userId: string,
    input: { deviceId: string; publicKey: string },
  ): Promise<{ registered: boolean; deviceId: string }> {
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        biometricDeviceId: input.deviceId,
        biometricPublicKey: input.publicKey,
      },
    });
    return { registered: true, deviceId: input.deviceId };
  }

  async createBiometricChallenge(
    rawEmail: string,
    deviceId: string,
  ): Promise<{ challenge: string }> {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !user.biometricPublicKey || user.biometricDeviceId !== deviceId) {
      throw new AppError('Biometric device not enrolled for user', 404, 'BIOMETRIC_NOT_ENROLLED');
    }

    const challenge = randomBytes(32).toString('base64');
    await this.cache.set(`biometric:challenge:${email}:${deviceId}`, challenge, 300);
    return { challenge };
  }

  async verifyBiometricLogin(input: {
    email: string;
    deviceId: string;
    challenge: string;
    signature: string;
  }): Promise<AuthSessionResult> {
    const email = input.email.trim().toLowerCase();
    const cacheKey = `biometric:challenge:${email}:${input.deviceId}`;
    const expectedChallenge = await this.cache.get<string>(cacheKey);
    if (!expectedChallenge || expectedChallenge !== input.challenge) {
      throw new AppError('Biometric challenge expired or invalid', 401, 'INVALID_CHALLENGE');
    }

    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !user.biometricPublicKey || user.biometricDeviceId !== input.deviceId) {
      throw new AppError('Biometric device not enrolled', 401, 'BIOMETRIC_NOT_ENROLLED');
    }

    const isValid = verifySignature(
      'sha256',
      Buffer.from(input.challenge),
      user.biometricPublicKey,
      Buffer.from(input.signature, 'base64'),
    );

    if (!isValid) {
      throw new AppError('Biometric signature verification failed', 401, 'INVALID_SIGNATURE');
    }

    await this.cache.del(cacheKey);
    return this.issueSession(user);
  }

  private normalizeOtpIdentifier(raw: string): {
    identifier: string;
    channel: 'EMAIL' | 'SMS';
  } {
    const trimmed = raw.trim();
    if (trimmed.includes('@')) {
      const email = trimmed.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new AppError('Enter a valid email address or mobile number', 400, 'INVALID_IDENTIFIER');
      }
      return { identifier: email, channel: 'EMAIL' };
    }

    const compactPhone = trimmed.replace(/[\s\-().]/g, '');
    if (!/^\+?\d{7,15}$/.test(compactPhone)) {
      throw new AppError('Enter a valid email address or mobile number', 400, 'INVALID_IDENTIFIER');
    }
    return { identifier: compactPhone, channel: 'SMS' };
  }

  async requestOtp(rawIdentifier: string): Promise<{
    sent: boolean;
    channel: 'EMAIL' | 'SMS';
    identifier: string;
    devOtp?: string;
  }> {
    const { identifier, channel } = this.normalizeOtpIdentifier(rawIdentifier);
    const code = randomInt(100000, 1000000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await this.prisma.otpChallenge.create({
      data: {
        identifier,
        channel,
        codeHash: hashToken(code),
        expiresAt,
      },
    });

    if (process.env.NODE_ENV !== 'production') {
      console.info(`[OTP] (${channel}) ${identifier}: ${code}`);
    }

    return {
      sent: true,
      channel,
      identifier,
      ...(process.env.NODE_ENV !== 'production' ? { devOtp: code } : {}),
    };
  }

  async verifyOtp(rawIdentifier: string, code: string): Promise<AuthSessionResult> {
    const { identifier, channel } = this.normalizeOtpIdentifier(rawIdentifier);
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        identifier,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!challenge) {
      throw new AppError('OTP expired or not found', 401, 'INVALID_OTP');
    }

    if (challenge.attempts >= 5) {
      throw new AppError('Too many failed OTP attempts. Please request a new code.', 429, 'OTP_LOCKED');
    }

    if (hashToken(code.trim()) !== challenge.codeHash) {
      await this.prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { attempts: { increment: 1 } },
      });
      throw new AppError('Invalid OTP code', 401, 'INVALID_OTP');
    }

    await this.prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { consumedAt: new Date() },
    });

    let user =
      channel === 'EMAIL'
        ? await this.prisma.user.findUnique({ where: { email: identifier } })
        : await this.prisma.user.findUnique({ where: { phone: identifier } });

    if (!user) {
      user = await this.prisma.user.create({
        data: channel === 'EMAIL' ? { email: identifier } : { phone: identifier },
      });
    }

    if (user.email) {
      await this.linkPendingCollaboratorInvites(user.id, user.email);
    }

    return this.issueSession(user);
  }
}
