import { describe, expect, it } from "vitest";
import type { PlacePlanItem, PlanItem, TransitPlanItem } from "@/lib/api/types";
import { planReorder } from "./plan-reorder";

const DATE = "2026-12-12";
let seq = 0;
const place = (time: string | null, id = `p${++seq}`): PlacePlanItem => ({ kind: "place", id, tripId: "t", day: 1, time, placeId: `pl-${id}`, note: "", createdBy: "act" });
const transit = (depart: string, arrive: string, id = `x${++seq}`, arriveDate = DATE): TransitPlanItem => ({
  kind: "transit",
  id,
  tripId: "t",
  mode: "train",
  fromText: "A",
  toText: "B",
  departAt: `${DATE}T${depart}`,
  arriveAt: `${arriveDate}T${arrive}`,
  docIds: [],
  createdBy: "act",
});

/** Mirrors the backend's sortPlanItems for one day: time (untimed last), then insertion order. */
function sortDay(items: { item: PlanItem; created: number }[]): PlanItem[] {
  const key = (i: PlanItem) => (i.kind === "transit" ? i.departAt.slice(11, 16) : (i.time ?? "99:99"));
  return [...items].sort((a, b) => key(a.item).localeCompare(key(b.item)) || a.created - b.created).map((x) => x.item);
}

/** Applies the result and re-sorts like the server; the moved item must sit at `to`. */
function landsAt(items: PlanItem[], from: number, to: number): number {
  const r = planReorder(items, from, to);
  if (r.kind !== "ok") throw new Error(r.reason);
  const withTimes = items.map((item, created) => ({ item: item.id === r.itemId && item.kind === "place" ? { ...item, time: r.newTime } : item, created }));
  return sortDay(withTimes).findIndex((i) => i.id === r.itemId);
}

describe("planReorder", () => {
  it("retimes to the midpoint between the new neighbours, rounded to 5 minutes", () => {
    const items = [place("09:00"), place("10:00"), place("14:00")];
    expect(planReorder(items, 2, 1)).toEqual({ kind: "ok", itemId: items[2].id, oldTime: "14:00", newTime: "09:30", staleHopIds: [] });
    expect(landsAt(items, 2, 1)).toBe(1);
    const odd = [place("09:00"), place("09:20"), place("12:00")];
    expect(planReorder(odd, 2, 1)).toMatchObject({ newTime: "09:10" });
  });

  it("keeps the time when it already fits the new slot", () => {
    const a = place("10:00");
    const b = place("10:00");
    // Same time: insertion order decides, so moving b above a needs a new time.
    expect(planReorder([a, b], 1, 0)).toMatchObject({ kind: "ok", newTime: "09:00" });
    expect(planReorder([a, b, place("11:00")], 0, 0)).toMatchObject({ kind: "ok", newTime: "10:00", oldTime: "10:00" });
  });

  it("only prev: an hour after the last timed item, capped at 23:55", () => {
    const items = [place("09:00"), place("10:00"), place("20:00")];
    expect(planReorder(items, 0, 2)).toMatchObject({ kind: "ok", newTime: "21:00" });
    expect(landsAt(items, 0, 2)).toBe(2);
    expect(planReorder([place("09:00"), place("23:30")], 0, 1)).toMatchObject({ newTime: "23:55" });
    expect(planReorder([place("09:00"), place("23:55")], 0, 1)).toMatchObject({ kind: "blocked" });
  });

  it("only next: an hour before the first item, floored at 00:00", () => {
    const items = [place("09:00"), place("12:00")];
    expect(planReorder(items, 1, 0)).toMatchObject({ kind: "ok", newTime: "08:00" });
    expect(planReorder([place("00:30"), place("12:00")], 1, 0)).toMatchObject({ newTime: "00:00" });
    expect(planReorder([place("00:00"), place("12:00")], 1, 0)).toMatchObject({ kind: "blocked" });
  });

  it("blocks when no 5-minute slot lies strictly between the neighbours", () => {
    const items = [place("10:00"), place("10:05"), place("12:00")];
    expect(planReorder(items, 2, 1)).toEqual({ kind: "blocked", reason: "ไม่มีช่วงเวลาว่างระหว่าง 10:00 กับ 10:05 แก้เวลาเองในเมนู ⋯" });
    expect(planReorder([place("10:00"), place("10:10"), place("12:00")], 2, 1)).toMatchObject({ newTime: "10:05" });
  });

  it("blocks a day with no times at all", () => {
    expect(planReorder([place(null), place(null)], 1, 0)).toEqual({ kind: "blocked", reason: "ใส่เวลาก่อนจึงจะเรียงลำดับได้" });
  });

  it("gives an untimed item a time so it sorts into place", () => {
    const items = [place("09:00"), place("11:00"), place(null)];
    expect(planReorder(items, 2, 1)).toMatchObject({ kind: "ok", oldTime: null, newTime: "10:00" });
    expect(landsAt(items, 2, 1)).toBe(1);
    // Dropped just above the other untimed items: timed, so it sorts before them.
    const tail = [place("09:00"), place(null), place(null)];
    expect(planReorder(tail, 2, 1)).toMatchObject({ kind: "ok", newTime: "10:00" });
    expect(landsAt(tail, 2, 1)).toBe(1);
  });

  it("blocks a drop below an untimed item (untimed always sorts last)", () => {
    const items = [place("09:00"), place("10:00"), place(null), place(null)];
    expect(planReorder(items, 0, 3)).toMatchObject({ kind: "blocked" });
  });

  it("uses a Transit's arrival as the bound after it, its departure as the bound before it", () => {
    const t = transit("09:00", "11:00");
    const items = [t, place("12:00"), place("15:00")];
    // Between the train and 12:00: after 11:00 arrival.
    expect(planReorder(items, 2, 1)).toMatchObject({ kind: "ok", newTime: "11:30" });
    expect(landsAt(items, 2, 1)).toBe(1);
    // Above the train: before its 09:00 departure.
    expect(planReorder(items, 2, 0)).toMatchObject({ kind: "ok", newTime: "08:00" });
    expect(landsAt(items, 2, 0)).toBe(0);
  });

  it("uses an overnight Transit's departure as the bound after it", () => {
    const night = transit("21:00", "06:00", "night", "2026-12-13");
    const items = [place("09:00"), night];
    expect(planReorder(items, 0, 1)).toMatchObject({ kind: "ok", newTime: "22:00" });
  });

  it("never moves a Transit", () => {
    const items = [transit("09:00", "10:00"), place("12:00")];
    expect(planReorder(items, 0, 1).kind).toBe("blocked");
  });

  it("every drop slot of a mixed day either lands exactly or is blocked", () => {
    const items: PlanItem[] = [transit("08:00", "09:00"), place("09:30"), place("12:00"), place("12:00"), transit("15:00", "16:10"), place("18:00"), place(null)];
    for (let from = 0; from < items.length; from++) {
      if (items[from].kind !== "place") continue;
      for (let to = 0; to < items.length; to++) {
        const r = planReorder(items, from, to);
        if (r.kind === "ok") expect(landsAt(items, from, to), `${from}→${to}`).toBe(to);
      }
    }
  });

  describe("staleHopIds", () => {
    const walk = { mode: "walk", minutes: 20, note: "ข้ามสะพานอาซึมะ" } as const;
    const hopped = (time: string, id: string): PlacePlanItem => ({ ...place(time, id), travelToNext: { mode: "train", minutes: 10 } });

    it("Tokyo day 2: Shabu dragged above Skytree makes Sensoji's walk to Skytree stale", () => {
      const sensoji = { ...place("09:00", "sensoji"), travelToNext: walk };
      const items = [sensoji, place("11:30", "skytree"), place("18:00", "shabu")];
      expect(planReorder(items, 2, 1)).toEqual({ kind: "ok", itemId: "shabu", oldTime: "18:00", newTime: "10:15", staleHopIds: ["sensoji"] });
    });

    it("lists the item before the old slot, the moved item and the item before the new slot", () => {
      const items = [hopped("09:00", "a"), hopped("10:00", "b"), hopped("11:00", "c"), hopped("12:00", "d"), hopped("13:00", "e")];
      // b moves between d and e: a's next was b (now c), b's next was c (now e), d's next was e (now b).
      expect(planReorder(items, 1, 3)).toMatchObject({ kind: "ok", staleHopIds: ["a", "b", "d"] });
    });

    it("a move to the top: the moved item and the item that was before it", () => {
      const items = [hopped("09:00", "a"), hopped("10:00", "b"), hopped("11:00", "c")];
      expect(planReorder(items, 2, 0)).toMatchObject({ kind: "ok", newTime: "08:00", staleHopIds: ["b", "c"] });
    });

    it("a move to the end: the last item's hop counts as stale since it has no next any more", () => {
      const items = [hopped("09:00", "a"), hopped("10:00", "b"), place("11:00", "c")];
      // a's next was b (now c), b's next was c (now none); c had no Hop.
      expect(planReorder(items, 1, 2)).toMatchObject({ kind: "ok", newTime: "12:00", staleHopIds: ["a", "b"] });
    });

    it("only items that have a Hop are listed, without duplicates", () => {
      const items = [hopped("09:00", "a"), place("10:00", "b"), place("11:00", "c")];
      // Swapping neighbours: a is before the old slot and before the new one at the same time.
      expect(planReorder(items, 2, 1)).toMatchObject({ kind: "ok", staleHopIds: ["a"] });
    });

    it("a no-op drop leaves every Hop alone", () => {
      const items = [hopped("09:00", "a"), hopped("10:00", "b"), hopped("11:00", "c")];
      expect(planReorder(items, 1, 1)).toMatchObject({ kind: "ok", newTime: "10:00", staleHopIds: [] });
    });
  });
});
