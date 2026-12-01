'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiClient, ApiError } from '@/lib/api';
import { useAuth } from '@/components/auth-provider';

function JoinTripContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading } = useAuth();
  const [error, setError] = useState<string | null>(null);

  const token = searchParams.get('token');

  useEffect(() => {
    if (loading) return;

    if (!user) {
      const nextUrl =
        typeof window !== 'undefined'
          ? window.location.pathname + window.location.search
          : '/';
      router.replace(`/login?next=${encodeURIComponent(nextUrl)}`);
      return;
    }

    if (!token) {
      setError('Invalid or missing share token.');
      return;
    }

    let cancelled = false;
    apiClient
      .joinTripByToken(token)
      .then((res) => {
        if (!cancelled) {
          router.replace(`/trips/${res.tripId}`);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Unable to join route');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [loading, user, token, router]);

  return (
    <main className="min-h-[calc(100vh-68px)] soft-coastal-bg flex items-center justify-center p-6">
      <div className="bg-white rounded-2xl border border-teal-100 shadow-lg p-6 max-w-md w-full text-center space-y-2">
        {error ? (
          <>
            <h1 className="text-lg font-bold text-rose-700">Unable to Join Route</h1>
            <p className="text-xs text-slate-600" role="alert">
              {error}
            </p>
          </>
        ) : (
          <>
            <h1 className="text-lg font-bold text-slate-900">Joining Route...</h1>
            <p className="text-xs text-slate-500">
              Connecting you to the shared route and its travel journal.
            </p>
          </>
        )}
      </div>
    </main>
  );
}

export default function JoinTripPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-[calc(100vh-68px)] soft-coastal-bg flex items-center justify-center p-6">
          <div className="bg-white rounded-2xl border border-teal-100 shadow-lg p-6 max-w-md w-full text-center">
            <h1 className="text-lg font-bold text-slate-900">Loading...</h1>
          </div>
        </main>
      }
    >
      <JoinTripContent />
    </Suspense>
  );
}
