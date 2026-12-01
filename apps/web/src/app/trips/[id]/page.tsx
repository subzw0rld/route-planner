import { TripPlannerView } from '@/components/trip-planner-view';

export default async function TripDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TripPlannerView tripId={id} />;
}
