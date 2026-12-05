import Link from "next/link";
import { CloseFundButton, ReopenFundButton } from "@/components/group-fund/CloseFundButtons";
import { ContributeButton } from "@/components/group-fund/ContributeButton";
import { ContributionList, type PersonInfo } from "@/components/group-fund/ContributionList";
import { FundSettings } from "@/components/group-fund/FundSettings";
import { GroupFundSetup } from "@/components/group-fund/GroupFundSetup";
import { Avatar } from "@/components/ui/Avatar";
import { BackHeader } from "@/components/ui/BackHeader";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Money } from "@/components/ui/Money";
import { expenseCategoryStyle } from "@/components/ui/colors";
import { getExpenses, getGroupFund, getMembersIncludingRemoved, requireTripMember } from "@/lib/api";
import type { GroupFund, Member } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { formatTimestamp, todayISO, tripPhase } from "@/lib/date";
import { balanceHeadline, closingPreview, effectLabel, isUnused, memberLines } from "@/lib/group-fund";
import { formatMoney } from "@/lib/money/format";
import { isRemoved, memberLabel } from "@/lib/members";
import { canAddExpense, canCreateGroupFund, canManageGroupFund } from "@/lib/permissions";

export default async function GroupFundPage({ params }: PageProps<"/trips/[tripId]/group-fund">) {
  const { tripId } = await params;
  const { trip, me } = await requireTripMember(tripId);
  const [groupFund, members, expenses] = await Promise.all([getGroupFund(tripId), getMembersIncludingRemoved(tripId), getExpenses(tripId)]);

  const base = `/trips/${encodeURIComponent(tripId)}`;
  const back = `${base}/expenses`;
  // Only active Members can hold the fund or put money in (a pending or removed one gets 400 unknown_member).
  const active = members.filter((m) => !m.status || m.status === "active");
  const pickers = active.map((m) => ({ id: m.id, name: m.displayName, color: m.color, avatarUrl: m.avatarUrl }));

  if (!groupFund) {
    return (
      <div className="flex min-h-dvh flex-1 flex-col">
        <BackHeader title="กองกลาง" subtitle={trip.name} href={back} />
        {canCreateGroupFund(me) ? (
          <GroupFundSetup tripId={tripId} members={pickers} meId={me.id} />
        ) : (
          <main className="flex flex-col gap-3 px-5 pt-2 pb-8">
            <div className="flex flex-col items-center gap-2 rounded-tile bg-surface px-5 py-8 text-center">
              <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-chip bg-primary-soft text-primary">
                <Icon name="wallet" size={22} />
              </span>
              <p className="m-0 font-semibold">ยังไม่มีกองกลาง</p>
              <p className="m-0 text-[13px] leading-normal text-ink-muted">ผู้จัดทริปหรือผู้ที่แก้ไขได้เป็นคนตั้งกอง</p>
            </div>
          </main>
        )}
      </div>
    );
  }

  const byId = new Map(members.map((m) => [m.id, m]));
  const people: Record<string, PersonInfo> = Object.fromEntries(
    members.map((m) => [m.id, { name: memberLabel(m), color: m.color, avatarUrl: m.avatarUrl, removed: isRemoved(m) }]),
  );
  const nameOf = (id: string) => {
    const m = byId.get(id);
    return m ? memberLabel(m) : undefined;
  };
  const holderName = nameOf(groupFund.holderId) ?? "คนถือกอง";
  const open = groupFund.status === "open";
  const manager = canManageGroupFund(me, groupFund);
  const lines = memberLines(groupFund, new Set(members.filter(isRemoved).map((m) => m.id)));
  const fundExpenses = expenses.filter((e) => e.fromGroupFund);
  const headline = balanceHeadline(groupFund.balance, holderName);
  const ended = open && manager && tripPhase(todayISO(), trip.startDate, trip.endDate) === "past";
  const unused = isUnused(groupFund);

  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <BackHeader title="กองกลาง" subtitle={trip.name} href={back} />

      <main className="flex flex-col gap-4 px-5 pt-2 pb-8">
        <Card tone="ink" padding="lg" className="gap-1">
          <span className="text-[13px] text-on-ink-muted">
            {headline.negative ? headline.label : open ? "เหลือในกอง" : "ปิดกองแล้ว · เหลือในกอง"}
          </span>
          <Money value={groupFund.balance} className="text-[34px] leading-[1.15] font-semibold" />
          <span className="text-xs text-on-ink-muted">
            ลงแล้ว <Money value={groupFund.contributed} className="font-sans" /> · ใช้ไป <Money value={groupFund.spent} className="font-sans" />
          </span>
          <span className="mt-1 text-xs text-on-ink-muted">
            คนถือกอง {holderName}
            {groupFund.holderId === me.id ? " (คุณ)" : ""}
            {groupFund.targetPerMember ? ` · เก็บคนละ ${formatMoney(groupFund.targetPerMember)}` : ""}
          </span>
          {!open && groupFund.closedAt ? (
            <span className="text-xs text-on-ink-muted">
              ปิดกองเมื่อ {formatTimestamp(groupFund.closedAt, new Date())}
              {groupFund.closedBy && nameOf(groupFund.closedBy) ? ` โดย ${nameOf(groupFund.closedBy)}` : ""}
            </span>
          ) : null}
        </Card>

        {ended ? (
          <p role="status" className="m-0 rounded-tile border border-todo-line bg-todo-soft px-4 py-3 text-sm leading-normal font-semibold text-todo">
            จบทริปแล้ว ปิดกองเพื่อคืนเงินที่เหลือ
          </p>
        ) : null}

        {manager ? <ContributeButton tripId={tripId} members={contributeMembers(pickers, lines)} target={groupFund.targetPerMember} fundOpen={open} /> : null}
        {open && !manager ? (
          <p className="m-0 rounded-icon bg-surface px-4 py-3 text-[13px] leading-normal text-ink-muted">
            {holderName} (คนถือกอง) หรือผู้จัดทริปเป็นคนบันทึกเงินที่ลงกองและปิดกอง
          </p>
        ) : null}

        <section aria-labelledby="fund-people" className="flex flex-col gap-2.5">
          <h2 id="fund-people" className="m-0 font-display text-[17px] font-semibold">
            {open ? "แต่ละคนลงเท่าไร" : "ผลสุดท้ายของแต่ละคน"}
          </h2>
          <ul className="m-0 flex list-none flex-col overflow-hidden rounded-tile bg-surface p-0">
            {lines.map((l) => {
              const m: Member | undefined = byId.get(l.memberId);
              const effect = groupFund.rows.find((r) => r.memberId === l.memberId)?.settlementEffect ?? 0;
              return (
                <li key={l.memberId} className="flex items-center gap-3 border-b border-line-soft p-3.5 last:border-b-0">
                  {m ? <Avatar name={m.displayName} color={m.color} src={m.avatarUrl} /> : <Avatar name="?" color="gray" />}
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="font-semibold">
                      {m ? memberLabel(m) : "สมาชิกที่ออกไปแล้ว"}
                      {l.memberId === me.id ? <span className="font-normal text-ink-muted"> (คุณ)</span> : null}
                      {l.isHolder ? <span className="font-normal text-ink-muted"> · คนถือกอง</span> : null}
                    </span>
                    {open ? (
                      <span className="text-[13px] text-ink-muted">
                        ลงแล้ว <Money value={l.contributed} className="font-sans" />
                        {l.lack === null ? null : l.lack > 0 ? (
                          <>
                            {" "}
                            · <span className="font-semibold text-todo">ยังขาด <Money value={l.lack} className="font-sans" /></span>
                          </>
                        ) : (
                          <> · <span className="font-semibold text-primary">ครบแล้ว</span></>
                        )}
                      </span>
                    ) : (
                      <span className="text-[13px] text-ink-muted">
                        ลงไว้ <Money value={l.contributed} className="font-sans" /> · ส่วนที่ใช้ <Money value={l.share} className="font-sans" />
                      </span>
                    )}
                  </span>
                  {!open ? (
                    <span className={cn("shrink-0 text-sm font-semibold", effect > 0 ? "text-primary" : effect < 0 ? "text-danger" : "text-ink-muted")}>
                      {effectLabel(effect)}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>

        {!open ? <ClosedActions groupFund={groupFund} manager={manager} tripId={tripId} summaryHref={`${base}/summary`} /> : null}

        <section aria-labelledby="fund-contributions" className="flex flex-col gap-2.5">
          <h2 id="fund-contributions" className="m-0 font-display text-[17px] font-semibold">
            เงินที่ลงกอง
          </h2>
          <ContributionList tripId={tripId} contributions={groupFund.contributions} people={people} canDelete={open && manager} />
        </section>

        <section aria-labelledby="fund-expenses" className="flex flex-col gap-2.5">
          <h2 id="fund-expenses" className="m-0 font-display text-[17px] font-semibold">
            ค่าใช้จ่ายที่จ่ายจากกอง
          </h2>
          {fundExpenses.length ? (
            <ul className="m-0 flex list-none flex-col overflow-hidden rounded-tile bg-surface p-0">
              {fundExpenses.map((e) => {
                const style = expenseCategoryStyle[e.category];
                return (
                  <li key={e.id} className="border-b border-line-soft last:border-b-0">
                    <Link
                      href={`${base}/expenses/${encodeURIComponent(e.id)}`}
                      className="flex items-center gap-3 p-3.5 text-ink no-underline hover:bg-surface-alt hover:text-ink"
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "flex size-[42px] shrink-0 items-center justify-center rounded-chip font-display font-semibold",
                          style.abbr.length > 4 ? "text-[11px]" : "text-[13px]",
                          style.tint,
                          style.ink,
                        )}
                      >
                        {style.abbr}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="font-semibold">{e.title}</span>
                        <span className="text-[13px] text-ink-muted">
                          <span className="sr-only">{style.label} · </span>
                          จ่ายจากกองกลาง · หาร {e.shares.length} คน
                        </span>
                      </span>
                      <Money value={e.amount} className="shrink-0 text-base font-semibold" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex flex-col items-start gap-2 rounded-card bg-surface px-4 py-4">
              <p className="m-0 text-sm text-ink-muted">ยังไม่มีค่าใช้จ่ายที่จ่ายจากกองกลาง</p>
              {open && canAddExpense(me) ? (
                <p className="m-0 text-xs leading-normal text-ink-muted">ตอนเพิ่มค่าใช้จ่าย เลือก “กองกลาง” ใต้ “จ่ายโดย”</p>
              ) : null}
            </div>
          )}
          {open && canAddExpense(me) ? (
            <ButtonLink href={`${base}/expenses/new`} variant="secondary" block icon={<Icon name="receipt" size={18} />}>
              เพิ่มค่าใช้จ่าย
            </ButtonLink>
          ) : null}
        </section>

        {open && manager ? (
          <CloseFundButton tripId={tripId} lines={closingPreview(groupFund, nameOf)} summaryHref={`${base}/summary`} />
        ) : null}

        {manager ? (
          <FundSettings
            tripId={tripId}
            members={pickers}
            holderId={groupFund.holderId}
            holderName={holderName}
            target={groupFund.targetPerMember}
            open={open}
            unused={unused}
          />
        ) : null}
      </main>
    </div>
  );
}

function contributeMembers(pickers: { id: string; name: string; color: Member["color"]; avatarUrl?: string }[], lines: ReturnType<typeof memberLines>) {
  const lack = new Map(lines.map((l) => [l.memberId, l.lack]));
  return pickers.map((p) => ({ ...p, lack: lack.get(p.id) ?? null }));
}

/** Closed: where the transfers are, and whether it can be opened again. */
function ClosedActions({ groupFund, manager, tripId, summaryHref }: { groupFund: GroupFund; manager: boolean; tripId: string; summaryHref: string }) {
  return (
    <section aria-label="หลังปิดกอง" className="flex flex-col gap-2.5">
      <p className="m-0 rounded-icon bg-primary-soft px-4 py-3 text-[13px] leading-normal text-primary-ink">
        ผลนี้รวมอยู่ใน “ใครต้องโอนให้ใคร” ที่หน้าสรุปแล้ว
      </p>
      <ButtonLink href={summaryHref} size="lg" block icon={<Icon name="summary" size={18} />}>
        ดูหน้าสรุป
      </ButtonLink>
      {manager ? (
        groupFund.canReopen ? (
          <ReopenFundButton tripId={tripId} />
        ) : (
          <p className="m-0 text-center text-xs leading-normal text-ink-muted">
            เปิดกองอีกครั้งไม่ได้แล้ว เพราะมีการแจ้งโอนหลังปิดกอง หรือคนถือกองออกจากทริปแล้ว
          </p>
        )
      ) : null}
    </section>
  );
}
