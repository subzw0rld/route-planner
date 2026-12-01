'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { apiClient, ApiError } from '@/lib/api';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function AuthView({ mode }: { mode: 'login' | 'register' | 'forgot-password' }) {
  const router = useRouter();
  const { setSession } = useAuth();

  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpStep, setOtpStep] = useState<'identifier' | 'verify'>('identifier');
  const [otpChannel, setOtpChannel] = useState<'EMAIL' | 'SMS' | null>(null);
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [emailStatus, setEmailStatus] = useState<{ checked: boolean; available: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleCheckEmail = async (rawEmail: string) => {
    const trimmed = rawEmail.trim();
    if (!trimmed.includes('@')) {
      setEmailStatus(null);
      return;
    }
    try {
      const res = await apiClient.checkEmail(trimmed);
      setEmailStatus({ checked: true, available: res.available });
    } catch {
      setEmailStatus(null);
    }
  };

  const getNextPath = () => {
    if (typeof window === 'undefined') return '/dashboard';
    const next = new URLSearchParams(window.location.search).get('next');
    if (next && next.startsWith('/') && !next.startsWith('//')) {
      return next;
    }
    return '/dashboard';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      if (mode === 'register') {
        const res = await apiClient.register({
          email,
          username: username || undefined,
          name: name || undefined,
          password,
        });
        setSession(res.user, res.token, res.refreshToken);
        router.push(getNextPath());
      } else if (mode === 'login') {
        if (otpStep === 'identifier') {
          const res = await apiClient.requestOtp(identifier);
          setOtpChannel(res.channel);
          setOtpStep('verify');
          setInfo(
            res.devOtp
              ? `OTP sent to ${res.identifier} (${res.channel}). Dev code: ${res.devOtp}`
              : `We sent a 6-digit OTP to ${res.identifier}.`,
          );
        } else {
          const res = await apiClient.verifyOtp(identifier, otpCode);
          setSession(res.user, res.token, res.refreshToken);
          router.push(getNextPath());
        }
      } else if (!resetToken) {
        const res = await apiClient.forgotPassword(email);
        if (res.resetToken) {
          setResetToken(res.resetToken);
          setInfo('Reset token generated. Enter your new password below.');
        } else {
          setInfo('If an account exists for that email, a reset link has been sent.');
        }
      } else {
        await apiClient.resetPassword({ token: resetToken, newPassword });
        setInfo('Password reset successfully. You can now sign in.');
        router.push('/login');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen soft-coastal-bg flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-5xl grid grid-cols-1 md:grid-cols-2 bg-white rounded-3xl border border-teal-100 shadow-xl overflow-hidden">
        <div className="sea-gradient text-white p-8 flex flex-col justify-between min-h-[380px]">
          <div>
            <span className="text-xs font-semibold uppercase tracking-widest bg-white/20 px-3 py-1 rounded-full">
              Digital Travel Journal
            </span>
            <h1 className="text-2xl font-bold mt-4 leading-snug">
              Plan your own route. Capture every mile.
            </h1>
            <p className="text-xs text-teal-50 mt-2 leading-relaxed">
              Choose the scenic road you want without optimal-route bias, pin Areas of Interest, and preserve audio, video, and odometer stories along the way.
            </p>
          </div>
          <div className="bg-white/15 backdrop-blur rounded-2xl p-4 border border-white/20 text-xs space-y-1">
            <div className="font-semibold">Pending collaborator invites auto-link</div>
            <div className="text-teal-50">
              Trips shared to your email appear on your dashboard the moment you sign up or log in.
            </div>
          </div>
        </div>

        <div className="p-8 space-y-5">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {mode === 'register'
                ? 'Create your account'
                : mode === 'forgot-password'
                  ? 'Reset your password'
                  : 'Welcome back'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {mode === 'register'
                ? 'Live email availability check & instant trip sync'
                : mode === 'forgot-password'
                  ? 'Recover access to your travel history'
                  : 'Sign in with your email or mobile number'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="flex items-center gap-2 rounded-xl bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-800">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{info}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="reg-email" className="text-xs font-semibold text-slate-700 block mb-1">
                    Email Address
                  </label>
                  <Input
                    id="reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onBlur={(e) => void handleCheckEmail(e.target.value)}
                    placeholder="traveler@example.com"
                  />
                  {emailStatus?.checked && (
                    <span
                      className={`text-xs font-medium mt-1 block ${
                        emailStatus.available ? 'text-teal-600' : 'text-rose-600'
                      }`}
                    >
                      {emailStatus.available
                        ? '✓ Email is available'
                        : 'Email address is already registered'}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-username" className="text-xs font-semibold text-slate-700 block mb-1">
                      Username
                    </label>
                    <Input
                      id="reg-username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="coastal_nomad"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-name" className="text-xs font-semibold text-slate-700 block mb-1">
                      Display Name
                    </label>
                    <Input
                      id="reg-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Subroto"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="reg-password" className="text-xs font-semibold text-slate-700 block mb-1">
                    Password
                  </label>
                  <Input
                    id="reg-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                  />
                </div>
              </>
            )}

            {mode === 'login' && (
              <>
                <div>
                  <label htmlFor="login-identifier" className="text-xs font-semibold text-slate-700 block mb-1">
                    Email or Mobile Number
                  </label>
                  <Input
                    id="login-identifier"
                    required
                    disabled={otpStep === 'verify'}
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="traveler@example.com or +15551234567"
                  />
                </div>
                {otpStep === 'verify' && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="login-otp" className="text-xs font-semibold text-slate-700">
                        6-Digit OTP {otpChannel ? `(${otpChannel})` : ''}
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setOtpStep('identifier');
                          setOtpCode('');
                          setInfo(null);
                          setError(null);
                        }}
                        className="text-xs text-teal-700 hover:underline"
                      >
                        Change email/mobile
                      </button>
                    </div>
                    <Input
                      id="login-otp"
                      inputMode="numeric"
                      pattern="\d{6}"
                      maxLength={6}
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Enter 6-digit code"
                    />
                  </div>
                )}
              </>
            )}

            {mode === 'forgot-password' && (
              <>
                <div>
                  <label htmlFor="reset-email" className="text-xs font-semibold text-slate-700 block mb-1">
                    Registered Email
                  </label>
                  <Input
                    id="reset-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="traveler@example.com"
                  />
                </div>
                {resetToken && (
                  <>
                    <div>
                      <label htmlFor="reset-token" className="text-xs font-semibold text-slate-700 block mb-1">
                        Reset Token
                      </label>
                      <Input
                        id="reset-token"
                        required
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                      />
                    </div>
                    <div>
                      <label htmlFor="reset-new-password" className="text-xs font-semibold text-slate-700 block mb-1">
                        New Password
                      </label>
                      <Input
                        id="reset-new-password"
                        type="password"
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                      />
                    </div>
                  </>
                )}
              </>
            )}

            <Button type="submit" className="w-full py-2.5" disabled={submitting}>
              {submitting
                ? 'Please wait...'
                : mode === 'register'
                  ? 'Sign Up'
                  : mode === 'forgot-password'
                    ? resetToken
                      ? 'Update Password'
                      : 'Request Password Reset'
                    : otpStep === 'identifier'
                      ? 'Send OTP'
                      : 'Verify & Sign In'}
            </Button>
          </form>

          <div className="pt-2 text-center text-xs text-slate-500">
            {mode === 'register' ? (
              <span>
                Already have an account?{' '}
                <Link href="/login" className="font-semibold text-teal-700 hover:underline">
                  Sign In
                </Link>
              </span>
            ) : (
              <span>
                New to Route Planner?{' '}
                <Link href="/register" className="font-semibold text-teal-700 hover:underline">
                  Create Account
                </Link>
              </span>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
