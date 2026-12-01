import { TimelineView } from '@/components/timeline-view';

export default async function TripTimelinePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TimelineView tripId={id} />;
}
