import { createFileRoute } from "@tanstack/react-router";

import { useState, useCallback } from "react";
import { useQuery } from "@/lib/data";
import { Id } from "@/lib/types/data";
import {
  CrewPageLoading,
  Loading,
  useInitialPageLoading,
} from "@/components/Loading";
import { InventoryToolbar } from "@/components/inventory/InventoryToolbar";
import { InventoryTable } from "@/components/inventory/InventoryTable";

function InventoryPage() {
  const [search, setSearch] = useState("");
  const [locationFilter, setLocationFilter] = useState<
    "all" | "none" | Id<"locations">
  >("all");

  // Search is already debounced by InventoryToolbar
  const handleSearchChange = useCallback((value: string) => {
    setSearch(value);
  }, []);

  // Fetch locations for the toolbar and table
  const locations = useQuery("locations.list");

  // Fetch inventory items with filters (includes per-user location ordering)
  const inventory = useQuery("inventory.list", {
    search: search || undefined,
    locationId: locationFilter,
  });

  const isInitialLoad = useInitialPageLoading(
    locations === undefined || inventory === undefined
  );

  if (isInitialLoad) {
    return <CrewPageLoading />;
  }

  return (
    <div className="space-y-6">
      <InventoryToolbar
        search={search}
        onSearchChange={handleSearchChange}
        locationFilter={locationFilter}
        onLocationFilterChange={setLocationFilter}
        locations={locations ?? []}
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
          hideQty={true}
        />
      )}
    </div>
  );
}

export const Route = createFileRoute("/_crew/inventory")({
  component: InventoryPage,
});
