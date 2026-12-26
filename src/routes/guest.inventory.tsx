import { createFileRoute } from "@tanstack/react-router";
import GuestLayout from "@/src/views/GuestLayout";

import { useState, useCallback } from "react";
import { useQuery } from "@/lib/data";
import { Id } from "@/lib/types/data";
import { Loading } from "@/components/Loading";
import { InventoryToolbar } from "@/components/inventory/InventoryToolbar";
import { InventoryTable } from "@/components/inventory/InventoryTable";
import { DailyVerseDivider } from "@/components/ui";
function GuestInventoryPage() {
  const [search, setSearch] = useState("");
  const [locationFilter, setLocationFilter] = useState<
    "all" | "none" | Id<"locations">
  >("all");

  const handleSearchChange = useCallback(
    (value: string) => setSearch(value),
    []
  );

  const locations = useQuery("locations.list", { guest: true });
  const inventory = useQuery("inventory.list", {
    search: search || undefined,
    locationId: locationFilter,
    guest: true,
  });

  const isInitialLoad =
    locations === undefined || (inventory === undefined && search === "");

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl md:text-3xl font-bold text-foreground font-display tracking-tight">
          庫存
        </h1>
      </div>
      <DailyVerseDivider guest />

      {isInitialLoad ? (
        <Loading message="載入庫存..." />
      ) : (
        <>
          <InventoryToolbar
            search={search}
            onSearchChange={handleSearchChange}
            locationFilter={locationFilter}
            onLocationFilterChange={setLocationFilter}
            locations={locations ?? []}
            hideActions={true}
          />
          {inventory === undefined ? (
            <div className="flex justify-center py-12">
              <Loading message="更新搜尋結果..." />
            </div>
          ) : (
            <InventoryTable
              groups={inventory.groups}
              locations={locations ?? []}
              totalCount={inventory.totalCount}
              readOnly={true}
              hideQty={true}
            />
          )}
        </>
      )}
    </div>
  );
}

export const Route = createFileRoute("/guest/inventory")({
  component: () => (
    <GuestLayout>
      <GuestInventoryPage />
    </GuestLayout>
  ),
});
