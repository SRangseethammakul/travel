import { describe, expect, it } from "vitest";
import type { Place, PlanItem, TransitPlanItem, Trip } from "@/lib/api/types";
import { cityColors, overviewSummary, transitLine, tripOverview } from "./trip-overview";

const stay = (id: string, name: string, city: string, checkIn: string, checkOut: string): Place => ({
  id,
  tripId: "jp",
  name,
  type: "stay",
  city,
  area: null,
  tagIds: [],
  note: "",
  stay: { checkIn, checkOut },
  createdBy: "act",
  photos: [],
});

const transit = (id: string, mode: TransitPlanItem["mode"], from: string, to: string, departAt: string, arriveAt: string, codes = false): TransitPlanItem => ({
  kind: "transit",
  id,
  tripId: "jp",
  mode,
  fromText: from,
  toText: to,
  ...(codes ? { fromCode: from, toCode: to } : {}),
  departAt,
  arriveAt,
  docIds: [],
  createdBy: "act",
});

const japan: Pick<Trip, "startDate" | "endDate" | "legs"> = {
  startDate: "2027-03-22",
  endDate: "2027-03-28",
  legs: [
    { city: "Tokyo", from: 1, to: 3 },
    { city: "Kyoto", from: 4, to: 5 },
    { city: "Osaka", from: 6, to: 7 },
  ],
};
const stays = [
  stay("gracery", "Hotel Gracery Shinjuku", "Tokyo", "2027-03-22", "2027-03-24"),
  stay("asakusa", "Asakusa View Hotel", "Tokyo", "2027-03-24", "2027-03-25"),
  stay("kinoe", "Ryokan Kinoe", "Kyoto", "2027-03-25", "2027-03-27"),
];
// Out of order on purpose: each day lists its transits by departure time.
const plan: PlanItem[] = [
  transit("kix-bkk", "plane", "KIX", "BKK", "2027-03-28T17:45", "2027-03-28T22:15", true),
  transit("tyo-kyo", "train", "Tokyo", "Kyoto", "2027-03-25T10:03", "2027-03-25T12:18"),
  transit("bkk-hnd", "plane", "BKK", "HND", "2027-03-22T00:05", "2027-03-22T08:00", true),
  transit("kyo-osa", "train", "Kyoto", "Osaka", "2027-03-27T11:00", "2027-03-27T11:29"),
];

/** One readable line per day, so the test reads like the page. */
const show = (days: ReturnType<typeof tripOverview>) =>
  days.map((d) => {
    const night = !d.night ? "-" : d.night.kind === "missing" ? "ยังไม่มีที่นอน" : `${d.night.place.name}${d.night.continued ? " (ต่อ)" : ""}`;
    return `${d.day} ${d.date} ${d.fromCity ? `${d.fromCity} → ` : ""}${d.city ?? "?"} [${d.transits.map((t) => t.id).join(",")}] ${night}`;
  });

describe("tripOverview", () => {
  it("chains the 7-day Japan trip: city, transit and where we sleep each night", () => {
    expect(show(tripOverview(japan, stays, plan))).toEqual([
      "1 2027-03-22 Tokyo [bkk-hnd] Hotel Gracery Shinjuku",
      "2 2027-03-23 Tokyo [] Hotel Gracery Shinjuku (ต่อ)",
      "3 2027-03-24 Tokyo [] Asakusa View Hotel",
      "4 2027-03-25 Tokyo → Kyoto [tyo-kyo] Ryokan Kinoe",
      "5 2027-03-26 Kyoto [] Ryokan Kinoe (ต่อ)",
      "6 2027-03-27 Kyoto → Osaka [kyo-osa] ยังไม่มีที่นอน",
      "7 2027-03-28 Osaka [kix-bkk] -",
    ]);
  });

  it("counts nights booked and missing", () => {
    expect(overviewSummary(tripOverview(japan, stays, plan))).toEqual({ nights: 6, booked: 5, missing: 1 });
  });

  it("falls back to the night's stay city when there are no legs, else no city", () => {
    const days = tripOverview({ ...japan, legs: undefined }, stays, plan);
    expect(show(days)).toEqual([
      "1 2027-03-22 Tokyo [bkk-hnd] Hotel Gracery Shinjuku",
      "2 2027-03-23 Tokyo [] Hotel Gracery Shinjuku (ต่อ)",
      "3 2027-03-24 Tokyo [] Asakusa View Hotel",
      "4 2027-03-25 Tokyo → Kyoto [tyo-kyo] Ryokan Kinoe",
      "5 2027-03-26 Kyoto [] Ryokan Kinoe (ต่อ)",
      "6 2027-03-27 ? [kyo-osa] ยังไม่มีที่นอน",
      "7 2027-03-28 ? [kix-bkk] -",
    ]);
  });

  it("reads every night as missing when there is no stay, and only the last day has no night", () => {
    const days = tripOverview({ startDate: "2027-01-01", endDate: "2027-01-03" }, [], []);
    expect(days.map((d) => d.night)).toEqual([{ kind: "missing" }, { kind: "missing" }, null]);
    expect(days.map((d) => d.city)).toEqual([null, null, null]);
    expect(overviewSummary(days)).toEqual({ nights: 2, booked: 0, missing: 2 });
  });

  it("gives a one-day trip no night at all", () => {
    const days = tripOverview({ startDate: "2027-01-01", endDate: "2027-01-01" }, stays, plan);
    expect(days).toHaveLength(1);
    expect(days[0].night).toBeNull();
    expect(overviewSummary(days)).toEqual({ nights: 0, booked: 0, missing: 0 });
  });
});

describe("transitLine", () => {
  it("shows codes and the computed duration", () => {
    expect(transitLine(plan[2] as TransitPlanItem)).toEqual({ depart: "00:05", arrive: "08:00", plusDays: 0, route: "BKK → HND", duration: "7 ชม. 55 นาที" });
  });

  it("prefers the entered duration (time zones) and falls back to the typed text", () => {
    const t = { ...(plan[1] as TransitPlanItem), durationMinutes: 135 };
    expect(transitLine(t)).toMatchObject({ depart: "10:03", arrive: "12:18", route: "Tokyo → Kyoto", duration: "2 ชม. 15 นาที" });
    expect(transitLine({ ...(plan[0] as TransitPlanItem), durationMinutes: 330 }).duration).toBe("5 ชม. 30 นาที");
  });

  it("marks an overnight arrival and computes across midnight", () => {
    const red = transit("red", "plane", "BKK", "NRT", "2027-03-21T22:30", "2027-03-22T06:40", true);
    expect(transitLine(red)).toMatchObject({ depart: "22:30", arrive: "06:40", plusDays: 1, duration: "8 ชม. 10 นาที" });
  });

  it("has no duration when it can't tell", () => {
    expect(transitLine(transit("x", "car", "A", "B", "2027-03-22T10:00", "2027-03-22T10:00")).duration).toBeNull();
  });
});

describe("cityColors", () => {
  it("gives each city one colour in order of first appearance", () => {
    const colors = cityColors(tripOverview(japan, stays, plan));
    expect([...colors]).toEqual([
      ["Tokyo", "blue"],
      ["Kyoto", "purple"],
      ["Osaka", "orange"],
    ]);
  });
});
