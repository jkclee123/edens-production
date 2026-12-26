import { createFileRoute } from "@tanstack/react-router";

import { useQuery } from "@/lib/data";
import { CrewPageLoading } from "@/components/Loading";
import { ErrorState } from "@/components/ErrorState";
import { DraggableLocationList } from "@/components/locationOrder";

function LocationOrderSettingsPage() {
  const locationsWithOrders = useQuery("locationOrders.listWithOrders", {});

  if (locationsWithOrders === undefined) {
    return <CrewPageLoading />;
  }

  if (locationsWithOrders === null) {
    return <ErrorState message="你個嘢壞左呀！" />;
  }

  return <DraggableLocationList locations={locationsWithOrders} />;
}

export const Route = createFileRoute("/_crew/settings/location-order")({
  component: LocationOrderSettingsPage,
});
