import { createFileRoute } from "@tanstack/react-router";

import { useQuery } from "@/lib/data";
import { Loading } from "@/components/Loading";
import { ErrorState } from "@/components/ErrorState";
import { DraggableLocationList } from "@/components/locationOrder";
import { DailyVerseDivider } from "@/components/ui";

function LocationOrderSettingsPage() {
  const locationsWithOrders = useQuery("locationOrders.listWithOrders", {});

  if (locationsWithOrders === undefined) {
    return <Loading message="載入位置排序..." />;
  }

  if (locationsWithOrders === null) {
    return <ErrorState message="你個嘢壞左呀！" />;
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="space-y-2">
        <h1 className="text-2xl md:text-3xl font-bold text-foreground font-display tracking-tight">
          位置排序
        </h1>
      </div>
      <DailyVerseDivider />

      {/* Main content */}
      <DraggableLocationList locations={locationsWithOrders} />
    </div>
  );
}

export const Route = createFileRoute("/_crew/settings/location-order")({
  component: LocationOrderSettingsPage,
});
