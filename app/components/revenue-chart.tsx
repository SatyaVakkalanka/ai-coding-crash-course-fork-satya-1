import type { ChartUnit } from "~/services/analyticsService";
import { cn, formatRevenue } from "~/lib/utils";

type Bar = { start: string; revenue: number };

const UNIT_TEXT: Record<ChartUnit, { title: string; column: string }> = {
  day: { title: "Daily", column: "Day" },
  week: { title: "Weekly", column: "Week starting" },
  month: { title: "Monthly", column: "Month" },
};

/** Always UTC, matching how the service groups sales. */
function formatBarDate(start: string, unit: ChartUnit, withYear: boolean) {
  return new Date(start).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: unit === "month" ? undefined : "numeric",
    year: withYear || unit === "month" ? "numeric" : undefined,
  });
}

/** The smallest 1, 2 or 5 × 10ⁿ dollars that fits the tallest bar. */
function getAxisMax(cents: number) {
  const magnitude = 10 ** Math.floor(Math.log10(cents / 100)) * 100;
  const step = [1, 2, 5, 10].find((n) => n * magnitude >= cents) ?? 10;
  return step * magnitude;
}

/**
 * Revenue bars, plus the same values as a table. Expects at least one bar with
 * revenue; callers render their own empty state.
 */
export function RevenueChart({ unit, bars }: { unit: ChartUnit; bars: Bar[] }) {
  const axisMax = getAxisMax(Math.max(...bars.map((bar) => bar.revenue)));
  // About five date labels fit on a phone.
  const labelEvery = Math.ceil(bars.length / 5);
  const { title, column } = UNIT_TEXT[unit];

  return (
    <figure>
      <figcaption className="text-sm text-muted-foreground">
        {title} revenue, UTC
        {unit !== "day" && `. The first and last ${unit} may be incomplete.`}
      </figcaption>

      {/* Hidden from assistive technology, which gets the table below. */}
      <div aria-hidden="true" className="mt-6 flex gap-3 pb-6">
        <div className="flex h-56 flex-col justify-between text-right text-xs tabular-nums text-muted-foreground">
          {[axisMax, axisMax / 2, 0].map((tick) => (
            <span key={tick} className="-my-2 leading-4">
              {formatRevenue(tick)}
            </span>
          ))}
        </div>
        <div className="relative h-56 min-w-0 flex-1">
          <div className="absolute inset-0 flex flex-col justify-between">
            <div className="border-t" />
            <div className="border-t" />
            <div className="border-t" />
          </div>
          <div className="absolute inset-0 flex">
            {bars.map((bar, index) => (
              <div
                key={bar.start}
                className="group relative flex h-full min-w-0 flex-1 items-end justify-center px-px hover:bg-muted/60"
              >
                <div
                  className="w-full max-w-6 rounded-t-sm bg-chart-2"
                  style={{
                    height: `${(bar.revenue / axisMax) * 100}%`,
                    // Keep a tiny sale distinguishable from none.
                    minHeight: bar.revenue > 0 ? 2 : 0,
                  }}
                />
                {index % labelEvery === 0 && (
                  <span className="absolute left-1/2 top-full mt-2 -translate-x-1/2 whitespace-nowrap text-xs text-muted-foreground">
                    {formatBarDate(bar.start, unit, false)}
                  </span>
                )}
                <div
                  className={cn(
                    "pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md group-hover:block",
                    index < bars.length / 2 ? "left-0" : "right-0"
                  )}
                >
                  <div className="text-sm font-semibold">
                    {formatRevenue(bar.revenue)}
                  </div>
                  <div className="text-muted-foreground">
                    {unit === "week" && "Week of "}
                    {formatBarDate(bar.start, unit, true)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <details className="mt-4 text-sm">
        <summary className="w-fit cursor-pointer text-muted-foreground hover:text-foreground">
          Show chart values as a table
        </summary>
        <div className="mt-3 max-h-72 overflow-y-auto">
          <table className="w-full max-w-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th scope="col" className="py-2 pr-4 font-medium">
                  {column}
                </th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">
                  Revenue
                </th>
              </tr>
            </thead>
            <tbody>
              {bars.map((bar) => (
                <tr key={bar.start} className="border-b last:border-0">
                  <th scope="row" className="py-2 pr-4 text-left font-normal">
                    {formatBarDate(bar.start, unit, true)}
                  </th>
                  <td className="py-2 pr-4 text-right tabular-nums">
                    {formatRevenue(bar.revenue)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
