import { describe, expect, it } from "vitest";
import type { Member } from "@/lib/api/types";
import { currentMembers, memberLabel, memberOrPlaceholder, nameOf, UNKNOWN_MEMBER_NAME } from "./members";

const m = (id: string, status?: Member["status"]): Member => ({
  id,
  tripId: "t",
  userId: null,
  displayName: `ชื่อ ${id}`,
  role: "editor",
  color: "teal",
  ...(status ? { status } : {}),
});

describe("members", () => {
  it("labels a removed Member with their real name and ออกแล้ว", () => {
    expect(memberLabel(m("a"))).toBe("ชื่อ a");
    expect(memberLabel(m("a", "active"))).toBe("ชื่อ a");
    expect(memberLabel(m("e", "removed"))).toBe("ชื่อ e (ออกแล้ว)");
  });

  it("keeps removed Members out of current lists", () => {
    expect(currentMembers([m("a"), m("e", "removed"), m("p", "pending")]).map((x) => x.id)).toEqual(["a", "p"]);
  });

  it("never throws or returns undefined for an unknown id", () => {
    const byId = new Map([["a", m("a")]]);
    expect(nameOf(byId, "a")).toBe("ชื่อ a");
    expect(nameOf(byId, "zzz")).toBe(UNKNOWN_MEMBER_NAME);
    expect(memberOrPlaceholder(byId, "zzz").displayName).toBe(UNKNOWN_MEMBER_NAME);
  });
});
