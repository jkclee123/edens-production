import { useEffect, useRef, useState } from "react";
import { useCrewDailyVerse, useQuery } from "@/lib/data";
import { dailyVerseDate, timeUntilNextDailyVerse } from "@/lib/dailyVerseDate";
import type { Queries } from "@/lib/types/data";

function VerseDivider({
  verse,
}: {
  verse: Queries["dailyVerse.get"] | undefined;
}) {
  return (
    <div className="space-y-3">
      {verse?.text && (
        <div className="animate-fade-in">
          <blockquote className="text-sm text-text-muted italic leading-relaxed">
            {verse.text}
            <span className="inline-block text-xs text-text-secondary ml-2 mt-1 font-medium">
              - {verse.reference}
            </span>
          </blockquote>
        </div>
      )}
      <div className="h-px bg-gradient-to-r from-accent via-accent/50 to-transparent" />
    </div>
  );
}

function GuestVerseDivider() {
  const verse = useQuery("dailyVerse.get");
  return <VerseDivider verse={verse} />;
}

function CrewVerseDivider() {
  const [date, setDate] = useState(() => dailyVerseDate());
  const attemptedDate = useRef<string | undefined>(undefined);
  const { verse, refresh } = useCrewDailyVerse(date);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function updateDate() {
      const now = new Date();
      setDate(dailyVerseDate(now));
      clearTimeout(timer);
      timer = setTimeout(updateDate, timeUntilNextDailyVerse(now));
    }
    updateDate();
    document.addEventListener("visibilitychange", updateDate);
    window.addEventListener("focus", updateDate);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", updateDate);
      window.removeEventListener("focus", updateDate);
    };
  }, []);

  useEffect(() => {
    if (verse !== null || attemptedDate.current === date) return;
    attemptedDate.current = date;
    void refresh(date).catch((error) => {
      console.error("Failed to refresh daily verse:", error);
    });
  }, [date, refresh, verse]);

  return <VerseDivider verse={verse} />;
}

export function DailyVerseDivider({ guest = false }: { guest?: boolean }) {
  return guest ? <GuestVerseDivider /> : <CrewVerseDivider />;
}
