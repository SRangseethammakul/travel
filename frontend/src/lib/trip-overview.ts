/**
 * "ภาพรวมทริป": the whole trip as day → night → day … (pure).
 * Built only from data the trip already has: City Legs, dated stays, Transit Plan Items.
 */
import type { ColorKey, Place, PlanItem, TransitPlanItem, Trip } from "@/lib/api/types";
import { daysBetween, tripDayDate, type ISODate } from "@/lib/date";
import { formatDuration } from "@/lib/labels";
import { itemsByDay, legCity, nightsLodging, tripDayCount } from "@/lib/plan";

export type OverviewNight =
  | { kind: "stay"; place: Place; continued: boolean } // continued = same stay as the previous night
  | { kind: "missing" };

export interface OverviewDay {
  /** 1-based. */
  day: number;
  date: ISODate;
  /** City Leg of the day; with no leg, the city of that night's stay; else null. */
  city: string | null;
  /** Previous day's city when it differs ("Tokyo → Kyoto"). */
  fromCity: string | null;
  /** Transits leaving this day, in departAt order. */
  transits: TransitPlanItem[];
  /** Null only on the last trip day (no night to sleep). */
  night: OverviewNight | null;
}

export function tripOverview(
  trip: Pick<Trip, "startDate" | "endDate" | "legs">,
  places: readonly Place[],
  plan: readonly PlanItem[],
): OverviewDay[] {
  const nights = nightsLodging(places, trip);
  const byDay = itemsByDay(plan, trip);
  const out: OverviewDay[] = [];
  for (let day = 1; day <= tripDayCount(trip); day++) {
    const lodging = nights[day - 1];
    const prev = nights[day - 2]?.place;
    const night: OverviewNight | null = !lodging
      ? null
      : lodging.place
        ? { kind: "stay", place: lodging.place, continued: prev?.id === lodging.place.id }
        : { kind: "missing" };
    const city = legCity(trip.legs, day) ?? (lodging?.place?.city || null);
    const before = out[day - 2]?.city ?? null;
    out.push({
      day,
      date: tripDayDate(trip.startDate, day),
      city,
      fromCity: before && city && before !== city ? before : null,
      transits: (byDay[day - 1] ?? [])
        .filter((i): i is TransitPlanItem => i.kind === "transit")
        .sort((a, b) => a.departAt.localeCompare(b.departAt)),
      night,
    });
  }
  return out;
}

export interface OverviewSummary {
  nights: number;
  booked: number;
  missing: number;
}

/** "นอน N คืน · มีที่พักแล้ว M คืน · ขาด K คืน". */
export function overviewSummary(days: readonly OverviewDay[]): OverviewSummary {
  const nights = days.filter((d) => d.night);
  const missing = nights.filter((d) => d.night?.kind === "missing").length;
  return { nights: nights.length, booked: nights.length - missing, missing };
}

const toMinutes = (at: string) => {
  const [h, m] = at.slice(11, 16).split(":").map(Number);
  return daysBetween("1970-01-01", at.slice(0, 10)) * 1440 + h * 60 + m;
};

export interface TransitLine {
  depart: string;
  arrive: string;
  /** Days later than departure it lands (0 = same day). */
  plusDays: number;
  /** "BKK → HND"; codes when set, else the typed text. */
  route: string;
  /** "6 ชม. 55 นาที"; null when neither entered nor computable. */
  duration: string | null;
}

/** One transit line of a day card. Duration: the entered one, else arrival − departure (local times). */
export function transitLine(t: TransitPlanItem): TransitLine {
  const minutes = t.durationMinutes ?? toMinutes(t.arriveAt) - toMinutes(t.departAt);
  return {
    depart: t.departAt.slice(11, 16),
    arrive: t.arriveAt.slice(11, 16),
    plusDays: Math.max(0, daysBetween(t.departAt.slice(0, 10), t.arriveAt.slice(0, 10))),
    route: `${t.fromCode || t.fromText} → ${t.toCode || t.toText}`,
    duration: minutes > 0 ? formatDuration(minutes) : null,
  };
}

const CITY_COLORS: readonly ColorKey[] = ["blue", "purple", "orange", "teal", "slate"];

/** A stable colour per city, in order of first appearance (cycles after five). */
export function cityColors(days: readonly OverviewDay[]): Map<string, ColorKey> {
  const map = new Map<string, ColorKey>();
  for (const d of days) {
    if (d.city && !map.has(d.city)) map.set(d.city, CITY_COLORS[map.size % CITY_COLORS.length]);
  }
  return map;
}
