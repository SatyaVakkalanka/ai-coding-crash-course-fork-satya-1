import { Link, isRouteErrorResponse } from "react-router";
import {
  AlertTriangle,
  BarChart3,
  DollarSign,
  GraduationCap,
  ShoppingCart,
  Users,
} from "lucide-react";
import type { Completion, QuizPassRate } from "~/services/analyticsService";
import {
  ANALYTICS_RANGES,
  ANALYTICS_RANGE_TEXT,
  type AnalyticsRange,
} from "~/lib/analytics-range";
import { cn, formatRevenue } from "~/lib/utils";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";

// Shared by the instructor analytics overview and the course analytics page.

export function formatCount(count: number) {
  return count.toLocaleString("en-US");
}

export function NumberHeader({ children }: { children: React.ReactNode }) {
  return (
    <th
      scope="col"
      className="whitespace-nowrap px-4 py-3 text-right font-medium"
    >
      {children}
    </th>
  );
}

export function NumberCell({
  value,
  format,
  empty,
}: {
  value: number;
  format: (value: number) => string;
  /** Shown instead of zero, where zero is possible. */
  empty?: string;
}) {
  return (
    <td className="px-4 py-3 text-right tabular-nums">
      {value === 0 && empty ? (
        <span className="text-muted-foreground">{empty}</span>
      ) : (
        format(value)
      )}
    </td>
  );
}

export function RangePicker({ range }: { range: AnalyticsRange }) {
  return (
    <nav aria-label="Date range" className="mb-6 flex flex-wrap gap-2">
      {ANALYTICS_RANGES.map((option) => (
        <Button
          key={option}
          asChild
          size="sm"
          variant={option === range ? "default" : "outline"}
        >
          <Link
            to={`?range=${option}`}
            preventScrollReset
            aria-current={option === range ? "true" : undefined}
          >
            {ANALYTICS_RANGE_TEXT[option].label}
          </Link>
        </Button>
      ))}
    </nav>
  );
}

export function StatCard({
  label,
  caption,
  icon,
  value,
  children,
}: {
  label: string;
  /** The time the figure covers. */
  caption: string;
  icon: React.ReactNode;
  value: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent>
        <div className="flex items-center justify-between text-muted-foreground">
          <h2 className="text-sm font-medium">{label}</h2>
          {icon}
        </div>
        <div className="mt-2 text-3xl font-bold">{value}</div>
        <p className="mt-1 text-xs text-muted-foreground">{caption}</p>
        {children}
      </CardContent>
    </Card>
  );
}

type Change = { previous: number; percent: number } | null;

/** A figure that follows the date range, compared with the previous period. */
function RangeStatCard({
  label,
  value,
  change,
  range,
  format,
  icon,
}: {
  label: string;
  value: number;
  change: Change;
  range: AnalyticsRange;
  format: (value: number) => string;
  icon: React.ReactNode;
}) {
  const { label: rangeLabel, period } = ANALYTICS_RANGE_TEXT[range];

  return (
    <StatCard
      label={label}
      caption={rangeLabel}
      icon={icon}
      value={format(value)}
    >
      {change && (
        <p className="mt-1 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">
            {change.percent > 0 && "+"}
            {change.percent}%
          </span>{" "}
          vs previous {period} ({format(change.previous)})
        </p>
      )}
    </StatCard>
  );
}

/** The cards both pages open with. Render inside a grid. */
export function HeadlineStats({
  range,
  revenue,
  buyers,
  students,
  changes,
  completion,
}: {
  range: AnalyticsRange;
  revenue: number;
  buyers: number;
  students: number;
  changes: { revenue: Change; buyers: Change; students: Change };
  completion: Completion | null;
}) {
  return (
    <>
      <RangeStatCard
        label="Revenue"
        value={revenue}
        change={changes.revenue}
        range={range}
        format={formatRevenue}
        icon={<DollarSign className="size-4" />}
      />
      <RangeStatCard
        label="Buyers"
        value={buyers}
        change={changes.buyers}
        range={range}
        format={formatCount}
        icon={<ShoppingCart className="size-4" />}
      />
      <RangeStatCard
        label="Students"
        value={students}
        change={changes.students}
        range={range}
        format={formatCount}
        icon={<Users className="size-4" />}
      />
      <StatCard
        label="Completion rate"
        caption="All time"
        icon={<GraduationCap className="size-4" />}
        value={
          <CompletionRate
            completion={completion}
            countClassName="text-base font-normal text-muted-foreground"
          />
        }
      />
    </>
  );
}

/** Such as "25% (1 of 4)", or a dash when there is nobody to measure. */
function Rate({
  rate,
  countClassName,
}: {
  rate: { percent: number; count: number; total: number } | null;
  countClassName?: string;
}) {
  if (!rate) return <span className="text-muted-foreground">—</span>;

  return (
    <>
      {rate.percent}%{" "}
      <span className={countClassName}>
        ({formatCount(rate.count)} of {formatCount(rate.total)})
      </span>
    </>
  );
}

export function CompletionRate({
  completion,
  countClassName,
}: {
  completion: Completion | null;
  countClassName?: string;
}) {
  return (
    <Rate
      rate={
        completion && {
          percent: completion.percent,
          count: completion.completed,
          total: completion.enrolled,
        }
      }
      countClassName={countClassName}
    />
  );
}

export function PassRate({ passRate }: { passRate: QuizPassRate | null }) {
  return (
    <Rate
      rate={
        passRate && {
          percent: passRate.percent,
          count: passRate.passed,
          total: passRate.attempted,
        }
      }
    />
  );
}

export function EmptyState({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center py-12 text-center",
        className
      )}
    >
      <BarChart3 className="mb-4 size-10 text-muted-foreground/50" />
      <h3 className="font-medium">{title}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

/** An empty state for figures that follow the date range. */
export function EmptyRangeState({
  missing,
  range,
  className,
  children,
}: {
  missing: string;
  range: AnalyticsRange;
  className?: string;
  /** What to expect here, for when no longer range could help. */
  children: React.ReactNode;
}) {
  return (
    <EmptyState
      title={`${missing} ${range === "all" ? "yet" : "in this period"}`}
      className={className}
    >
      {range === "all" ? children : "Try a longer date range."}
    </EmptyState>
  );
}

/** The error page shared by the analytics routes. */
export function AnalyticsError({ error }: { error: unknown }) {
  let title = "Something went wrong";
  let message = "An unexpected error occurred while loading these analytics.";

  if (isRouteErrorResponse(error)) {
    if (error.status === 401) {
      title = "Sign in required";
    } else if (error.status === 403) {
      title = "Access denied";
    } else if (error.status === 404) {
      title = "Course not found";
    } else {
      title = `Error ${error.status}`;
    }
    message = typeof error.data === "string" ? error.data : error.statusText;
  }

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <div className="text-center">
        <AlertTriangle className="mx-auto mb-4 size-12 text-muted-foreground" />
        <h1 className="mb-2 text-2xl font-bold">{title}</h1>
        <p className="mb-6 text-muted-foreground">{message}</p>
        <div className="flex items-center justify-center gap-3">
          <Button asChild variant="outline">
            <Link to="/courses">Browse Courses</Link>
          </Button>
          <Button asChild>
            <Link to="/">Go Home</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
