'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatTripName } from '@route-planner/shared';
import {
  Camera,
  CheckCircle2,
  Flag,
  LocateFixed,
  MapPin,
  Mic,
  Plus,
  Route as RouteIcon,
  Share2,
  Square,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  apiClient,
  ApiError,
  type PlaceSuggestion,
  type RouteAlternative,
  type Trip,
} from '@/lib/api';
import type { LatLng } from '@/lib/polyline';
import { notifyTravelEvent } from '@/lib/notifications';
import { useAuth } from '@/components/auth-provider';
import { CustomMap } from '@/components/custom-map';
import { OdometerModal } from '@/components/odometer-modal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface PlacePoint {
  name: string;
  lat: number;
  lng: number;
}

interface PlannedDayDraft {
  dayNumber: number;
  plannedDate: string;
  plannedDestinationName: string;
  plannedLat: number;
  plannedLng: number;
  notes?: string;
}

interface TripCollaboratorItem {
  id: string;
  userId?: string | null;
  invitedEmail: string;
  role: 'VIEWER' | 'EDITOR';
  user?: {
    id: string;
    name?: string | null;
    username?: string | null;
    email?: string | null;
  } | null;
}

function toRouteSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function TripPlannerView({ tripId }: { tripId?: string }) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [trip, setTrip] = useState<Trip | null>(null);
  const [originQuery, setOriginQuery] = useState('');
  const [destQuery, setDestQuery] = useState('');
  const [originPoint, setOriginPoint] = useState<PlacePoint | null>(null);
  const [destPoint, setDestPoint] = useState<PlacePoint | null>(null);
  const [originSuggestions, setOriginSuggestions] = useState<PlaceSuggestion[]>([]);
  const [destSuggestions, setDestSuggestions] = useState<PlaceSuggestion[]>([]);

  const [waypoints, setWaypoints] = useState<LatLng[]>([]);
  const [routes, setRoutes] = useState<RouteAlternative[]>([]);
  const [selectedRoute, setSelectedRoute] = useState<RouteAlternative | null>(null);
  const [customName, setCustomName] = useState('');
  const [isMultiDay, setIsMultiDay] = useState(false);
  const [dayDrafts, setDayDrafts] = useState<PlannedDayDraft[]>([]);

  const [mapMode, setMapMode] = useState<'waypoint' | 'aoi' | 'journal' | 'reroute'>('waypoint');
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [locatingOrigin, setLocatingOrigin] = useState(false);
  const [savedPopup, setSavedPopup] = useState<{ tripId?: string; message: string } | null>(null);

  // Modals
  const [showAoiModal, setShowAoiModal] = useState(false);
  const [aoiTitle, setAoiTitle] = useState('');
  const [aoiComment, setAoiComment] = useState('');
  const [aoiCoords, setAoiCoords] = useState<LatLng>({ lat: 18.75, lng: 73.4 });

  const [showJournalModal, setShowJournalModal] = useState(false);
  const [journalType, setJournalType] = useState<'TEXT' | 'AUDIO' | 'VIDEO'>('TEXT');
  const [journalText, setJournalText] = useState('');
  const [journalFile, setJournalFile] = useState<File | Blob | null>(null);
  const [journalCoords, setJournalCoords] = useState<LatLng>({ lat: 18.75, lng: 73.4 });
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const [rerouteDayId, setRerouteDayId] = useState<string | null>(null);
  const [actualStopName, setActualStopName] = useState('');
  const [actualStopCoords, setActualStopCoords] = useState<LatLng>({ lat: 17.5323, lng: 73.5177 });
  const [nextDayDestName, setNextDayDestName] = useState('');
  const [nextDayCoords, setNextDayCoords] = useState<LatLng>({ lat: 16.9902, lng: 73.312 });

  const [showShareModal, setShowShareModal] = useState(false);
  const [shareRole, setShareRole] = useState<'VIEWER' | 'EDITOR'>('EDITOR');
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [shareRouteSlug, setShareRouteSlug] = useState<string>('');
  const [copiedShareLink, setCopiedShareLink] = useState(false);

  const [joinNotification, setJoinNotification] = useState<string | null>(null);
  const seenCollaboratorsRef = useRef<Set<string> | null>(null);

  const [showOdometerModal, setShowOdometerModal] = useState(false);

  const checkNewCollaborators = useCallback(
    (loadedTrip: Trip) => {
      const collabs =
        (loadedTrip as Trip & { collaborators?: TripCollaboratorItem[] }).collaborators ?? [];
      if (!seenCollaboratorsRef.current) {
        seenCollaboratorsRef.current = new Set(collabs.map((c) => c.userId || c.id));
        return;
      }
      for (const c of collabs) {
        const key = c.userId || c.id;
        if (!seenCollaboratorsRef.current.has(key)) {
          seenCollaboratorsRef.current.add(key);
          if (c.userId !== user?.id) {
            const displayName =
              c.user?.name || c.user?.username || c.user?.email || c.invitedEmail || 'A co-traveler';
            const msg = `${displayName} has joined the route`;
            setJoinNotification(msg);
            void notifyTravelEvent('Co-Traveler Joined', msg);
          }
        }
      }
    },
    [user?.id],
  );

  const loadExistingTrip = useCallback(async (id: string) => {
    try {
      const res = await apiClient.getTrip(id);
      const t = res.trip;
      setTrip(t);
      checkNewCollaborators(t);
      setOriginPoint({ name: t.originName, lat: t.originLat, lng: t.originLng });
      setDestPoint({ name: t.destinationName, lat: t.destinationLat, lng: t.destinationLng });
      setOriginQuery(t.originName);
      setDestQuery(t.destinationName);
      setCustomName(t.customName || '');
      setIsMultiDay(t.isMultiDay);
      setDayDrafts(
        (t.days ?? []).map((d) => ({
          dayNumber: d.dayNumber,
          plannedDate: d.plannedDate,
          plannedDestinationName: d.plannedDestinationName,
          plannedLat: d.plannedLat,
          plannedLng: d.plannedLng,
        })),
      );
      setShareToken(t.shareToken ?? null);
      setShareRouteSlug(toRouteSlug(t.formattedName));
      if (t.selectedRouteMetadata?.waypoints) {
        setWaypoints(t.selectedRouteMetadata.waypoints);
      }
      if (t.selectedRoutePolyline && t.selectedRouteMetadata) {
        const savedRoute: RouteAlternative = {
          routeId: t.selectedRouteMetadata.routeId,
          description: t.selectedRouteMetadata.summary || 'Saved Route',
          distanceMeters: t.selectedRouteMetadata.distanceMeters,
          durationSeconds: t.selectedRouteMetadata.durationSeconds,
          encodedPolyline: t.selectedRoutePolyline,
          waypoints: t.selectedRouteMetadata.waypoints ?? [],
        };
        setRoutes([savedRoute]);
        setSelectedRoute(savedRoute);
      }
      setAoiCoords({ lat: t.originLat, lng: t.originLng });
      setJournalCoords({ lat: t.originLat, lng: t.originLng });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load trip');
    }
  }, [checkNewCollaborators]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login');
      return;
    }
    if (user && tripId) {
      void loadExistingTrip(tripId);
    }
  }, [authLoading, user, tripId, router, loadExistingTrip]);

  useEffect(() => {
    if (!user || !trip?.id) return;
    const activeTripId = trip.id;
    const interval = setInterval(async () => {
      try {
        const res = await apiClient.getTrip(activeTripId);
        setTrip(res.trip);
        checkNewCollaborators(res.trip);
      } catch {
        // ignore transient polling errors
      }
    }, 8000);
    return () => clearInterval(interval);
  }, [user, trip?.id, checkNewCollaborators]);

  const formattedNamePreview = useMemo(() => {
    const oName = originPoint?.name || originQuery || 'Origin';
    const dName = destPoint?.name || destQuery || 'Destination';
    return formatTripName({
      customName: customName || null,
      originName: oName,
      destinationName: dName,
      date: trip ? new Date(trip.startedAt) : new Date(),
    });
  }, [customName, originPoint, originQuery, destPoint, destQuery, trip]);

  const handlePlaceSearch = async (
    value: string,
    which: 'origin' | 'dest',
  ) => {
    if (which === 'origin') setOriginQuery(value);
    else setDestQuery(value);

    if (value.trim().length < 2) {
      if (which === 'origin') setOriginSuggestions([]);
      else setDestSuggestions([]);
      return;
    }

    try {
      const res = await apiClient.autocompletePlaces(value);
      if (which === 'origin') setOriginSuggestions(res.suggestions);
      else setDestSuggestions(res.suggestions);
    } catch {
      // Places key may be unconfigured in local dev; allow manual/preset fallback
    }
  };

  const handleSelectSuggestion = async (
    suggestion: PlaceSuggestion,
    which: 'origin' | 'dest',
  ) => {
    try {
      const res = await apiClient.getPlaceDetails(suggestion.placeId);
      const pt: PlacePoint = {
        name: res.place.name,
        lat: res.place.lat,
        lng: res.place.lng,
      };
      if (which === 'origin') {
        setOriginPoint(pt);
        setOriginQuery(pt.name);
        setOriginSuggestions([]);
      } else {
        setDestPoint(pt);
        setDestQuery(pt.name);
        setDestSuggestions([]);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not fetch place coordinates');
    }
  };

  const handleUseCurrentLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('Geolocation is not supported by your browser.');
      return;
    }
    setError(null);
    setLocatingOrigin(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setOriginPoint({ name: 'Current Location', lat, lng });
        setOriginQuery('Current Location');
        setOriginSuggestions([]);
        setLocatingOrigin(false);
      },
      (geoErr) => {
        setLocatingOrigin(false);
        if (geoErr.code === 1) {
          setError('Location permission denied. Please allow location access or search for an origin.');
        } else if (geoErr.code === 2) {
          setError('Current location is unavailable. Please try searching for an origin.');
        } else if (geoErr.code === 3) {
          setError('Location request timed out. Please try again.');
        } else {
          setError(geoErr.message || 'Unable to retrieve your current location.');
        }
      },
    );
  };

  const handleComputeRoutes = async (customWaypoints = waypoints) => {
    if (!originPoint || !destPoint) {
      setError('Select both Origin and Destination first.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await apiClient.computeRoutes({
        origin: { lat: originPoint.lat, lng: originPoint.lng },
        destination: { lat: destPoint.lat, lng: destPoint.lng },
        waypoints: customWaypoints,
      });
      setRoutes(res.routes);
      if (res.routes.length > 0 && !selectedRoute) {
        setSelectedRoute(res.routes[0]);
      }
    } catch (err) {
      // Graceful fallback route preview if GOOGLE_MAPS_API_KEY is unconfigured locally
      const fallback: RouteAlternative = {
        routeId: 'custom-direct',
        description: `${originPoint.name} to ${destPoint.name} Custom Path`,
        distanceMeters: 150000,
        durationSeconds: 10800,
        encodedPolyline: '',
        waypoints: customWaypoints,
      };
      setRoutes([fallback]);
      setSelectedRoute(fallback);
      setError(
        err instanceof ApiError
          ? `${err.message} (showing local direct preview route)`
          : 'Unable to reach Google Routes API',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleMapClick = (coords: LatLng) => {
    if (mapMode === 'waypoint') {
      const next = [...waypoints, coords];
      setWaypoints(next);
      setBanner(`Added custom waypoint at ${coords.lat}, ${coords.lng}`);
    } else if (mapMode === 'aoi') {
      setAoiCoords(coords);
      setShowAoiModal(true);
    } else if (mapMode === 'journal') {
      setJournalCoords(coords);
      setShowJournalModal(true);
    } else if (mapMode === 'reroute') {
      setActualStopCoords(coords);
    }
  };

  const handleSaveTrip = async () => {
    if (!originPoint || !destPoint) {
      setError('Origin and Destination are required before saving.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const distKm = selectedRoute
        ? Number((selectedRoute.distanceMeters / 1000).toFixed(2))
        : 0;
      if (trip) {
        await apiClient.updateTrip(trip.id, {
          customName: customName.trim() || null,
          originName: originPoint.name,
          originLat: originPoint.lat,
          originLng: originPoint.lng,
          destinationName: destPoint.name,
          destinationLat: destPoint.lat,
          destinationLng: destPoint.lng,
          isMultiDay,
          days: isMultiDay
            ? dayDrafts.map((d, idx) => ({
                ...d,
                dayNumber: idx + 1,
                plannedDate: new Date(d.plannedDate).toISOString(),
              }))
            : [],
          status: trip.status === 'PLANNED' ? 'IN_PROGRESS' : trip.status,
          selectedRoutePolyline: selectedRoute?.encodedPolyline ?? trip.selectedRoutePolyline,
          selectedRouteMetadata: selectedRoute
            ? {
              routeId: selectedRoute.routeId,
              distanceMeters: selectedRoute.distanceMeters,
              durationSeconds: selectedRoute.durationSeconds,
              summary: selectedRoute.description,
              waypoints,
            }
            : undefined,
          totalDistanceKm: distKm || trip.totalDistanceKm,
        });
        await loadExistingTrip(trip.id);
        setBanner('Trip updated and active!');
        setSavedPopup({ message: 'Your route has been saved.' });
      } else {
        const res = await apiClient.createTrip({
          customName: customName.trim() || null,
          originName: originPoint.name,
          originLat: originPoint.lat,
          originLng: originPoint.lng,
          destinationName: destPoint.name,
          destinationLat: destPoint.lat,
          destinationLng: destPoint.lng,
          isMultiDay,
          selectedRoutePolyline: selectedRoute?.encodedPolyline ?? null,
          selectedRouteMetadata: selectedRoute
            ? {
              routeId: selectedRoute.routeId,
              distanceMeters: selectedRoute.distanceMeters,
              durationSeconds: selectedRoute.durationSeconds,
              summary: selectedRoute.description,
              waypoints,
            }
            : null,
          totalDistanceKm: distKm,
          days: isMultiDay
            ? dayDrafts.map((d) => ({
              ...d,
              plannedDate: new Date(d.plannedDate).toISOString(),
            }))
            : [],
        });
        setSavedPopup({ tripId: res.trip.id, message: 'Your route has been saved.' });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save trip');
    } finally {
      setBusy(false);
    }
  };

  const handleMarkCheckpoint = async (dayId: string, dayNumber: number) => {
    if (!trip) return;
    await apiClient.markDayCheckpoint(trip.id, dayId);
    await loadExistingTrip(trip.id);
    const msg = `Day ${dayNumber} destination reached — checkpoint flag pinned!`;
    setBanner(msg);
    void notifyTravelEvent('Day Checkpoint Reached', msg);
  };

  const handleRerouteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trip || !rerouteDayId) return;
    await apiClient.rerouteDayStop(trip.id, rerouteDayId, {
      actualStopName,
      actualStopLat: actualStopCoords.lat,
      actualStopLng: actualStopCoords.lng,
      ...(nextDayDestName.trim()
        ? {
          nextDayDestinationName: nextDayDestName.trim(),
          nextDayLat: nextDayCoords.lat,
          nextDayLng: nextDayCoords.lng,
        }
        : {}),
    });
    setRerouteDayId(null);
    setActualStopName('');
    setNextDayDestName('');
    await loadExistingTrip(trip.id);
    setBanner('Stop marked for today and remaining itinerary shifted forward.');
  };

  const handleAddAoi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trip) return;
    await apiClient.addAoi(trip.id, {
      title: aoiTitle,
      comment: aoiComment,
      latitude: aoiCoords.lat,
      longitude: aoiCoords.lng,
    });
    setShowAoiModal(false);
    setAoiTitle('');
    setAoiComment('');
    await loadExistingTrip(trip.id);
    setBanner('Area of Interest pinned to the route!');
  };

  const startRecording = async (kind: 'AUDIO' | 'VIDEO') => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Media recording is unavailable in this browser; please upload a file instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        kind === 'VIDEO' ? { audio: true, video: true } : { audio: true },
      );
      const recorder = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const mime = kind === 'VIDEO' ? 'video/webm' : 'audio/webm';
        setJournalFile(new Blob(recordedChunksRef.current, { type: mime }));
        stream.getTracks().forEach((t) => t.stop());
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Microphone/camera permission denied; you can upload a media file instead.');
    }
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    setRecording(false);
  };

  const captureBrowserGps = () => {
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((pos) => {
        setJournalCoords({
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        });
      });
    }
  };

  const handleAddJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trip) return;
    setBusy(true);
    setError(null);
    try {
      let mediaUrl: string | null = null;
      if ((journalType === 'AUDIO' || journalType === 'VIDEO') && journalFile) {
        const ext = journalType === 'VIDEO' ? 'webm' : 'webm';
        const filename = journalFile instanceof File ? journalFile.name : `journal.${ext}`;
        const uploaded = await apiClient.uploadMedia(journalFile, filename);
        mediaUrl = uploaded.url;
      }

      await apiClient.addJournal(trip.id, {
        type: journalType,
        textContent: journalText.trim() || null,
        mediaUrl,
        latitude: journalCoords.lat,
        longitude: journalCoords.lng,
      });

      setShowJournalModal(false);
      setJournalText('');
      setJournalFile(null);
      await loadExistingTrip(trip.id);
      setBanner(`${journalType} journal entry pinned to your route!`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save journal entry');
    } finally {
      setBusy(false);
    }
  };

  const participants = useMemo(() => {
    const ownerNickname =
      trip?.owner?.name ||
      trip?.owner?.username ||
      trip?.owner?.email ||
      user?.name ||
      user?.username ||
      user?.email;
    const list: Array<{ id: string; nickname: string; isOwner?: boolean }> = [];
    const ownerId = trip?.ownerId ?? user?.id ?? 'owner';
    if (ownerNickname) {
      list.push({ id: ownerId, nickname: ownerNickname, isOwner: true });
    }
    for (const c of trip?.collaborators ?? []) {
      const cid = c.userId ?? c.id;
      if (cid === ownerId) continue;
      const nick = c.user?.name || c.user?.username || c.user?.email || c.invitedEmail;
      if (nick) {
        list.push({ id: cid, nickname: nick, isOwner: false });
      }
    }
    return list;
  }, [trip?.owner, trip?.ownerId, trip?.collaborators, user?.id, user?.name, user?.username, user?.email]);

  const handleShareSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trip) return;
    const res = await apiClient.shareTrip(trip.id, { collaboratorEmails: [], role: shareRole });
    setShareToken(res.shareToken);
    setShareRouteSlug(res.routeSlug || toRouteSlug(trip.formattedName));
    setCopiedShareLink(false);
    setBanner('Shareable route link generated!');
  };

  return (
    <main className="relative min-h-[calc(100vh-68px)] overflow-hidden flex flex-col md:block">
      {/* Full-bleed Custom Map */}
      <div className="h-[420px] md:h-auto md:absolute md:inset-0">
        <CustomMap
          origin={originPoint}
          destination={destPoint}
          waypoints={waypoints}
          routes={routes}
          selectedRouteId={selectedRoute?.routeId ?? null}
          selectedPolyline={trip?.selectedRoutePolyline ?? selectedRoute?.encodedPolyline}
          days={trip?.days ?? []}
          areasOfInterest={trip?.areasOfInterest ?? []}
          journalEntries={trip?.journalEntries ?? []}
          participants={participants}
          onSelectRoute={(route) => setSelectedRoute(route)}
          onMapClick={handleMapClick}
        />
      </div>

      {/* Floating Frosted Command Drawer */}
      <aside className="relative z-20 w-full md:w-[400px] md:m-4 bg-white/95 backdrop-blur-md md:rounded-2xl border border-teal-100 shadow-xl p-4 sm:p-5 space-y-4 max-h-[calc(100vh-100px)] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {trip ? trip.formattedName : 'Plan a New Trip'}
            </h1>
            <p className="text-xs text-slate-500">Pick your own route — zero optimal bias</p>
          </div>
          {trip && (
            <Badge variant={trip.status === 'COMPLETED' ? 'teal' : 'sky'}>
              {trip.status.replace('_', ' ')}
            </Badge>
          )}
        </div>

        {joinNotification && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800 shadow-sm"
          >
            <span>{joinNotification}</span>
            <button
              type="button"
              aria-label="Dismiss join notification"
              onClick={() => setJoinNotification(null)}
              className="text-emerald-700 hover:text-emerald-900"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {banner && (
          <div className="rounded-xl bg-teal-50 border border-teal-200 px-3 py-2 text-xs text-teal-800">
            {banner}
          </div>
        )}
        {error && (
          <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {/* Origin & Destination Inputs */}
        <div className="space-y-2.5">
          <div className="relative bg-teal-50/50 border border-teal-100 rounded-xl px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="origin-input" className="text-xs text-teal-700 font-semibold block">
                Origin
              </label>
              <button
                type="button"
                disabled={locatingOrigin}
                onClick={handleUseCurrentLocation}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-900 hover:underline disabled:opacity-50"
              >
                <LocateFixed className="w-3 h-3" />
                {locatingOrigin ? 'Locating...' : 'Use current location'}
              </button>
            </div>
            <input
              id="origin-input"
              value={originQuery}
              onChange={(e) => void handlePlaceSearch(e.target.value, 'origin')}
              placeholder="Search origin city or address"
              className="w-full bg-transparent text-xs font-medium text-slate-900 focus:outline-none mt-0.5"
            />
            {originSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-teal-100 rounded-xl shadow-lg max-h-40 overflow-y-auto">
                {originSuggestions.map((s) => (
                  <button
                    key={s.placeId}
                    type="button"
                    onClick={() => void handleSelectSuggestion(s, 'origin')}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-teal-50 border-b border-teal-50 last:border-b-0"
                  >
                    {s.description}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="relative bg-sky-50/50 border border-sky-100 rounded-xl px-3 py-2">
            <label htmlFor="dest-input" className="text-xs text-sky-700 font-semibold block">
              Final Destination
            </label>
            <input
              id="dest-input"
              value={destQuery}
              onChange={(e) => void handlePlaceSearch(e.target.value, 'dest')}
              placeholder="Search destination city or address"
              className="w-full bg-transparent text-xs font-medium text-slate-900 focus:outline-none mt-0.5"
            />
            {destSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-sky-100 rounded-xl shadow-lg max-h-40 overflow-y-auto">
                {destSuggestions.map((s) => (
                  <button
                    key={s.placeId}
                    type="button"
                    onClick={() => void handleSelectSuggestion(s, 'dest')}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-sky-50 border-b border-sky-50 last:border-b-0"
                  >
                    {s.description}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Map Click Mode */}
        <div className="inline-flex flex-wrap items-center gap-1.5">
          {(
            [
              ['waypoint', '+ Waypoint'],
              ...(trip ? ([['aoi', '+ AOI'], ['journal', '+ Journal']] as const) : []),
            ] as const
          ).map(([modeKey, label]) => (
            <button
              key={modeKey}
              type="button"
              onClick={() => setMapMode(modeKey)}
              className={`text-[11px] font-medium py-1 px-3 rounded-full border transition ${mapMode === modeKey
                ? 'bg-slate-100 text-slate-800 border-slate-300'
                : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                }`}
            >
              Map Click: {label}
            </button>
          ))}
        </div>

        <Button
          type="button"
          size="sm"
          variant="default"
          className="w-full"
          disabled={busy}
          onClick={() => void handleComputeRoutes()}
        >
          <RouteIcon className="w-3.5 h-3.5" />
          Load Route Options
        </Button>

        {/* Waypoints */}
        {waypoints.length > 0 && (
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-600">
              Custom Waypoints ({waypoints.length})
            </span>
            <div className="flex flex-wrap gap-1.5">
              {waypoints.map((wp, idx) => (
                <span
                  key={`${wp.lat}-${wp.lng}-${idx}`}
                  className="inline-flex items-center gap-1 text-xs bg-sky-50 border border-sky-200 text-sky-800 px-2.5 py-1 rounded-full"
                >
                  Stop {idx + 1} ({wp.lat.toFixed(2)}, {wp.lng.toFixed(2)})
                  <button
                    type="button"
                    onClick={() => setWaypoints(waypoints.filter((_, i) => i !== idx))}
                    className="hover:text-rose-600"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Route Options — Strictly Neutral (No Optimal/Recommended label) */}
        {routes.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Available Routes (Choose Yours)
              </span>
              <span className="text-xs text-slate-400">{routes.length} options</span>
            </div>
            {routes.map((route) => {
              const active = selectedRoute?.routeId === route.routeId;
              return (
                <button
                  key={route.routeId}
                  type="button"
                  onClick={() => setSelectedRoute(route)}
                  className={`w-full text-left p-3 rounded-xl transition flex items-center justify-between ${active
                    ? 'border-2 border-teal-500 bg-teal-50/60'
                    : 'border border-slate-200 bg-white hover:border-sky-300'
                    }`}
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900">{route.description}</div>
                    <div className="text-xs text-slate-500 mt-0.5">Click to select this route</div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs font-bold text-teal-700">
                      {(route.distanceMeters / 1000).toFixed(1)} km
                    </div>
                    <div className="text-xs text-slate-500">
                      {Math.round(route.durationSeconds / 60)} min
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Custom Trip Name + Mandatory Suffix Preview */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">
          <label htmlFor="custom-trip-name" className="text-xs font-semibold text-slate-700 block">
            Custom Trip Name (optional)
          </label>
          <Input
            id="custom-trip-name"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="e.g., Coastal Konkan Drive"
          />
          <p className="text-xs text-teal-700">
            Saved as: <strong>{formattedNamePreview}</strong>
          </p>
        </div>

        {/* Multi-Day Builder */}
        <div className="border border-teal-100 rounded-xl p-3 space-y-2.5 bg-white">
          <label className="flex items-center justify-between text-xs font-semibold text-slate-800">
            <span>Multi-Day Trip Itinerary</span>
            <input
              type="checkbox"
              checked={isMultiDay}
              onChange={(e) => setIsMultiDay(e.target.checked)}
              className="rounded border-teal-300 text-teal-600"
            />
          </label>

            {isMultiDay && (
              <div className="space-y-2">
                {dayDrafts.map((day, idx) => (
                  <div key={day.dayNumber} className="bg-teal-50/50 border border-teal-100 rounded-lg p-2 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold text-teal-800">
                      <span>Day {day.dayNumber}</span>
                      <button
                        type="button"
                        onClick={() => setDayDrafts(dayDrafts.filter((_, i) => i !== idx))}
                        className="text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <Input
                      value={day.plannedDestinationName}
                      onChange={(e) => {
                        const copy = [...dayDrafts];
                        copy[idx].plannedDestinationName = e.target.value;
                        setDayDrafts(copy);
                      }}
                      placeholder="Day planned stop (e.g., Ratnagiri)"
                    />
                    <Input
                      type="date"
                      value={day.plannedDate.slice(0, 10)}
                      onChange={(e) => {
                        if (!e.target.value) return;
                        const parsed = new Date(e.target.value);
                        if (Number.isNaN(parsed.getTime())) return;
                        const copy = [...dayDrafts];
                        copy[idx].plannedDate = parsed.toISOString();
                        setDayDrafts(copy);
                      }}
                    />
                  </div>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={() =>
                    setDayDrafts([
                      ...dayDrafts,
                      {
                        dayNumber: dayDrafts.length + 1,
                        plannedDate: new Date(
                          Date.now() + dayDrafts.length * 86400000,
                        ).toISOString(),
                        plannedDestinationName: `Day ${dayDrafts.length + 1} Stop`,
                        plannedLat: originPoint?.lat ?? 17.5,
                        plannedLng: originPoint?.lng ?? 73.5,
                      },
                    ])
                  }
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Day Stop
                </Button>
              </div>
            )}
          </div>

        {/* Saved Trip Multi-Day Checkpoints & Rerouting */}
        {trip?.days && trip.days.length > 0 && (
          <div className="space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Multi-Day Checkpoints
            </span>
            {trip.days.map((day) => (
              <div
                key={day.id}
                className="border border-teal-100 rounded-xl p-3 space-y-2 bg-white"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-slate-900">
                      Day {day.dayNumber} &bull; {day.actualStopName || day.plannedDestinationName}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {new Date(day.plannedDate).toLocaleDateString()}
                    </span>
                  </div>
                  <Badge variant={day.isDestinationReached ? 'emerald' : 'neutral'}>
                    {day.isDestinationReached ? '🏁 Reached' : 'Planned'}
                  </Badge>
                </div>
                {!day.isDestinationReached && (
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      className="flex-1"
                      onClick={() => void handleMarkCheckpoint(day.id, day.dayNumber)}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      Mark Reached
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="sky"
                      className="flex-1"
                      onClick={() => {
                        setRerouteDayId(day.id);
                        setNextDayDestName(day.plannedDestinationName);
                        setNextDayCoords({ lat: day.plannedLat, lng: day.plannedLng });
                      }}
                    >
                      Reroute Stop
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Save / Share / Timeline Actions */}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            type="button"
            className="flex-1"
            disabled={busy}
            onClick={() => void handleSaveTrip()}
          >
            {trip ? (trip.status === 'PLANNED' ? 'Start & Save Trip' : 'Update Route') : 'Save Route'}
          </Button>
          {trip && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowShareModal(true)}
              >
                <Share2 className="w-3.5 h-3.5" />
                Share
              </Button>
              <Button
                type="button"
                variant="sky"
                onClick={() => router.push(`/trips/${trip.id}/timeline`)}
              >
                Timeline
              </Button>
            </>
          )}
        </div>
      </aside>

      {/* Bottom Floating In-Trip Capture Dock */}
      {trip && (
        <div className="relative md:absolute md:bottom-5 md:right-6 z-20 flex flex-wrap items-center gap-2 bg-white/95 backdrop-blur-md border border-teal-100 rounded-2xl p-2 shadow-lg mx-4 my-3 md:m-0">
          <Button
            type="button"
            size="sm"
            variant="sky"
            onClick={() => setShowAoiModal(true)}
          >
            <MapPin className="w-3.5 h-3.5" />
            + AOI
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setJournalType('TEXT');
              captureBrowserGps();
              setShowJournalModal(true);
            }}
          >
            📝 Text Note
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setJournalType('AUDIO');
              captureBrowserGps();
              setShowJournalModal(true);
            }}
          >
            <Mic className="w-3.5 h-3.5" />
            Audio
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setJournalType('VIDEO');
              captureBrowserGps();
              setShowJournalModal(true);
            }}
          >
            <Video className="w-3.5 h-3.5" />
            Video
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => setShowOdometerModal(true)}
          >
            <Camera className="w-3.5 h-3.5" />
            Odometer
          </Button>
        </div>
      )}

      {/* AOI Modal */}
      {showAoiModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleAddAoi} className="bg-white rounded-2xl border border-teal-100 shadow-2xl max-w-md w-full p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">Pin Area of Interest</h3>
              <button type="button" onClick={() => setShowAoiModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <Input
              required
              value={aoiTitle}
              onChange={(e) => setAoiTitle(e.target.value)}
              placeholder="Title (e.g., Sunset Cliff View)"
            />
            <textarea
              required
              rows={3}
              value={aoiComment}
              onChange={(e) => setAoiComment(e.target.value)}
              placeholder="Custom comment about what you discovered here..."
              className="w-full rounded-xl border border-teal-200 p-3 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <div className="text-xs text-slate-500">
              Coordinates: {aoiCoords.lat.toFixed(4)}, {aoiCoords.lng.toFixed(4)}
            </div>
            <Button type="submit" className="w-full">Save AOI Pin</Button>
          </form>
        </div>
      )}

      {/* Journal Modal */}
      {showJournalModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleAddJournal} className="bg-white rounded-2xl border border-teal-100 shadow-2xl max-w-md w-full p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">Add {journalType} Journal Entry</h3>
              <button type="button" onClick={() => setShowJournalModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex gap-1.5">
              {(['TEXT', 'AUDIO', 'VIDEO'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setJournalType(t)}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-semibold ${journalType === t ? 'bg-teal-600 text-white' : 'bg-teal-50 text-teal-800'
                    }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {journalType !== 'TEXT' && (
              <div className="soft-coastal-bg border border-teal-100 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-teal-800">
                    Record or Upload {journalType.toLowerCase()}
                  </span>
                  {recording ? (
                    <Button type="button" size="sm" variant="destructive" onClick={stopRecording}>
                      <Square className="w-3 h-3" /> Stop
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="sky"
                      onClick={() => void startRecording(journalType)}
                    >
                      Record Live
                    </Button>
                  )}
                </div>
                <input
                  type="file"
                  accept={journalType === 'AUDIO' ? 'audio/*' : 'video/*'}
                  onChange={(e) => setJournalFile(e.target.files?.[0] ?? null)}
                  className="text-xs w-full"
                />
                {journalFile && (
                  <p className="text-xs text-teal-700 font-medium">✓ Media ready for upload</p>
                )}
              </div>
            )}

            <textarea
              required={journalType === 'TEXT'}
              rows={3}
              value={journalText}
              onChange={(e) => setJournalText(e.target.value)}
              placeholder={
                journalType === 'TEXT'
                  ? 'Write your travel journal entry...'
                  : 'Optional caption for your recording...'
              }
              className="w-full rounded-xl border border-teal-200 p-3 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <div className="text-xs text-slate-500">
              GPS Pin: {journalCoords.lat.toFixed(4)}, {journalCoords.lng.toFixed(4)}
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? 'Uploading...' : 'Pin Journal to Route'}
            </Button>
          </form>
        </div>
      )}

      {/* Reroute Stop Modal */}
      {rerouteDayId && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleRerouteSubmit} className="bg-white rounded-2xl border border-teal-100 shadow-2xl max-w-md w-full p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">Mark Current Stop &amp; Reroute Next Day</h3>
              <button type="button" onClick={() => setRerouteDayId(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Actual Stop Reached Today
              </label>
              <Input
                required
                value={actualStopName}
                onChange={(e) => setActualStopName(e.target.value)}
                placeholder="e.g., Chiplun"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Tomorrow&apos;s Planned Destination
              </label>
              <Input
                value={nextDayDestName}
                onChange={(e) => setNextDayDestName(e.target.value)}
                placeholder="Planned stop for tomorrow"
              />
            </div>
            <Button type="submit" className="w-full">Confirm Stop &amp; Shift Itinerary</Button>
          </form>
        </div>
      )}

      {/* Share Modal */}
      {showShareModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleShareSubmit} className="bg-white rounded-2xl border border-teal-100 shadow-2xl max-w-md w-full p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">Share Route with Co-Travelers</h3>
              <button type="button" onClick={() => setShowShareModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              value={shareRole}
              onChange={(e) => setShareRole(e.target.value as 'VIEWER' | 'EDITOR')}
              className="w-full rounded-xl border border-teal-200 px-3 py-2 text-xs"
            >
              <option value="EDITOR">Editor (can co-plan &amp; add journals/AOIs)</option>
              <option value="VIEWER">Viewer (read-only)</option>
            </select>
            {shareToken && (() => {
              const slug = shareRouteSlug || toRouteSlug(trip?.formattedName ?? 'route');
              const origin = typeof window !== 'undefined' ? window.location.origin : '';
              const shareUrl = `${origin}/trips/join/${slug}?token=${shareToken}`;
              return (
                <div className="bg-teal-50 border border-teal-100 rounded-xl p-2.5 text-xs text-teal-800 space-y-2">
                  <div className="break-all font-mono">{shareUrl}</div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard?.writeText(shareUrl);
                      setCopiedShareLink(true);
                      setTimeout(() => setCopiedShareLink(false), 2000);
                    }}
                  >
                    {copiedShareLink ? 'Copied!' : 'Copy Link'}
                  </Button>
                </div>
              );
            })()}
            <Button type="submit" className="w-full">Generate Shareable Link</Button>
          </form>
        </div>
      )}

      {showOdometerModal && trip && (
        <OdometerModal
          tripId={trip.id}
          tripName={trip.formattedName}
          onClose={() => setShowOdometerModal(false)}
          onSaved={() => {
            void loadExistingTrip(trip.id);
            void notifyTravelEvent('Odometer Recorded', 'Odometer reading saved to your trip.');
          }}
        />
      )}

      {/* Route Saved Confirmation Pop-up */}
      {savedPopup && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-teal-100 shadow-2xl max-w-sm w-full p-5 space-y-4 text-center">
            <div className="mx-auto w-10 h-10 rounded-full bg-teal-50 text-teal-600 flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="font-bold text-base text-slate-900">Route Saved</h3>
              <p className="text-xs text-slate-600">{savedPopup.message}</p>
            </div>
            <Button
              type="button"
              className="w-full"
              onClick={() => {
                const targetTripId = savedPopup.tripId;
                setSavedPopup(null);
                if (targetTripId) {
                  router.push(`/trips/${targetTripId}`);
                }
              }}
            >
              OK
            </Button>
          </div>
        </div>
      )}
    </main>
  );
}
