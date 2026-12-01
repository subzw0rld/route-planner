'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { decodePolyline, type LatLng } from '@/lib/polyline';
import type { AreaOfInterest, JournalEntry, RouteAlternative, TripDay } from '@/lib/api';

export interface MapParticipant {
  id: string;
  nickname: string;
  isOwner?: boolean;
}

export interface CustomMapProps {
  origin?: { name: string; lat: number; lng: number } | null;
  destination?: { name: string; lat: number; lng: number } | null;
  waypoints?: LatLng[];
  routes?: RouteAlternative[];
  selectedRouteId?: string | null;
  selectedPolyline?: string | null;
  days?: TripDay[];
  areasOfInterest?: AreaOfInterest[];
  journalEntries?: JournalEntry[];
  participants?: MapParticipant[];
  highlightedId?: string | null;
  onSelectRoute?: (route: RouteAlternative) => void;
  onMapClick?: (coords: LatLng) => void;
  className?: string;
}

function escapeSvgText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildParticipantIconUrl(nickname: string, isOwner: boolean): string {
  const label = nickname.trim().slice(0, 16) || 'Traveler';
  const width = Math.max(88, label.length * 8 + 40);
  const bg = isOwner ? '#0f766e' : '#0284c7';
  const border = isOwner ? '#99f6e4' : '#bae6fd';
  const initial = escapeSvgText(label.charAt(0).toUpperCase());
  const text = escapeSvgText(label);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="34" viewBox="0 0 ${width} 34"><rect x="1" y="1" width="${width - 2}" height="32" rx="16" fill="${bg}" stroke="${border}" stroke-width="2"/><circle cx="17" cy="17" r="10" fill="#ffffff" fill-opacity="0.22"/><text x="17" y="21" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" font-weight="700" fill="#ffffff">${initial}</text><text x="34" y="21" font-family="system-ui,sans-serif" font-size="12" font-weight="700" fill="#ffffff">${text}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

declare global {
  interface Window {
    google?: {
      maps: {
        Map: new (el: HTMLElement, opts: Record<string, unknown>) => {
          addListener: (event: string, cb: (e: { latLng?: { lat: () => number; lng: () => number } }) => void) => void;
          fitBounds: (
            bounds: unknown,
            padding?: number | { top?: number; right?: number; bottom?: number; left?: number },
          ) => void;
        };
        Polyline: new (opts: Record<string, unknown>) => {
          setMap: (map: unknown) => void;
          addListener: (event: string, cb: () => void) => void;
        };
        Marker: new (opts: Record<string, unknown>) => {
          setMap: (map: unknown) => void;
        };
        LatLngBounds: new () => {
          extend: (latLng: { lat: number; lng: number }) => void;
        };
      };
    };
  }
}

function projectToSvg(
  points: LatLng[],
  width = 1000,
  height = 640,
  pad = 80,
): (pt: LatLng) => { x: number; y: number } {
  if (points.length === 0) {
    return () => ({ x: width / 2, y: height / 2 });
  }
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const latDiff = maxLat - minLat;
  const lngDiff = maxLng - minLng;
  const latSpan = Math.max(latDiff, 0.05);
  const lngSpan = Math.max(lngDiff, 0.05);

  return (pt: LatLng) => {
    const x =
      lngDiff === 0
        ? width / 2
        : pad + ((pt.lng - minLng) / lngSpan) * (width - pad * 2);
    const y =
      latDiff === 0
        ? height / 2
        : height - pad - ((pt.lat - minLat) / latSpan) * (height - pad * 2);
    return { x, y };
  };
}

export function CustomMap({
  origin,
  destination,
  waypoints = [],
  routes = [],
  selectedRouteId,
  selectedPolyline,
  days = [],
  areasOfInterest = [],
  journalEntries = [],
  participants = [],
  highlightedId,
  onSelectRoute,
  onMapClick,
  className = '',
}: CustomMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<InstanceType<NonNullable<Window['google']>['maps']['Map']> | null>(null);
  const overlaysRef = useRef<Array<{ setMap: (map: unknown) => void }>>([]);
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;
  const [googleReady, setGoogleReady] = useState(false);
  const googleMapsKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';

  useEffect(() => {
    if (!googleMapsKey || typeof window === 'undefined') return;
    if (window.google?.maps) {
      setGoogleReady(true);
      return;
    }
    const existingScript = document.querySelector('script[data-google-maps-sdk="true"]');
    if (existingScript) return;
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(googleMapsKey)}`;
    script.async = true;
    script.dataset.googleMapsSdk = 'true';
    script.onload = () => setGoogleReady(true);
    document.head.appendChild(script);
  }, [googleMapsKey]);

  useEffect(() => {
    return () => {
      overlaysRef.current.forEach((overlay) => overlay.setMap(null));
      overlaysRef.current = [];
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!googleReady || !mapContainerRef.current || !window.google?.maps) return;
    const maps = window.google.maps;
    if (!mapRef.current) {
      const center = origin ?? destination ?? { lat: 19.076, lng: 72.8777 };
      const initialMap = new maps.Map(mapContainerRef.current, {
        center: { lat: center.lat, lng: center.lng },
        zoom: 12,
        disableDefaultUI: true,
        gestureHandling: 'greedy',
      });
      initialMap.addListener('click', (e) => {
        if (e.latLng && onMapClickRef.current) {
          onMapClickRef.current({ lat: e.latLng.lat(), lng: e.latLng.lng() });
        }
      });
      mapRef.current = initialMap;
    }

    const map = mapRef.current;
    overlaysRef.current.forEach((overlay) => overlay.setMap(null));
    overlaysRef.current = [];

    const bounds = new maps.LatLngBounds();
    let hasBounds = false;

    const addMarker = (pt: LatLng, title: string, icon?: string) => {
      const marker = new maps.Marker({
        position: pt,
        map,
        title,
        ...(icon ? { icon } : {}),
      });
      overlaysRef.current.push(marker);
      bounds.extend(pt);
      hasBounds = true;
    };

    if (origin) {
      if (participants.length > 0) {
        participants.forEach((participant, idx) => {
          const offsetLat = idx === 0 ? 0 : idx * 0.0025;
          const offsetLng = idx === 0 ? 0 : idx * 0.0025;
          addMarker(
            { lat: origin.lat + offsetLat, lng: origin.lng + offsetLng },
            participant.nickname,
            buildParticipantIconUrl(participant.nickname, Boolean(participant.isOwner)),
          );
        });
      } else {
        addMarker({ lat: origin.lat, lng: origin.lng }, `Origin: ${origin.name}`);
      }
    }
    if (destination) addMarker({ lat: destination.lat, lng: destination.lng }, `Dest: ${destination.name}`);
    waypoints.forEach((wp, idx) => addMarker(wp, `Waypoint ${idx + 1}`));
    days.forEach((d) => {
      if (d.isDestinationReached) {
        addMarker(
          { lat: d.actualStopLat ?? d.plannedLat, lng: d.actualStopLng ?? d.plannedLng },
          `Checkpoint Day ${d.dayNumber}`,
        );
      }
    });
    areasOfInterest.forEach((a) => addMarker({ lat: a.latitude, lng: a.longitude }, a.title));
    journalEntries.forEach((j) =>
      addMarker({ lat: j.latitude, lng: j.longitude }, `${j.type} Journal`),
    );

    if (routes.length > 0) {
      routes.forEach((route) => {
        const path = decodePolyline(route.encodedPolyline);
        const isSelected = route.routeId === selectedRouteId;
        const poly = new maps.Polyline({
          path,
          strokeColor: isSelected ? '#0d9488' : '#94a3b8',
          strokeOpacity: isSelected ? 0.95 : 0.7,
          strokeWeight: isSelected ? 6 : 4,
          map,
        });
        overlaysRef.current.push(poly);
        if (onSelectRoute) {
          poly.addListener('click', () => onSelectRoute(route));
        }
        path.forEach((p) => {
          bounds.extend(p);
          hasBounds = true;
        });
        route.waypoints?.forEach((wp) => {
          bounds.extend(wp);
          hasBounds = true;
        });
      });
    } else if (selectedPolyline) {
      const path = decodePolyline(selectedPolyline);
      const poly = new maps.Polyline({
        path,
        strokeColor: '#0d9488',
        strokeOpacity: 0.95,
        strokeWeight: 6,
        map,
      });
      overlaysRef.current.push(poly);
      path.forEach((p) => {
        bounds.extend(p);
        hasBounds = true;
      });
    }

    if (hasBounds) {
      map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
    }
  }, [
    googleReady,
    origin,
    destination,
    waypoints,
    routes,
    selectedRouteId,
    selectedPolyline,
    days,
    areasOfInterest,
    journalEntries,
    participants,
    onSelectRoute,
  ]);

  const allPoints = useMemo(() => {
    const pts: LatLng[] = [];
    if (origin) pts.push({ lat: origin.lat, lng: origin.lng });
    if (destination) pts.push({ lat: destination.lat, lng: destination.lng });
    waypoints.forEach((w) => pts.push(w));
    days.forEach((d) =>
      pts.push({ lat: d.actualStopLat ?? d.plannedLat, lng: d.actualStopLng ?? d.plannedLng }),
    );
    areasOfInterest.forEach((a) => pts.push({ lat: a.latitude, lng: a.longitude }));
    journalEntries.forEach((j) => pts.push({ lat: j.latitude, lng: j.longitude }));
    routes.forEach((r) => {
      pts.push(...decodePolyline(r.encodedPolyline));
      if (r.waypoints?.length) {
        pts.push(...r.waypoints);
      }
    });
    if (selectedPolyline) pts.push(...decodePolyline(selectedPolyline));
    return pts;
  }, [origin, destination, waypoints, days, areasOfInterest, journalEntries, routes, selectedPolyline]);

  const project = useMemo(() => projectToSvg(allPoints), [allPoints]);

  if (googleReady && googleMapsKey) {
    return (
      <div
        data-testid="google-map-container"
        className={`relative w-full h-full overflow-hidden ${className}`}
      >
        <div ref={mapContainerRef} className="w-full h-full" />
      </div>
    );
  }

  return (
    <div
      data-testid="custom-map-canvas"
      className={`relative w-full h-full map-canvas-pattern overflow-hidden select-none ${className}`}
      onClick={(e) => {
        if (!onMapClick) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const xRatio = (e.clientX - rect.left) / Math.max(rect.width, 1);
        const yRatio = (e.clientY - rect.top) / Math.max(rect.height, 1);
        const baseLat = origin?.lat ?? 19.076;
        const baseLng = origin?.lng ?? 72.8777;
        onMapClick({
          lat: Number((baseLat + (0.5 - yRatio) * 2).toFixed(5)),
          lng: Number((baseLng + (xRatio - 0.5) * 2).toFixed(5)),
        });
      }}
    >
      <div className="absolute top-3 right-3 z-10 bg-white/90 backdrop-blur-md border border-teal-100 rounded-full px-3 py-1 text-xs text-slate-600 shadow-xs pointer-events-none">
        Custom Map (<span className="font-semibold text-teal-700">disableDefaultUI: true</span>)
      </div>

      <svg
        className={`w-full h-full transition-transform duration-700 ease-out origin-center ${
          routes.length > 0 ? 'scale-100' : origin && !destination ? 'scale-110' : 'scale-100'
        }`}
        viewBox="0 0 1000 640"
        preserveAspectRatio="xMidYMid slice"
      >
        <path
          d="M0 0 L260 0 C235 140, 300 260, 265 400 C235 510, 305 580, 275 640 L0 640 Z"
          fill="#dff3fe"
        />
        <path
          d="M280 90 L890 210 M340 520 L950 370 M540 30 L670 610"
          stroke="#e2f1f1"
          strokeWidth="10"
          fill="none"
        />
        <path
          d="M280 90 L890 210 M340 520 L950 370 M540 30 L670 610"
          stroke="#ffffff"
          strokeWidth="6"
          fill="none"
        />

        {routes.map((route, idx) => {
          const decoded = decodePolyline(route.encodedPolyline);
          const pts =
            decoded.length >= 2
              ? decoded
              : origin && destination
                ? [
                    { lat: origin.lat, lng: origin.lng },
                    ...waypoints,
                    { lat: destination.lat, lng: destination.lng },
                  ]
                : [];
          if (pts.length < 2) return null;
          const d = pts
            .map((p, i) => {
              const { x, y } = project(p);
              const offset = idx * 14 * (i > 0 && i < pts.length - 1 ? 1 : 0);
              return `${i === 0 ? 'M' : 'L'} ${x + offset} ${y - offset}`;
            })
            .join(' ');
          const isSelected = route.routeId === selectedRouteId;
          return (
            <path
              key={route.routeId}
              data-testid={`route-line-${route.routeId}`}
              d={d}
              stroke={isSelected ? '#0d9488' : '#94a3b8'}
              strokeWidth={isSelected ? 8 : 6}
              strokeDasharray={isSelected ? undefined : '10 7'}
              strokeLinecap="round"
              fill="none"
              className="cursor-pointer"
              onClick={(ev) => {
                ev.stopPropagation();
                onSelectRoute?.(route);
              }}
            />
          );
        })}

        {routes.length === 0 && selectedPolyline && (() => {
          const decoded = decodePolyline(selectedPolyline);
          if (decoded.length < 2) return null;
          const d = decoded
            .map((p, i) => {
              const { x, y } = project(p);
              return `${i === 0 ? 'M' : 'L'} ${x} ${y}`;
            })
            .join(' ');
          return (
            <path
              d={d}
              stroke="#0d9488"
              strokeWidth={7}
              strokeLinecap="round"
              fill="none"
            />
          );
        })()}

        {origin && (() => {
          const { x, y } = project({ lat: origin.lat, lng: origin.lng });
          if (participants.length > 0) {
            return (
              <g>
                {participants.map((participant, idx) => {
                  const label = participant.nickname.trim().slice(0, 16) || 'Traveler';
                  const pillWidth = Math.max(88, label.length * 8 + 36);
                  const isOwner = Boolean(participant.isOwner);
                  return (
                    <g
                      key={participant.id}
                      data-testid={`origin-participant-${participant.id}`}
                      transform={`translate(${x}, ${y + idx * 30})`}
                    >
                      <rect
                        x={-14}
                        y={-14}
                        width={pillWidth}
                        height={28}
                        rx={14}
                        fill={isOwner ? '#0f766e' : '#0284c7'}
                        stroke={isOwner ? '#99f6e4' : '#bae6fd'}
                        strokeWidth={2}
                      />
                      <circle cx={0} cy={0} r={9} fill="#ffffff" fillOpacity={0.22} />
                      <text x={0} y={4} textAnchor="middle" fontSize="10" fontWeight="700" fill="#ffffff">
                        {label.charAt(0).toUpperCase()}
                      </text>
                      <text x={16} y={4} fontSize="11" fontWeight="700" fill="#ffffff">
                        {label}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          }
          return (
            <g transform={`translate(${x}, ${y})`}>
              <circle r="11" fill="#0f766e" stroke="#ffffff" strokeWidth="3" />
              <rect x="14" y="-13" width="128" height="24" rx="12" fill="#ffffff" stroke="#99f6e4" />
              <text x="78" y="3" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0f172a">
                {origin.name.slice(0, 16)}
              </text>
            </g>
          );
        })()}

        {waypoints.map((wp, idx) => {
          const { x, y } = project(wp);
          return (
            <g key={`wp-${idx}`} transform={`translate(${x}, ${y})`}>
              <circle r="8" fill="#0ea5e9" stroke="#ffffff" strokeWidth="2.5" />
              <rect x="12" y="-11" width="90" height="22" rx="11" fill="#e0f2fe" stroke="#7dd3fc" />
              <text x="57" y="4" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0369a1">
                Stop {idx + 1}
              </text>
            </g>
          );
        })}

        {days.map((day) => {
          const pt = {
            lat: day.actualStopLat ?? day.plannedLat,
            lng: day.actualStopLng ?? day.plannedLng,
          };
          const { x, y } = project(pt);
          return (
            <g key={day.id} transform={`translate(${x}, ${y})`}>
              <circle
                r={highlightedId === `day-${day.id}` ? 12 : 9}
                fill={day.isDestinationReached ? '#14b8a6' : '#94a3b8'}
                stroke="#ffffff"
                strokeWidth="2.5"
              />
              <rect x="12" y="-12" width="124" height="24" rx="12" fill="#ccfbf1" stroke="#5eead4" />
              <text x="74" y="4" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0f766e">
                {day.isDestinationReached ? `🏁 Day ${day.dayNumber}` : `Day ${day.dayNumber}`}
              </text>
            </g>
          );
        })}

        {areasOfInterest.map((aoi) => {
          const { x, y } = project({ lat: aoi.latitude, lng: aoi.longitude });
          return (
            <g key={aoi.id} transform={`translate(${x}, ${y})`}>
              <circle
                r={highlightedId === `aoi-${aoi.id}` ? 12 : 8}
                fill="#0284c7"
                stroke="#ffffff"
                strokeWidth="2.5"
              />
              <rect x="12" y="-12" width="132" height="24" rx="12" fill="#ffffff" stroke="#bae6fd" />
              <text x="78" y="4" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0f172a">
                📍 {aoi.title.slice(0, 14)}
              </text>
            </g>
          );
        })}

        {journalEntries.map((entry) => {
          const { x, y } = project({ lat: entry.latitude, lng: entry.longitude });
          const icon = entry.type === 'TEXT' ? '📝' : entry.type === 'AUDIO' ? '🎙️' : '🎬';
          return (
            <g key={entry.id} transform={`translate(${x}, ${y})`}>
              <circle
                r={highlightedId === `journal-${entry.id}` ? 13 : 9}
                fill="#0d9488"
                stroke="#ffffff"
                strokeWidth="2.5"
              />
              <rect x="-126" y="-12" width="114" height="24" rx="12" fill="#ffffff" stroke="#99f6e4" />
              <text x="-69" y="4" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0f766e">
                {icon} {entry.type}
              </text>
            </g>
          );
        })}

        {destination && (() => {
          const { x, y } = project({ lat: destination.lat, lng: destination.lng });
          return (
            <g transform={`translate(${x}, ${y})`}>
              <circle r="11" fill="#0284c7" stroke="#ffffff" strokeWidth="3" />
              <rect x="14" y="-13" width="128" height="24" rx="12" fill="#ffffff" stroke="#7dd3fc" />
              <text x="78" y="3" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0f172a">
                {destination.name.slice(0, 16)}
              </text>
            </g>
          );
        })()}
      </svg>
    </div>
  );
}
