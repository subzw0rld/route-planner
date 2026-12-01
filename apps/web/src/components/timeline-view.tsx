'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FileText, Flag, MapPin, Mic, Video } from 'lucide-react';
import { apiClient, buildMediaUrl, type TravelTimeline } from '@/lib/api';
import { useAuth } from '@/components/auth-provider';
import { CustomMap } from '@/components/custom-map';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function TimelineView({ tripId }: { tripId: string }) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [timeline, setTimeline] = useState<TravelTimeline | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login');
      return;
    }
    if (!user) return;
    apiClient
      .getTravelTimeline(tripId)
      .then(setTimeline)
      .catch(() => setError('Unable to load travel timeline'));
  }, [authLoading, user, tripId, router]);

  if (error) {
    return (
      <main className="max-w-5xl mx-auto px-4 py-10 text-center space-y-3">
        <p className="text-sm text-rose-600">{error}</p>
        <Link href="/dashboard" className="text-xs font-semibold text-teal-700 hover:underline">
          &larr; Back to Dashboard
        </Link>
      </main>
    );
  }

  if (!timeline) {
    return (
      <main className="max-w-5xl mx-auto px-4 py-10 text-center text-xs text-slate-500">
        Loading travel timeline...
      </main>
    );
  }

  return (
    <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{timeline.formattedName}</h1>
          <p className="text-xs text-slate-500">
            Digital Travel Diary &bull; {timeline.origin.name} &rarr; {timeline.destination.name}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => router.push(`/trips/${tripId}`)}>
            Open Trip Map
          </Button>
          <Button variant="sky" onClick={() => router.push('/dashboard')}>
            &larr; Dashboard
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 relative pl-6 space-y-4 before:content-[''] before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-gradient-to-b before:from-teal-500 before:via-sky-400 before:to-teal-600">
          {timeline.timelineItems.map((item) => {
            const isSelected = highlightedId === item.id;
            return (
              <article
                key={item.id}
                onClick={() => setHighlightedId(item.id)}
                className={`relative bg-white rounded-2xl border p-4 shadow-xs cursor-pointer transition ${
                  isSelected ? 'border-teal-500 ring-2 ring-teal-200' : 'border-teal-100 hover:border-teal-300'
                }`}
              >
                <span className="absolute -left-6 top-4 w-5 h-5 rounded-full sea-gradient text-white text-xs flex items-center justify-center ring-4 ring-[#f7fbfb]">
                  {item.kind === 'JOURNAL' ? (
                    item.journalType === 'AUDIO' ? (
                      <Mic className="w-3 h-3" />
                    ) : item.journalType === 'VIDEO' ? (
                      <Video className="w-3 h-3" />
                    ) : (
                      <FileText className="w-3 h-3" />
                    )
                  ) : item.kind === 'CHECKPOINT' ? (
                    <Flag className="w-3 h-3" />
                  ) : (
                    <MapPin className="w-3 h-3" />
                  )}
                </span>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <Badge variant={item.kind === 'AOI' || item.journalType === 'VIDEO' ? 'sky' : 'teal'}>
                    {item.kind === 'JOURNAL' ? `${item.journalType} JOURNAL` : item.kind}
                  </Badge>
                  <span className="text-slate-400">
                    {new Date(item.timestamp).toLocaleString()}
                  </span>
                </div>

                <h3 className="font-bold text-sm text-slate-900 mt-1.5">{item.title}</h3>
                {item.subtitle && (
                  <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">{item.subtitle}</p>
                )}

                {item.journalType === 'AUDIO' && item.mediaUrl && (
                  <audio
                    controls
                    preload="metadata"
                    src={buildMediaUrl(item.mediaUrl)}
                    className="w-full mt-3"
                  />
                )}

                {item.journalType === 'VIDEO' && item.mediaUrl && (
                  <video
                    controls
                    preload="metadata"
                    src={buildMediaUrl(item.mediaUrl)}
                    className="w-full rounded-xl mt-3 max-h-64 bg-slate-900"
                  />
                )}

                <div className="mt-2 text-xs text-slate-400">
                  GPS: {item.lat.toFixed(4)}, {item.lng.toFixed(4)}
                </div>
              </article>
            );
          })}
        </div>

        <div className="lg:col-span-5 lg:sticky lg:top-24 bg-white rounded-2xl border border-teal-100 p-3 shadow-sm">
          <div className="flex items-center justify-between mb-2 px-1">
            <span className="text-xs font-bold text-slate-800">Route Journal Map</span>
            <span className="text-xs text-teal-700">Click any timeline card to focus pin</span>
          </div>
          <div className="h-[440px] rounded-xl overflow-hidden border border-teal-100">
            <CustomMap
              origin={timeline.origin}
              destination={timeline.destination}
              selectedPolyline={timeline.selectedRoutePolyline}
              days={timeline.days}
              areasOfInterest={timeline.areasOfInterest}
              journalEntries={timeline.entries}
              highlightedId={highlightedId}
            />
          </div>
        </div>
      </div>
    </main>
  );
}
