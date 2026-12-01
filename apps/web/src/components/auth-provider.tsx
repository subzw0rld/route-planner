'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiClient,
  clearStoredTokens,
  getStoredTokens,
  setStoredTokens,
  type SafeUser,
} from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface AuthContextValue {
  user: SafeUser | null;
  loading: boolean;
  setSession: (user: SafeUser, token: string, refreshToken: string) => void;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [nickname, setNickname] = useState('');
  const [nicknameError, setNicknameError] = useState<string | null>(null);
  const [savingNickname, setSavingNickname] = useState(false);

  const refreshProfile = useCallback(async () => {
    const { token } = getStoredTokens();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await apiClient.getProfile();
      setUser(res.user);
    } catch {
      clearStoredTokens();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const setSession = useCallback((nextUser: SafeUser, token: string, refreshToken: string) => {
    setStoredTokens(token, refreshToken);
    setUser(nextUser);
    setLoading(false);
  }, []);

  const logout = useCallback(async () => {
    const { refreshToken } = getStoredTokens();
    if (refreshToken) {
      try {
        await apiClient.logout(refreshToken);
      } catch {
        // clear locally regardless
      }
    }
    clearStoredTokens();
    setUser(null);
  }, []);

  const needsNickname = !loading && Boolean(user) && !user?.name;

  const handleSaveNickname = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nickname.trim();
    if (!trimmed) {
      setNicknameError('Please enter a nickname');
      return;
    }
    setNicknameError(null);
    setSavingNickname(true);
    try {
      const res = await apiClient.updateProfile({ name: trimmed });
      setUser(res.user);
      setNickname('');
    } catch (err) {
      setNicknameError(
        err instanceof Error ? err.message : 'Unable to save nickname. Please try again.',
      );
    } finally {
      setSavingNickname(false);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, setSession, logout, refreshProfile }}>
      {children}
      {needsNickname && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="nickname-onboarding-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2
              id="nickname-onboarding-title"
              className="text-xl font-semibold text-slate-900"
            >
              What should we call you?
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Choose a nickname so friends and collaborators can identify you on trips.
            </p>
            <form onSubmit={handleSaveNickname} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="nickname-input"
                  className="block text-sm font-medium text-slate-700"
                >
                  Nickname
                </label>
                <Input
                  id="nickname-input"
                  type="text"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="e.g. Alex"
                  maxLength={60}
                  autoFocus
                  className="mt-1"
                />
              </div>
              {nicknameError && (
                <p role="alert" className="text-sm text-red-600">
                  {nicknameError}
                </p>
              )}
              <Button type="submit" disabled={savingNickname} className="w-full">
                {savingNickname ? 'Saving...' : 'Save Nickname'}
              </Button>
            </form>
          </div>
        </div>
      )}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
