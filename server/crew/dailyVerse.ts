import { z } from "zod";
import { dailyVerseDate } from "@/lib/dailyVerseDate";
import { CrewError, endpoint, noArgs } from "./shared";
import { BOOK_ABBREVIATIONS, CHINESE_BOOK_NAMES } from "./verseBooks";

const englishResponse = z.object({
  verse: z.object({
    details: z.object({
      reference: z.string().trim().min(1),
      text: z.string().default(""),
    }),
  }),
});
const versePart = z.union([z.string(), z.object({ text: z.string() })]);
const translatedVerse = z.object({
  type: z.literal("verse"),
  number: z.number(),
  content: z.union([z.string(), z.array(z.unknown())]),
});
const translationResponse = z.object({
  chapter: z.object({ content: z.array(z.unknown()).optional() }).optional(),
  content: z.array(z.unknown()).optional(),
});

async function translate(reference: string) {
  const match = /^(.+?)\s+(\d+):(\d+)(?:-(\d+))?$/.exec(reference);
  if (!match) return null;
  const book = BOOK_ABBREVIATIONS[match[1].toLowerCase().trim()];
  if (!Object.hasOwn(CHINESE_BOOK_NAMES, book)) return null;
  const chapter = Number(match[2]);
  const start = Number(match[3]);
  const end = Number(match[4] ?? match[3]);

  const response = await fetch(
    `https://bible.helloao.org/api/cmn_cuv/${book}/${chapter}.json`
  );
  if (!response.ok) return null;
  const parsed = translationResponse.safeParse(await response.json());
  if (!parsed.success) return null;

  const content = parsed.data.chapter?.content ?? parsed.data.content ?? [];
  const verses = [];
  for (const entry of content) {
    const verse = translatedVerse.safeParse(entry);
    if (!verse.success || verse.data.number < start || verse.data.number > end)
      continue;
    const { number, content } = verse.data;
    const text =
      typeof content === "string"
        ? content
        : content
            .map((entry) => {
              const part = versePart.safeParse(entry);
              if (!part.success) return "";
              return typeof part.data === "string" ? part.data : part.data.text;
            })
            .join("");
    verses.push({ number, text });
  }
  const text = verses
    .sort((a, b) => a.number - b.number)
    .map((verse) => verse.text)
    .join(" ")
    .trim();
  if (!text) return null;
  return {
    text,
    reference: `${CHINESE_BOOK_NAMES[book]} ${chapter}:${start === end ? start : `${start}-${end}`}`,
  };
}

async function fetchEnglishVerse() {
  try {
    const response = await fetch(
      "https://beta.ourmanna.com/api/v1/get?format=json&order=daily"
    );
    if (!response.ok) throw new Error("OurManna request failed");
    return englishResponse.parse(await response.json()).verse.details;
  } catch {
    throw new CrewError(502, "Unable to fetch daily verse");
  }
}

export const dailyVerse = {
  get: endpoint(noArgs, ({ DB }) =>
    DB.prepare("SELECT * FROM dailyVerse WHERE date = ?")
      .bind(dailyVerseDate())
      .first()
  ),
  refreshVerse: endpoint(noArgs, async ({ DB }) => {
    const date = dailyVerseDate();
    const english = await fetchEnglishVerse();
    const translation = await translate(english.reference).catch(() => null);
    const { text, reference } = translation ?? english;
    const now = Date.now();
    await DB.batch([
      DB.prepare(
        `
        INSERT INTO dailyVerse (_id, _creationTime, date, text, reference, updatedAt)
        SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM dailyVerse WHERE date > ?)
        ON CONFLICT (date) DO UPDATE SET text = excluded.text, reference = excluded.reference, updatedAt = excluded.updatedAt
      `
      ).bind(crypto.randomUUID(), now, date, text, reference, now, date),
      DB.prepare("DELETE FROM dailyVerse WHERE date < ?").bind(date),
    ]);
    return { success: true, fallback: translation === null };
  }),
};
