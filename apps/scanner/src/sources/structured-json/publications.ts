import { parse, type HTMLElement } from "node-html-parser";

export interface StructuredJsonPublication {
  codPromo: string;
  title: string | null;
  startDate: string | null;
  endDate: string | null;
  digitalGridUrl: string;
}

const START_DATE_ATTRIBUTES = [
  "data-start-date",
  "data-valid-from",
  "data-inizio",
  "data-data-inizio",
] as const;
const END_DATE_ATTRIBUTES = [
  "data-end-date",
  "data-valid-to",
  "data-fine",
  "data-data-fine",
] as const;

const MONTHS: Readonly<Record<string, number>> = {
  gennaio: 1,
  febbraio: 2,
  marzo: 3,
  aprile: 4,
  maggio: 5,
  giugno: 6,
  luglio: 7,
  agosto: 8,
  settembre: 9,
  ottobre: 10,
  novembre: 11,
  dicembre: 12,
};

interface ItalianDate {
  day: number;
  month: number;
  year: number | null;
}

function isoDate(parts: ItalianDate, fallbackYear: number): string | null {
  const year = parts.year ?? fallbackYear;
  const date = new Date(Date.UTC(year, parts.month - 1, parts.day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== parts.month - 1 ||
    date.getUTCDate() !== parts.day
  ) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

function normalizedText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Parse common Italian publication ranges without guessing a year across boundaries. */
export function parseItalianValidity(
  text: string,
  referenceDate = new Date(),
): { startDate: string | null; endDate: string | null } {
  const normalized = normalizedText(text);
  const range = /\bdal\s+(\d{1,2})(?:\s+([a-z]+))?\s+al\s+(\d{1,2})(?:\s+([a-z]+))?(?:\s+(\d{4}))?\b/.exec(normalized);
  if (range) {
    const startMonthName = range[2] ?? range[4];
    const endMonthName = range[4] ?? range[2];
    const startMonth = startMonthName ? MONTHS[startMonthName] : undefined;
    const endMonth = endMonthName ? MONTHS[endMonthName] : undefined;
    if (!startMonth || !endMonth || !range[1] || !range[3]) {
      return { startDate: null, endDate: null };
    }
    const explicitYear = range[5] ? Number(range[5]) : null;
    let startYear = explicitYear ?? referenceDate.getUTCFullYear();
    let endYear = startYear + (endMonth < startMonth ? 1 : 0);
    const approximateEnd = Date.UTC(endYear, endMonth - 1, Number(range[3]));
    const approximateStart = Date.UTC(startYear, startMonth - 1, Number(range[1]));
    if (!explicitYear && approximateEnd < referenceDate.getTime() - 180 * 86_400_000) {
      startYear += 1;
      endYear += 1;
    } else if (!explicitYear && approximateStart > referenceDate.getTime() + 180 * 86_400_000) {
      startYear -= 1;
      endYear -= 1;
    }
    return {
      startDate: isoDate({ day: Number(range[1]), month: startMonth, year: explicitYear }, startYear),
      endDate: isoDate({ day: Number(range[3]), month: endMonth, year: explicitYear }, endYear),
    };
  }

  const endOnly = /\bfino\s+al\s+(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?\b/.exec(normalized);
  const month = endOnly?.[2] ? MONTHS[endOnly[2]] : undefined;
  if (endOnly?.[1] && month) {
    const explicitYear = endOnly[3] ? Number(endOnly[3]) : null;
    let year = explicitYear ?? referenceDate.getUTCFullYear();
    const approximate = Date.UTC(year, month - 1, Number(endOnly[1]));
    if (!explicitYear && approximate < referenceDate.getTime() - 180 * 86_400_000) year += 1;
    if (!explicitYear && approximate > referenceDate.getTime() + 180 * 86_400_000) year -= 1;
    return {
      startDate: null,
      endDate: isoDate({ day: Number(endOnly[1]), month, year: explicitYear }, year),
    };
  }
  return { startDate: null, endDate: null };
}

function firstAttribute(
  element: HTMLElement,
  names: readonly string[],
): string | null {
  for (const name of names) {
    const value = element.getAttribute(name)?.trim();
    if (value) return value;
  }
  return null;
}

function digitalGridHref(element: HTMLElement): string | null {
  const ownHref = element.getAttribute("href");
  if (ownHref?.includes("volantino-digitale.")) return ownHref;
  return (
    element
      .querySelector('a[href*="volantino-digitale."]')
      ?.getAttribute("href") ?? null
  );
}

/** Extract only publication facts and links; the HTML itself is not retained. */
export function parsePublications(
  html: string,
  publicationPageUrl: string | URL,
): StructuredJsonPublication[] {
  const document = parse(html);
  const publications: StructuredJsonPublication[] = [];

  for (const element of document.querySelectorAll("[data-cod-promo]")) {
    const codPromo = element.getAttribute("data-cod-promo")?.trim();
    const href = digitalGridHref(element);
    if (!codPromo || !href) continue;

    const times = element
      .querySelectorAll("time[datetime]")
      .map((time) => time.getAttribute("datetime")?.trim() ?? "")
      .filter((value) => value.length > 0);
    const title =
      firstAttribute(element, ["data-title"]) ??
      element.querySelector("h1, h2, h3")?.textContent.trim() ??
      null;

    const italianValidity = parseItalianValidity(element.textContent);
    publications.push({
      codPromo,
      title: title || null,
      startDate:
        firstAttribute(element, START_DATE_ATTRIBUTES) ?? times[0] ?? italianValidity.startDate,
      endDate:
        firstAttribute(element, END_DATE_ATTRIBUTES) ?? times[1] ?? italianValidity.endDate,
      digitalGridUrl: new URL(href, publicationPageUrl).toString(),
    });
  }

  return publications;
}
