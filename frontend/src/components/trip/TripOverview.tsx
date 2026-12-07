import Link from "next/link";
import { solidBg } from "@/components/ui/colors";
import { Icon, transitModeIcon } from "@/components/ui/Icon";
import type { ColorKey } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { formatDayMonth, formatWeekdayDay } from "@/lib/date";
import { transitModeLabel } from "@/lib/labels";
import { cityColors, overviewSummary, transitLine, type OverviewDay } from "@/lib/trip-overview";

/** City name colour on a white card (same hues as the day pill). */
const cityText: Record<ColorKey, string> = {
  teal: "text-primary",
  blue: "text-type-interest",
  orange: "text-type-food",
  purple: "text-type-transit",
  slate: "text-type-stay",
  gray: "text-ink-muted",
  ink: "text-ink",
};

/** Day card → night line → day card …: the whole trip on one screen. */
export function TripOverview({ days, base }: { days: readonly OverviewDay[]; base: string }) {
  const colors = cityColors(days);
  const sum = overviewSummary(days);
  return (
    <main className="flex flex-col gap-3 px-5 pt-1 pb-8">
      {sum.nights ? (
        <p className="m-0 flex justify-between gap-3 px-0.5 text-[13px] text-ink-muted">
          <span>
            นอน {sum.nights} คืน · มีที่พักแล้ว {sum.booked} คืน
          </span>
          {sum.missing ? <span className="font-semibold text-danger">ขาด {sum.missing} คืน</span> : null}
        </p>
      ) : null}
      <ol className="m-0 flex list-none flex-col p-0">
        {days.map((d) => (
          <DayRow key={d.day} d={d} color={d.city ? (colors.get(d.city) ?? "gray") : "gray"} base={base} />
        ))}
      </ol>
    </main>
  );
}

function DayRow({ d, color, base }: { d: OverviewDay; color: ColorKey; base: string }) {
  const [weekday, dayOfMonth] = formatWeekdayDay(d.date).split(" ");
  return (
    <li className="flex flex-col">
      <div className="grid grid-cols-[52px_minmax(0,1fr)] gap-2.5">
        <div className={cn("flex h-[52px] flex-col items-center justify-center rounded-chip text-surface", solidBg[color])}>
          <span aria-hidden="true" className="text-[11px] leading-none">
            {weekday}
          </span>
          <span aria-hidden="true" className="font-display text-[17px] leading-tight font-bold">
            {dayOfMonth}
          </span>
          <span className="sr-only">{formatDayMonth(d.date)}</span>
        </div>
        <div className="flex min-w-0 flex-col justify-center gap-0.5 rounded-tile bg-surface px-3 py-2">
          <h2 className="m-0 flex min-w-0 items-baseline gap-1.5 font-display text-[15px] leading-snug font-semibold">
            <span className="min-w-0 truncate">
              {d.fromCity ? (
                <>
                  {d.fromCity}
                  <span aria-hidden="true"> → </span>
                  <span className="sr-only"> ไป </span>
                </>
              ) : null}
              {d.city ? <span className={cityText[color]}>{d.city}</span> : <span className="font-sans font-normal text-ink-muted">ยังไม่ระบุเมือง</span>}
            </span>
            <span className="shrink-0 font-sans text-xs font-normal text-ink-muted">วัน {d.day}</span>
          </h2>
          {d.transits.length ? (
            d.transits.map((t) => {
              const line = transitLine(t);
              return (
                <p key={t.id} className="m-0 flex min-w-0 items-center gap-1.5 text-xs text-ink-subtle">
                  <Icon name={transitModeIcon[t.mode]} size={14} className="shrink-0 text-type-transit" />
                  <span className="sr-only">{transitModeLabel[t.mode]}</span>
                  <span className="min-w-0 truncate">
                    <span className="font-medium text-ink tabular-nums">
                      {line.depart}–{line.arrive}
                      {line.plusDays ? <sup className="ml-px text-[10px] font-semibold text-todo">+{line.plusDays}</sup> : null}
                    </span>{" "}
                    {line.route}
                    {line.duration ? ` · ${line.duration}` : ""}
                  </span>
                </p>
              );
            })
          ) : (
            <p className="m-0 text-[13px] text-ink-muted">เที่ยวในเมือง</p>
          )}
        </div>
      </div>
      {d.night ? (
        <div className="grid grid-cols-[52px_minmax(0,1fr)] items-center gap-2.5">
          <span aria-hidden="true" className="h-full min-h-[30px] w-0.5 justify-self-center bg-line-strong" />
          <Night night={d.night} base={base} />
        </div>
      ) : null}
    </li>
  );
}

function Night({ night, base }: { night: NonNullable<OverviewDay["night"]>; base: string }) {
  if (night.kind === "missing") {
    return (
      <p className="my-1 flex items-center gap-1.5 rounded-[10px] border-[1.5px] border-dashed border-danger-line bg-danger-soft px-2.5 py-1 text-[13px] font-semibold text-danger-ink">
        <Icon name="bed" size={16} className="shrink-0" />
        ยังไม่มีที่นอน
      </p>
    );
  }
  return (
    <Link
      href={`${base}/places/${encodeURIComponent(night.place.id)}`}
      // 44px tap target that overlaps the (non-interactive) cards above and below; the line itself stays 30px.
      className={cn(
        "relative z-10 -my-[7px] flex min-h-11 min-w-0 items-center gap-1 px-2.5 text-[13px] no-underline",
        night.continued ? "text-ink-muted hover:text-ink" : "font-semibold text-ink hover:text-primary",
      )}
    >
      <Icon name="bed" size={16} className="shrink-0 text-type-stay" />
      <span className="min-w-0 truncate">{night.place.name}</span>
      {night.continued ? <span className="shrink-0">(ต่อ)</span> : null}
    </Link>
  );
}
