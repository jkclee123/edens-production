import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// 07:00 Hong Kong time (UTC+8, no DST) == 23:00 UTC the previous day.
crons.daily(
  "send todo reminders",
  { hourUTC: 23, minuteUTC: 0 },
  internal.todos.sendReminders
);

// Hong Kong is UTC+8. The weekday is the same locally and in UTC for both reminders.
crons.cron(
  "send weekday CDF reminders",
  "30 11 * * 1-5",
  internal.cdfPushDelivery.sendReminders
);
crons.cron(
  "send weekend CDF reminders",
  "30 7 * * 0,6",
  internal.cdfPushDelivery.sendReminders
);

export default crons;
