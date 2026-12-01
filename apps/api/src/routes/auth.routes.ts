import type { FastifyInstance } from 'fastify';
import {
  BiometricRegisterSchema,
  BiometricVerifySchema,
  CheckEmailQuerySchema,
  ForgotPasswordSchema,
  GoogleAuthSchema,
  LoginSchema,
  OtpRequestSchema,
  OtpVerifySchema,
  RefreshTokenSchema,
  RegisterSchema,
  ResetPasswordSchema,
  UpdateProfileSchema,
  WebPushSubscribeSchema,
} from '@route-planner/shared';
import { z } from 'zod';
import type { AuthService } from '../services/auth.service.js';

const BiometricChallengeSchema = z.object({
  email: z.string().trim().email(),
  deviceId: z.string().trim().min(1),
});

export function registerAuthRoutes(app: FastifyInstance, authService: AuthService) {
  app.get('/api/auth/check-email', async (request, reply) => {
    const query = CheckEmailQuerySchema.parse(request.query);
    const result = await authService.checkEmail(query.email);
    return reply.send(result);
  });

  app.post('/api/auth/register', async (request, reply) => {
    const body = RegisterSchema.parse(request.body);
    const result = await authService.register(body);
    return reply.code(201).send(result);
  });

  app.post('/api/auth/login', async (request, reply) => {
    const body = LoginSchema.parse(request.body);
    const result = await authService.login(body);
    return reply.send(result);
  });

  app.post('/api/auth/otp/request', async (request, reply) => {
    const body = OtpRequestSchema.parse(request.body);
    const result = await authService.requestOtp(body.identifier);
    return reply.send(result);
  });

  app.post('/api/auth/otp/verify', async (request, reply) => {
    const body = OtpVerifySchema.parse(request.body);
    const result = await authService.verifyOtp(body.identifier, body.code);
    return reply.send(result);
  });

  app.post('/api/auth/google', async (request, reply) => {
    const body = GoogleAuthSchema.parse(request.body);
    const result = await authService.googleLogin(body.idToken);
    return reply.send(result);
  });

  app.post('/api/auth/refresh', async (request, reply) => {
    const body = RefreshTokenSchema.parse(request.body);
    const result = await authService.refreshSession(body.refreshToken);
    return reply.send(result);
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const body = RefreshTokenSchema.parse(request.body);
    const result = await authService.logout(body.refreshToken);
    return reply.send(result);
  });

  app.post('/api/auth/forgot-password', async (request, reply) => {
    const body = ForgotPasswordSchema.parse(request.body);
    const result = await authService.requestPasswordReset(body.email);
    return reply.send(result);
  });

  app.post('/api/auth/reset-password', async (request, reply) => {
    const body = ResetPasswordSchema.parse(request.body);
    const result = await authService.resetPassword(body.token, body.newPassword);
    return reply.send(result);
  });

  app.get('/api/auth/me', { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = await authService.getProfile(request.user.sub);
    return reply.send({ user });
  });

  app.patch('/api/auth/me', { preHandler: [app.authenticate] }, async (request, reply) => {
    const body = UpdateProfileSchema.parse(request.body);
    const user = await authService.updateProfile(request.user.sub, body);
    return reply.send({ user });
  });

  app.post(
    '/api/auth/push/subscribe',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const body = WebPushSubscribeSchema.parse(request.body);
      const subscription = await authService.saveWebPushSubscription(request.user.sub, body);
      return reply.code(201).send({ subscription });
    },
  );

  app.post(
    '/api/auth/biometric/register',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const body = BiometricRegisterSchema.parse(request.body);
      const result = await authService.registerBiometric(request.user.sub, body);
      return reply.send(result);
    },
  );

  app.post('/api/auth/biometric/challenge', async (request, reply) => {
    const body = BiometricChallengeSchema.parse(request.body);
    const result = await authService.createBiometricChallenge(body.email, body.deviceId);
    return reply.send(result);
  });

  app.post('/api/auth/biometric/verify', async (request, reply) => {
    const body = BiometricVerifySchema.parse(request.body);
    const result = await authService.verifyBiometricLogin(body);
    return reply.send(result);
  });
}
