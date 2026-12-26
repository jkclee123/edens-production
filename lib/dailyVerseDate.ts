export function dailyVerseDate(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export function timeUntilNextDailyVerse(now: Date) {
  const midnight = new Date(now);
  midnight.setUTCHours(24, 0, 0, 0);
  return midnight.getTime() - now.getTime();
}
