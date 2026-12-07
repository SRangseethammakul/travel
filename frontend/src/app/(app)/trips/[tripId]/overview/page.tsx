import { TripOverview } from "@/components/trip/TripOverview";
import { BackHeader } from "@/components/ui/BackHeader";
import { getPlaces, getPlanItems, requireTripMember } from "@/lib/api";
import { formatDateRange } from "@/lib/date";
import { tripOverview } from "@/lib/trip-overview";

export default async function TripOverviewPage({ params }: PageProps<"/trips/[tripId]/overview">) {
  const { tripId } = await params;
  const { trip } = await requireTripMember(tripId);
  const [places, plan] = await Promise.all([getPlaces(tripId), getPlanItems(tripId)]);
  const base = `/trips/${encodeURIComponent(tripId)}`;

  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <BackHeader title="ภาพรวมทริป" subtitle={`${trip.name} · ${formatDateRange(trip.startDate, trip.endDate)}`} href={base} />
      <TripOverview days={tripOverview(trip, places, plan)} base={base} />
    </div>
  );
}
