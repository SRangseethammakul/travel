import Link from "next/link";
import { BalanceList } from "@/components/summary/BalanceList";
import { TabPageHeader } from "@/components/trip/TabPageHeader";
import { Avatar } from "@/components/ui/Avatar";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Money } from "@/components/ui/Money";
import { expenseCategoryStyle } from "@/components/ui/colors";
import { getExpenses, getGroupFund, getMembersIncludingRemoved, getSettlements, getTripBalances, requireTripMember } from "@/lib/api";
import { cn } from "@/lib/cn";
import { categoryTotals, CONFIRM_WAITING_FIRST, confirmWaitingFirst, shareBreakdown, suggestedRow, transferRows, type TransferStatus } from "@/lib/expenses";
import { currentMembers, memberLabel, memberOrPlaceholder } from "@/lib/members";
import { formatMoney } from "@/lib/money/format";

// "waiting" has no button: the remainder can be reported only after the open report is confirmed.
const statusStyle: Record<Exclude<TransferStatus, "waiting">, { label: string; className: string }> = {
  confirmed: { label: "เคลียร์แล้ว", className: "border-primary bg-primary-soft text-primary hover:text-primary-hover" },
  sent: { label: "รอยืนยัน", className: "border-todo-line bg-todo-soft text-todo hover:text-todo" },
  pending: { label: "โอนเงิน", className: "border-primary bg-primary text-surface hover:bg-primary-hover hover:text-surface" },
};

export default async function SummaryPage({ params }: PageProps<"/trips/[tripId]/summary">) {
  const { tripId } = await params;
  const { trip, me } = await requireTripMember(tripId);
  const [expenses, settlements, balances, memberList, groupFund] = await Promise.all([
    getExpenses(tripId),
    getSettlements(tripId),
    getTripBalances(tripId),
    getMembersIncludingRemoved(tripId),
    getGroupFund(tripId),
  ]);

  const base = `/trips/${encodeURIComponent(tripId)}`;
  const categories = categoryTotals(expenses);
  // A viewer's balances hold only their own row, so names come from the Member list. The list includes
  // removed Members: a confirmed Settlement can still name one. Counts use only current Members.
  const members = new Map(memberList.map((m) => [m.id, m]));
  const currentCount = currentMembers(memberList).length;
  // A closed Group Fund is already inside Outstanding: each person's part of it is shown in their row.
  const fundEffects = new Map(groupFund?.status === "closed" ? groupFund.rows.map((r) => [r.memberId, r.settlementEffect]) : []);
  const transfers = transferRows(
    memberList.map((m) => m.id),
    settlements,
    balances.transfers.map(suggestedRow),
  );

  return (
    <>
      <TabPageHeader caption={trip.name} title="สรุปค่าใช้จ่าย" />

      <main className="flex flex-col gap-4 px-5 pb-6">
        <Card className="gap-3">
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-ink-muted">ยอดรวมทั้งทริป</span>
            <Money value={balances.total} className="text-2xl font-semibold" />
          </div>
          {categories.length ? (
            <>
              <div
                role="img"
                aria-label={`สัดส่วน: ${categories.map((c) => `${expenseCategoryStyle[c.category].label} ${c.percent}%`).join(", ")}`}
                className="flex h-3 gap-0.5 overflow-hidden rounded-full"
              >
                {categories.map((c) => (
                  <div key={c.category} className={expenseCategoryStyle[c.category].bar} style={{ flexGrow: c.amount, flexBasis: 0 }} />
                ))}
              </div>
              <ul className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-1.5 p-0 text-[13px]">
                {categories.map((c) => (
                  <li key={c.category} className="flex items-center gap-1.5">
                    <span aria-hidden="true" className={cn("size-2 rounded-[2px]", expenseCategoryStyle[c.category].bar)} />
                    {expenseCategoryStyle[c.category].label} <Money value={c.amount} className="font-sans" />
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="m-0 text-[13px] text-ink-muted">ยังไม่มีค่าใช้จ่ายในทริปนี้</p>
          )}
          {groupFund?.status === "open" ? (
            <Link
              href={`${base}/group-fund`}
              className="flex min-h-11 items-center justify-between gap-2 rounded-chip bg-bg px-3 py-2 text-[13px] leading-normal font-semibold text-ink no-underline hover:text-ink"
            >
              <span>
                {groupFund.balance < 0 ? "กองกลางติดลบ " : "กองกลางยังเหลือ "}
                <Money value={Math.abs(groupFund.balance)} className="font-sans" /> ยังไม่รวมในยอดนี้
              </span>
              <Icon name="chevronRight" size={16} className="shrink-0 text-ink-muted" />
            </Link>
          ) : null}
        </Card>

        <section aria-labelledby="people-title" className="flex flex-col gap-2.5">
          <h2 id="people-title" className="m-0 font-display text-[17px] font-semibold">
            แต่ละคน
          </h2>
          {/* Keyed by the Current Member so switching User re-opens on the new "คุณ". */}
          <BalanceList
            key={me.id}
            initialOpen={me.id}
            solo={currentCount <= 1}
            rows={balances.rows.map((r) => ({
              id: r.member.id,
              name: memberLabel(members.get(r.member.id) ?? r.member),
              color: r.member.color,
              avatarUrl: r.member.avatarUrl,
              isMe: r.member.id === me.id,
              paid: r.paid,
              share: r.share,
              net: r.net,
              outstanding: r.outstanding,
              lines: shareBreakdown(r.member.id, expenses),
              ...(fundEffects.has(r.member.id) ? { fundEffect: fundEffects.get(r.member.id) } : {}),
            }))}
          />
        </section>

        <Card className="gap-1">
          <h2 className="m-0 mb-1 font-display text-[17px] font-semibold">ใครต้องโอนให้ใคร</h2>
          <p className="m-0 mb-1.5 text-[13px] text-ink-muted">คำนวณให้โอนน้อยครั้งที่สุด</p>
          {confirmWaitingFirst(transfers) ? (
            <p role="status" className="m-0 mb-1.5 rounded-chip bg-todo-soft px-3 py-2 text-[13px] leading-normal text-todo">
              {CONFIRM_WAITING_FIRST}
            </p>
          ) : null}
          {transfers.map((t) => {
            const from = memberOrPlaceholder(members, t.fromId);
            const to = memberOrPlaceholder(members, t.toId);
            const fromName = memberLabel(from);
            const toName = memberLabel(to);
            const s = t.status === "waiting" ? null : statusStyle[t.status];
            return (
              <div key={t.key} className="flex items-center gap-2.5 border-t border-line-soft py-2.5">
                <Avatar name={from.displayName} color={from.color} src={from.avatarUrl} size="sm" />
                <Icon name="arrowRight" size={18} className="shrink-0 text-ink-muted" />
                <Avatar name={to.displayName} color={to.color} src={to.avatarUrl} size="sm" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-semibold">
                    {fromName} → {toName}
                  </span>
                  <Money value={t.amount} className="text-[15px] font-semibold" />
                  {!s ? (
                    <span className="text-xs text-ink-muted">ส่วนที่เหลือ · แจ้งโอนได้หลัง {toName} ยืนยันยอดที่รออยู่</span>
                  ) : null}
                </span>
                {s ? (
                  <Link
                    href={`${base}/summary/settle?from=${encodeURIComponent(t.fromId)}&to=${encodeURIComponent(t.toId)}`}
                    aria-label={`${s.label}: ${fromName} โอนให้ ${toName} ${formatMoney(t.amount)}`}
                    className={cn(
                      "relative flex min-h-10 shrink-0 items-center rounded-chip border px-3 text-[13px] font-semibold no-underline before:absolute before:inset-x-0 before:-inset-y-0.5 before:content-['']",
                      s.className,
                    )}
                  >
                    {s.label}
                  </Link>
                ) : null}
              </div>
            );
          })}
          {!transfers.length ? (
            <div className="flex flex-col items-start gap-2 border-t border-line-soft py-3">
              <p className="m-0 text-[13px] leading-normal text-ink-muted">
                {currentCount <= 1
                  ? "ตอนนี้ในทริปมีแค่คุณคนเดียว เลยยังไม่มีใครต้องโอนให้ใคร เพิ่มเพื่อนร่วมทริปแล้วหารค่าใช้จ่ายกัน ระบบจะคำนวณยอดโอนให้"
                  : !expenses.length
                    ? "ยังไม่มียอดที่ต้องโอน"
                    : me.role === "viewer"
                      ? "คุณไม่มียอดที่ต้องโอนหรือรอรับ"
                      : "ทุกคนเคลียร์ครบแล้ว ไม่มีใครต้องโอน"}
              </p>
              {currentCount <= 1 ? (
                <Link
                  href={`${base}/members`}
                  className="flex min-h-11 items-center rounded-chip border border-primary bg-primary px-3.5 text-sm font-semibold text-surface no-underline hover:bg-primary-hover hover:text-surface"
                >
                  เพิ่มเพื่อนร่วมทริป
                </Link>
              ) : null}
            </div>
          ) : null}
        </Card>
      </main>
    </>
  );
}
