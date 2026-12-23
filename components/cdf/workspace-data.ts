import type { Data, DataDelta } from "@/lib/cdf/types";

export type Snapshot = { data: Data; revision: number; canEdit: boolean };

export type SnapshotResponse =
  Snapshot | { revision: number; canEdit: boolean; delta: DataDelta };

export function resolveSnapshot(
  known: Snapshot | null,
  response: SnapshotResponse
): Snapshot {
  if ("data" in response) return response;
  if (!known) throw new Error("CDF delta requires a base snapshot");

  const { revision, canEdit, delta } = response;
  const previous = known.data;
  let data = previous;
  function applyTable<Table extends keyof Data>(table: Table) {
    const updates = delta[table];
    if (!updates?.length) return;
    if (data === previous) data = { ...data };
    const rows = data[table].slice();
    for (const { position, value } of updates) rows[position] = value;
    data[table] = rows as Data[Table];
  }
  (Object.keys(delta) as (keyof Data)[]).forEach(applyTable);
  return { revision, canEdit, data };
}
