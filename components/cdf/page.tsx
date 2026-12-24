"use client";

import { AttendancePage, HoursPage } from "./attendance-hours";
import { ProfilesPage } from "./profiles";
import { SchedulePage } from "./schedule";
import { useCdfWorkspace, type CdfSection } from "./workspace";

export function CdfPage({
  section,
  personId,
}: {
  section: CdfSection;
  personId?: string;
}) {
  const workspace = useCdfWorkspace();
  if (section === "attendance") {
    return <AttendancePage key={workspace.linkedAttendanceDate} {...workspace} />;
  }
  if (section === "schedule") return <SchedulePage {...workspace} />;
  if (section === "hours") return <HoursPage {...workspace} />;
  return (
    <ProfilesPage
      {...workspace}
      key={section}
      kind={section}
      personId={personId}
    />
  );
}
