'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Edit2, Fuel, MapPin, Navigation, Route, Trash2 } from 'lucide-react';
import { apiClient, type DashboardSummary, type Trip } from '@/lib/api';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { OdometerModal } from '@/components/odometer-modal';

export function DashboardView() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const currentYear = new Date().getFullYear();

  const [year, setYear] = useState(currentYear);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'COMPLETED' | 'IN_PROGRESS' | 'PLANNED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingTripId, setEditingTripId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [odometerTarget, setOdometerTarget] = useState<Trip | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, listRes] = await Promise.all([
        apiClient.getDashboardSummary(year),
        apiClient.listTrips({
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          q: searchQuery.trim() || undefined,
        }),
      ]);
      setSummary(sumRes);
      setTrips(listRes.trips);
    } finally {
      setLoading(false);
    }
  }, [year, statusFilter, searchQuery]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login');
      return;
    }
    if (user) {
      void loadData();
    }
  }, [authLoading, user, router, loadData]);

  const activeTrip = trips.find((t) => t.status === 'IN_PROGRESS');

  const handleRenameTrip = async (tripId: string) => {
    await apiClient.updateTrip(tripId, { customName: editName.trim() || null });
    setEditingTripId(null);
    await loadData();
  };

  const handleDeleteTrip = async (tripId: string) => {
    await apiClient.deleteTrip(tripId);
    await loadData();
  };

  return (
    <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
      {activeTrip && (
        <section className="soft-coastal-bg rounded-2xl border border-teal-100 p-5 sm:p-6 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <Badge variant="teal">
              <span className="w-2 h-2 rounded-full bg-teal-500 animate-pulse" />
              Live Trip In Progress
            </Badge>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
              {activeTrip.formattedName}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              {activeTrip.originName} &rarr; {activeTrip.destinationName} &bull;{' '}
              {activeTrip._count?.journalEntries ?? 0} Journals &bull;{' '}
              {activeTrip._count?.areasOfInterest ?? 0} AOIs
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="outline" onClick={() => router.push(`/trips/${activeTrip.id}`)}>
              Open Live Map
            </Button>
            <Button variant="sky" onClick={() => setOdometerTarget(activeTrip)}>
              2-Point Odometer Check
            </Button>
            <Button onClick={() => setOdometerTarget(activeTrip)}>
              End Trip &amp; Snap Odometer
            </Button>
          </div>
        </section>
      )}

      {/* KPI Strip */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">{year} Travel Overview</h2>
            <p className="text-xs text-slate-500">Aggregated from completed trips only</p>
          </div>
          <select
            aria-label="Filter dashboard year"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="text-xs font-semibold bg-white border border-teal-200 rounded-xl px-3 py-1.5 text-slate-700"
          >
            {[currentYear, currentYear - 1, currentYear - 2].map((y) => (
              <option key={y} value={y}>
                Year: {y}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="p-5 relative overflow-hidden">
            <div className="absolute right-0 top-0 w-24 h-24 bg-teal-50 rounded-bl-full -mr-4 -mt-4" />
            <div className="relative">
              <span className="text-xs font-semibold uppercase tracking-wider text-teal-700 flex items-center gap-1.5">
                <Route className="w-3.5 h-3.5" />
                Total Trips ({year})
              </span>
              <div className="mt-2 flex items-baseline gap-2">
                <span data-testid="kpi-total-trips" className="text-3xl font-extrabold text-slate-900">
                  {summary?.totalTrips ?? 0}
                </span>
                <Badge variant="teal">Completed</Badge>
              </div>
              <p className="mt-3 text-xs text-slate-500">Saved routes finished in {year}</p>
            </div>
          </Card>

          <Card className="p-5 border-sky-100 relative overflow-hidden">
            <div className="absolute right-0 top-0 w-24 h-24 bg-sky-50 rounded-bl-full -mr-4 -mt-4" />
            <div className="relative">
              <span className="text-xs font-semibold uppercase tracking-wider text-sky-700 flex items-center gap-1.5">
                <Navigation className="w-3.5 h-3.5" />
                Total Distance Covered
              </span>
              <div className="mt-2 flex items-baseline gap-2">
                <span data-testid="kpi-total-distance" className="text-3xl font-extrabold text-slate-900">
                  {summary?.totalDistanceKm ?? 0}
                </span>
                <span className="text-sm font-bold text-sky-600">km</span>
              </div>
              <p className="mt-3 text-xs text-slate-500">Across completed routes &amp; odometer scans</p>
            </div>
          </Card>

          <Card className="p-5 relative overflow-hidden">
            <div className="absolute right-0 top-0 w-24 h-24 bg-emerald-50 rounded-bl-full -mr-4 -mt-4" />
            <div className="relative">
              <span className="text-xs font-semibold uppercase tracking-wider text-teal-700 flex items-center gap-1.5">
                <Fuel className="w-3.5 h-3.5" />
                Average Fuel Consumption
              </span>
              <div className="mt-2 flex items-baseline gap-2">
                <span data-testid="kpi-avg-fuel" className="text-3xl font-extrabold text-slate-900">
                  {summary?.averageFuelConsumption ?? '—'}
                </span>
                {summary?.averageFuelConsumption !== null && summary?.averageFuelConsumption !== undefined && (
                  <span className="text-sm font-bold text-teal-600">km/L</span>
                )}
              </div>
              <p className="mt-3 text-xs text-slate-500">Distance-weighted across odometer records</p>
            </div>
          </Card>
        </div>
      </section>

      {/* Travel History */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">Travel History</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Search travel history"
              placeholder="Search trip name, origin, destination..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-64"
            />
            <div className="flex items-center gap-1 bg-white border border-teal-100 rounded-xl p-1">
              {(['ALL', 'COMPLETED', 'IN_PROGRESS', 'PLANNED'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`text-xs font-semibold px-2.5 py-1 rounded-lg transition ${
                    statusFilter === status
                      ? 'bg-teal-600 text-white'
                      : 'text-slate-600 hover:bg-teal-50'
                  }`}
                >
                  {status === 'ALL'
                    ? 'All'
                    : status === 'IN_PROGRESS'
                      ? 'In Progress'
                      : status.charAt(0) + status.slice(1).toLowerCase()}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <Card className="p-8 text-center text-xs text-slate-500">Loading your travel history...</Card>
        ) : trips.length === 0 ? (
          <Card className="p-10 text-center space-y-3 soft-coastal-bg">
            <MapPin className="w-8 h-8 text-teal-600 mx-auto" />
            <h3 className="font-bold text-sm text-slate-900">No trips match your filters yet</h3>
            <p className="text-xs text-slate-600">
              Start planning your first custom route without optimal-route bias.
            </p>
            <Button onClick={() => router.push('/trips/new')}>Plan Your First Trip</Button>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {trips.map((trip) => (
              <Card
                key={trip.id}
                className="p-4 hover:shadow-md hover:border-teal-300 transition flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="h-24 rounded-xl soft-coastal-bg border border-teal-100/70 relative overflow-hidden p-3 flex items-end justify-between">
                    <svg className="absolute inset-0 w-full h-full" viewBox="0 0 280 96" fill="none">
                      <path
                        d="M24 72 C 85 18, 175 84, 252 24"
                        stroke="#0d9488"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                      />
                      <circle cx="24" cy="72" r="5" fill="#0d9488" />
                      <circle cx="252" cy="24" r="5" fill="#0284c7" />
                    </svg>
                    <Badge
                      variant={
                        trip.status === 'COMPLETED'
                          ? 'teal'
                          : trip.status === 'IN_PROGRESS'
                            ? 'emerald'
                            : 'sky'
                      }
                      className="relative z-10 bg-white/95"
                    >
                      {trip.status.replace('_', ' ')}
                    </Badge>
                    {trip.isMultiDay && (
                      <Badge variant="sky" className="relative z-10 bg-white/95">
                        {trip.days?.length ?? 0} Days
                      </Badge>
                    )}
                  </div>

                  {editingTripId === trip.id ? (
                    <div className="flex gap-1.5">
                      <Input
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="Custom trip name"
                      />
                      <Button size="sm" onClick={() => void handleRenameTrip(trip.id)}>
                        Save
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-sm text-slate-900">{trip.formattedName}</h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {trip.originName} &rarr; {trip.destinationName}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Rename ${trip.formattedName}`}
                          onClick={() => {
                            setEditingTripId(trip.id);
                            setEditName(trip.customName || '');
                          }}
                          className="p-1 text-slate-400 hover:text-teal-700"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${trip.formattedName}`}
                          onClick={() => void handleDeleteTrip(trip.id)}
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-teal-50/70 rounded-xl px-3 py-2">
                      <span className="text-slate-500 block">Distance</span>
                      <strong className="text-slate-900">{trip.totalDistanceKm} km</strong>
                    </div>
                    <div className="bg-sky-50/80 rounded-xl px-3 py-2">
                      <span className="text-slate-500 block">Avg Fuel</span>
                      <strong className="text-slate-900">
                        {trip.avgFuelConsumption ? `${trip.avgFuelConsumption} km/L` : '—'}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-teal-50 text-xs">
                  <div className="flex items-center gap-2.5 text-slate-600">
                    <span>📝 {trip._count?.journalEntries ?? 0}</span>
                    <span>📍 {trip._count?.areasOfInterest ?? 0}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Link href={`/trips/${trip.id}`} className="text-sky-700 font-semibold hover:underline">
                      Map
                    </Link>
                    <Link
                      href={`/trips/${trip.id}/timeline`}
                      className="text-teal-700 font-semibold hover:underline"
                    >
                      Timeline &rarr;
                    </Link>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {odometerTarget && (
        <OdometerModal
          tripId={odometerTarget.id}
          tripName={odometerTarget.formattedName}
          onClose={() => setOdometerTarget(null)}
          onSaved={() => void loadData()}
        />
      )}
    </main>
  );
}
