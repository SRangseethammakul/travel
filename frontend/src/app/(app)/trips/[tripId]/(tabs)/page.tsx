import Link from "next/link";
import { LinkPending } from "@/components/ui/LinkPending";
import type { ReactNode } from "react";
import { LodgingNights, StayWarnings } from "@/components/plan/LodgingNights";
import { AddToTripMenu } from "@/components/trip/AddToTripMenu";
import { CopyInviteButton } from "@/components/trip/CopyInviteButton";
import { Avatar } from "@/components/ui/Avatar";
import { Card, CardHeader } from "@/components/ui/Card";
import { DayStrip } from "@/components/trip/DayStrip";
import { Icon, transitModeIcon, type IconName } from "@/components/ui/Icon";
import { IconLink } from "@/components/ui/IconButton";
import { Money } from "@/components/ui/Money";
import {
  getActivity,
  getChecklist,
  getCurrentUser,
  getInvite,
  getMembers,
  getPlaces,
  getPlanItems,
  getDocuments,
  getTripBalances,
  requireTripMember,
} from "@/lib/api";
import type { ChecklistItem, Member, Place, PlanItem, TransitPlanItem, Trip } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { formatCountdown, formatDateRange, formatDayMonth, formatTripLength, formatWeekdayDay, todayISO, tripDayDate, tripPhase } from "@/lib/date";
import { countDue } from "@/lib/checklist";
import { unreadCount } from "@/lib/expenses";
import { memberRoleLine, transitModeLabel } from "@/lib/labels";
import { canAddExpense, canEditPlan, canEditPlanEntry, canEditTripStructure } from "@/lib/permissions";
import { dayCardCaption, itemDay, itemsByDay, nightsLodging, resolveDay, tripChecks } from "@/lib/plan";

export default async function TripPage({ params }: PageProps<"/trips/[tripId]">) {
  const { tripId } = await params;
  const { trip, me } = await requireTripMember(tripId);
  const [user, members, places, balances, plan, checklist, activity, invite, documents] = await Promise.all([
    getCurrentUser(),
    getMembers(tripId),
    getPlaces(tripId),
    getTripBalances(tripId),
    getPlanItems(tripId),
    getChecklist(tripId),
    getActivity(tripId),
    getInvite(tripId),
    getDocuments(tripId),
  ]);
  const base = `/trips/${encodeURIComponent(tripId)}`;
  const today = todayISO();
  const unread = unreadCount(activity, user.id, me.id);
  const days = itemsByDay(plan, trip);
  const currentDay = resolveDay(undefined, trip, today);
  const nights = nightsLodging(places, trip);
  const phase = tripPhase(today, trip.startDate, trip.endDate);

  return (
    <>
      <header className="flex items-center justify-between px-5 pt-5 pb-3">
        <Link href="/trips" className="-ml-1 flex min-h-11 items-center gap-1.5 px-1 text-[15px] font-semibold text-ink no-underline hover:text-ink-subtle">
          <Icon name="back" size={18} />
          ทริปของฉัน
        </Link>
        <div className="flex gap-2">
          {canEditTripStructure(me) ? <IconLink href={`${base}/edit`} icon="edit" label="แก้ไขทริป" /> : null}
          <IconLink
            href={`${base}/activity`}
            icon="bell"
            label={unread ? `ความเคลื่อนไหว ยังไม่อ่าน ${unread} รายการ` : "ความเคลื่อนไหว"}
            badge={unread}
          />
          <AddToTripMenu
            entries={[
              ...(canEditPlan(me)
                ? [
                    { href: `${base}/places/new`, icon: "place" as const, label: "สถานที่", hint: "ที่เที่ยว ที่กิน" },
                    { href: `${base}/places/new?type=stay`, icon: "home" as const, label: "ที่พัก", hint: "โรงแรม รีสอร์ท พร้อมวันเช็คอิน-เช็คเอาท์" },
                    { href: `${base}/plan/transit/new`, icon: "train" as const, label: "ตั๋วเดินทาง", hint: "เครื่องบิน รถไฟ เรือ รถทัวร์" },
                  ]
                : []),
              ...(canAddExpense(me) ? [{ href: `${base}/expenses/new`, icon: "receipt" as const, label: "ค่าใช้จ่าย", hint: "จดรายจ่ายและหารเงิน" }] : []),
            ]}
          />
        </div>
      </header>

      <main className="flex flex-col gap-4 px-5 pb-6">
        <Card tone="ink" padding="lg" className="gap-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-[13px] text-on-ink-muted">{trip.destination}</span>
              <h1 className="m-0 font-display text-[26px] leading-[1.25] font-semibold">{trip.name}</h1>
              <span className="text-sm text-on-ink-soft">
                {formatDateRange(trip.startDate, trip.endDate)} · {formatTripLength(trip.startDate, trip.endDate)}
              </span>
            </div>
            <span
              className={cn(
                "shrink-0 rounded-full px-2.5 py-1.5 text-[13px] font-semibold",
                phase === "past" ? "bg-ink-divider text-on-ink-soft" : "bg-primary-highlight text-primary-ink-strong",
              )}
            >
              {formatCountdown(today, trip.startDate, trip.endDate)}
            </span>
          </div>
          <dl className="m-0 grid grid-cols-[repeat(3,minmax(min-content,1fr))] gap-2 border-t border-ink-divider pt-3.5">
            <Stat value={String(members.length)} label="สมาชิก" />
            <Stat value={String(places.length)} label="สถานที่" />
            <Stat value={<Money value={balances.total} />} label="ใช้ไปแล้ว" />
          </dl>
        </Card>

        <Card className="gap-3">
          <CardHeader
            title={`สมาชิก (${members.length})`}
            action={
              <Link
                href={`${base}/members`}
                className="flex min-h-11 items-center gap-1.5 rounded-chip bg-primary-soft px-3.5 text-sm font-semibold text-primary-ink no-underline hover:bg-primary-highlight hover:text-primary-ink has-[[data-link-pending]]:opacity-60"
              >
                <Icon name="addMember" size={16} />
                จัดการสมาชิก
                <LinkPending />
              </Link>
            }
          />
          <ul className="m-0 flex list-none flex-col p-0">
            {members.map((m) => (
              <li key={m.id} className="flex min-h-12 items-center gap-3 py-1">
                <Avatar name={m.displayName} color={m.color} src={m.avatarUrl} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">{m.displayName}</span>
                  <span className="text-[13px] text-ink-muted">{memberRoleLine(m, m.id === me.id)}</span>
                </div>
              </li>
            ))}
          </ul>
          {invite ? <CopyInviteButton path={`/join/${encodeURIComponent(invite.token)}`} /> : null}
        </Card>

        {nights.length ? <LodgingNights nights={nights} base={base} day={currentDay} /> : null}
        <Link
          href={`${base}/overview`}
          className="-mt-2 flex min-h-11 items-center gap-1.5 self-start px-1 text-sm font-semibold no-underline has-[[data-link-pending]]:opacity-60"
        >
          <Icon name="route" size={16} />
          ดูภาพรวมทริปรายวัน
          <LinkPending />
        </Link>
        <StayWarnings warnings={tripChecks(places, plan, trip)} />

        <TravelDetails trip={trip} me={me} plan={plan} places={places} spent={balances.total} base={base} />

        <ChecklistCard href={`${base}/checklist`} items={checklist} meId={me.id} today={today} />

        {/* Self-designed: the mockup has no entry for trip documents (SPEC open item). */}
        <Link href={`${base}/documents`} className="flex min-h-14 items-center gap-3 rounded-card bg-surface px-4 py-3 text-ink no-underline hover:bg-surface-alt hover:text-ink">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-chip bg-primary-soft text-primary">
            <Icon name="doc" size={20} />
          </span>
          <span className="flex flex-1 justify-between gap-2">
            <span className="font-semibold">เอกสารของทริป</span>
            <span className="text-[13px] text-ink-muted">{documents.length ? `${documents.length} ไฟล์` : "ยังไม่มีไฟล์"}</span>
          </span>
          <Icon name="chevronRight" size={18} className="text-ink-muted" />
        </Link>

        <section className="flex flex-col gap-2.5" aria-labelledby="daily-plan">
          <div className="flex items-center justify-between">
            <h2 id="daily-plan" className="m-0 font-display text-[17px] font-semibold">
              แผนรายวัน
            </h2>
            <Link href={`${base}/plan`} className="flex min-h-11 items-center text-sm font-semibold no-underline">
              เปิดแผนรายวัน
            </Link>
          </div>
          <DayStrip long={days.length > 4}>
            {days.map((items, i) => {
              const day = i + 1;
              const on = day === currentDay;
              return (
                <li key={day} className={cn(days.length > 4 && "w-[calc((100%-24px)/4)] shrink-0")}>
                  <Link
                    href={`${base}/plan?day=${day}`}
                    aria-current={on && phase === "ongoing" ? "date" : undefined}
                    aria-label={`วัน ${day} ${formatWeekdayDay(tripDayDate(trip.startDate, day))} ${dayCardCaption(items, day, days.length)}`}
                    className={cn(
                      "flex flex-col gap-0.5 rounded-2xl px-2.5 py-3 no-underline transition-colors",
                      on ? "bg-ink text-surface hover:text-surface" : "bg-surface text-ink hover:bg-surface-alt hover:text-ink",
                    )}
                  >
                    <span className={cn("text-xs", on ? "text-on-ink-muted" : "text-ink-muted")}>
                      {formatWeekdayDay(tripDayDate(trip.startDate, day))}
                    </span>
                    <span className="font-display text-[15px] font-semibold">วัน {day}</span>
                    <span className={cn("truncate text-xs", on ? "text-on-ink-soft" : "text-ink-muted")}>
                      {dayCardCaption(items, day, days.length)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </DayStrip>
        </section>
      </main>
    </>
  );
}

function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="flex flex-col-reverse gap-0.5">
      <dt className="text-xs text-on-ink-muted">{label}</dt>
      <dd className="m-0 font-display text-xl font-semibold">{value}</dd>
    </div>
  );
}

const rowIcon: Record<"plane" | "home" | "clock", { icon: IconName; className: string }> = {
  plane: { icon: "plane", className: "bg-interest-soft text-type-interest" },
  home: { icon: "home", className: "bg-primary-soft text-primary" },
  clock: { icon: "clock", className: "bg-todo-soft text-type-food" },
};

/** "รายละเอียดการเดินทาง": every Transit (by departure) and every place to stay, meeting point, budget. Rows without data are left out. */
function TravelDetails({ trip, me, plan, places, spent, base }: { trip: Trip; me: Member; plan: PlanItem[]; places: Place[]; spent: number; base: string }) {
  const transits = plan.filter((i): i is TransitPlanItem => i.kind === "transit").sort((a, b) => a.departAt.localeCompare(b.departAt));
  // Stays with dates are shown as "ที่พักแต่ละคืน"; only undated ones stay here.
  const stays = places.filter((p) => p.type === "stay" && !p.stay && plan.some((i) => i.kind === "place" && i.placeId === p.id));

  const rows: { key: string; icon: IconName; tone: keyof typeof rowIcon; label: string; text: string; href?: string }[] = [];
  for (const t of transits) {
    const route = `${t.fromCode ?? t.fromText} → ${t.toCode ?? t.toText}`;
    const depart = `${formatDayMonth(t.departAt.slice(0, 10))} ${t.departAt.slice(11, 16)}`;
    const arrive = `${formatDayMonth(t.arriveAt.slice(0, 10))} ${t.arriveAt.slice(11, 16)}`;
    // Whoever may edit it opens the edit form; everyone else lands on its departure day in the planner.
    const href = canEditPlanEntry(me, t)
      ? `${base}/plan/transit/${encodeURIComponent(t.id)}/edit`
      : `${base}/plan?day=${Math.max(1, itemDay(t, trip))}`;
    rows.push({ key: t.id, icon: transitModeIcon[t.mode], tone: "plane", label: transitModeLabel[t.mode], text: `${route} · ${depart} ถึง ${arrive}`, href });
  }
  for (const stay of stays) {
    rows.push({ key: stay.id, icon: "home", tone: "home", label: "ที่พัก", text: [stay.name, stay.note].filter(Boolean).join(" · "), href: `${base}/places/${encodeURIComponent(stay.id)}` });
  }
  if (trip.meetingPoint) rows.push({ key: "meeting", icon: "clock", tone: "clock", label: "นัดพบ", text: trip.meetingPoint });
  if (!rows.length && trip.budget === null) return null;

  const percent = trip.budget ? Math.round((spent * 100) / trip.budget) : 0;
  return (
    <Card className="gap-1">
      <CardHeader title="รายละเอียดการเดินทาง" className="mb-1 min-h-11" />
      {rows.map((r) => {
        const content = (
          <>
            <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-[10px]", rowIcon[r.tone].className)}>
              <Icon name={r.icon} size={18} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-[13px] text-ink-muted">{r.label}</span>
              <span className="font-medium">{r.text}</span>
            </div>
            {r.href ? <Icon name="chevronRight" size={16} className="shrink-0 self-center text-ink-subtle" /> : null}
          </>
        );
        const rowClass = "flex min-h-11 gap-3 border-b border-line-soft py-2.5";
        return r.href ? (
          <Link key={r.key} href={r.href} className={cn(rowClass, "text-ink no-underline hover:text-ink")}>
            {content}
          </Link>
        ) : (
          <div key={r.key} className={rowClass}>
            {content}
          </div>
        );
      })}
      {trip.budget !== null ? (
        <div className="flex flex-col gap-2 pt-3 pb-1">
          <div className="flex justify-between text-sm">
            <span className="text-ink-muted">งบประมาณรวม</span>
            <span className="font-semibold">
              <Money value={spent} className="font-sans" /> / <Money value={trip.budget} className="font-sans" />
            </span>
          </div>
          <div role="img" aria-label={`ใช้งบไปแล้ว ${percent} เปอร์เซ็นต์`} className="h-2 overflow-hidden rounded-full bg-line">
            <div
              className={cn("h-full rounded-full", percent > 100 ? "bg-danger" : "bg-primary")}
              style={{ width: `${Math.min(percent, 100)}%` }}
            />
          </div>
        </div>
      ) : null}
    </Card>
  );
}

/** Checklist summary card: group progress (bar) + my personal progress. */
function ChecklistCard({ href, items, meId, today }: { href: string; items: ChecklistItem[]; meId: string; today: string }) {
  const group = items.filter((i) => i.scope === "group");
  const mine = items.filter((i) => i.scope === "personal" && i.ownerId === meId);
  const done = (list: ChecklistItem[]) => list.filter((i) => i.done).length;
  const groupPct = group.length ? Math.round((done(group) * 100) / group.length) : 0;
  const due = countDue([...group, ...mine], today);
  const caption = [
    group.length ? `กลุ่ม ${done(group)}/${group.length}` : null,
    mine.length ? `ของฉัน ${done(mine)}/${mine.length}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Link href={href} className="flex items-center gap-3 rounded-card bg-surface px-4 py-3.5 text-ink no-underline hover:bg-surface-alt hover:text-ink">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-chip bg-primary-soft text-primary">
        <Icon name="checklist" size={20} />
      </span>
      <span className="flex flex-1 flex-col gap-1.5">
        <span className="flex justify-between gap-2">
          <span className="font-semibold">เช็คลิสต์</span>
          <span className="text-[13px] text-ink-muted">{caption || "ยังไม่มีรายการ"}</span>
        </span>
        <span
          role="img"
          aria-label={`เช็คลิสต์กลุ่มเสร็จ ${done(group)} จาก ${group.length}`}
          className="block h-1.5 overflow-hidden rounded-full bg-line"
        >
          <span className="block h-full bg-primary" style={{ width: `${groupPct}%` }} />
        </span>
        {due.overdue || due.today ? (
          <span className="flex gap-1.5 text-xs font-semibold">
            {due.overdue ? <span className="text-danger">เลยกำหนด {due.overdue}</span> : null}
            {due.overdue && due.today ? (
              <span aria-hidden="true" className="text-ink-muted">
                ·
              </span>
            ) : null}
            {due.today ? <span className="text-todo">วันนี้ {due.today}</span> : null}
          </span>
        ) : null}
      </span>
      <Icon name="chevronRight" size={18} className="text-ink-muted" />
    </Link>
  );
}
