import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  max,
  sql,
  type Column,
} from "drizzle-orm";
import { db } from "~/db";
import {
  coupons,
  courses,
  CourseStatus,
  enrollments,
  purchases,
  users,
} from "~/db/schema";
import type { AnalyticsRange } from "~/lib/analytics-range";
import { getCoursesByInstructor } from "./courseService";
import { getCourseRatingSummaries } from "./courseRatingService";

// ─── Analytics Service ───
// Owns every calculation behind the instructor analytics pages.
// Uses positional parameters (project convention).

const DAY_MS = 86_400_000;

/** From `start` up to but not including `end`. No `start` means all time. */
type Period = { start: Date | null; end: Date };

/** The period a range covers: whole UTC days, ending with today. */
function getPeriod(range: AnalyticsRange, now: Date): Period {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  const end = new Date(Date.UTC(year, month, day + 1));

  switch (range) {
    case "30d":
      return { start: new Date(end.getTime() - 30 * DAY_MS), end };
    case "90d":
      return { start: new Date(end.getTime() - 90 * DAY_MS), end };
    case "12m": {
      const start = new Date(end);
      start.setUTCFullYear(start.getUTCFullYear() - 1);
      return { start, end };
    }
    case "all":
      return { start: null, end };
  }
}

/** The equally long period immediately before, or null for all time. */
function getPreviousPeriod({ start, end }: Period): Period | null {
  if (!start) return null;
  const length = end.getTime() - start.getTime();
  return { start: new Date(start.getTime() - length), end: start };
}

function isWithin(column: Column, { start, end }: Period) {
  return and(
    start ? gte(column, start.toISOString()) : undefined,
    lt(column, end.toISOString())
  );
}

/**
 * Totals across an instructor's courses for a date range, plus the top buyers
 * and a row per course.
 *
 * Buyers and students are distinct people, so the totals are not the sum of the
 * course rows: someone in two courses is one student overall.
 *
 * Drafts nobody has ever joined or bought are left out of `courses`, whatever
 * the range; `hasCourses` still counts them, so callers can tell "no courses"
 * from "nothing to report". Ratings are always all time.
 */
export function getInstructorOverview(
  instructorId: number,
  range: AnalyticsRange,
  now: Date = new Date()
) {
  const period = getPeriod(range, now);
  const previousPeriod = getPreviousPeriod(period);
  const instructorCourses = getCoursesByInstructor(instructorId);

  const totals = getTotals(instructorId, period);
  const previous = previousPeriod && getTotals(instructorId, previousPeriod);

  return {
    hasCourses: instructorCourses.length > 0,
    ...totals,
    changes: {
      revenue: getChange(totals.revenue, previous?.revenue),
      buyers: getChange(totals.buyers, previous?.buyers),
      students: getChange(totals.students, previous?.students),
    },
    revenueChart: getRevenueChart(instructorId, range, period),
    topBuyers: getTopBuyers(instructorId, period),
    courses: getCourseRows(instructorCourses, period),
  };
}

/** Shared so the totals, the chart and the top buyers count the same sales. */
function isSaleWithin(instructorId: number, period: Period) {
  return and(
    eq(courses.instructorId, instructorId),
    isWithin(purchases.createdAt, period)
  );
}

/** Null when there is nothing meaningful to compare with. */
function getChange(current: number, previous: number | undefined) {
  if (!previous) return null;
  return {
    previous,
    percent: Math.round(((current - previous) / previous) * 100),
  };
}

function getTotals(instructorId: number, period: Period) {
  const sales = db
    .select({
      revenue: sql<number>`coalesce(sum(${purchases.amountPaid}), 0)`,
      buyers: sql<number>`count(distinct ${purchases.userId})`,
    })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(isSaleWithin(instructorId, period))
    .get();

  const enrolled = db
    .select({ students: sql<number>`count(distinct ${enrollments.userId})` })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(
      and(
        eq(courses.instructorId, instructorId),
        isWithin(enrollments.enrolledAt, period)
      )
    )
    .get();

  return {
    revenue: sales?.revenue ?? 0,
    buyers: sales?.buyers ?? 0,
    students: enrolled?.students ?? 0,
  };
}

const CHART_UNITS = {
  "30d": "day",
  "90d": "week",
  "12m": "month",
  all: "month",
} as const satisfies Record<AnalyticsRange, string>;

export type ChartUnit = (typeof CHART_UNITS)[AnalyticsRange];

/**
 * Revenue over time, one bar per day, week or month, including those without
 * sales. Bars are named by the UTC date their unit starts on, which for the
 * first one can be before the range does; only sales in the range are counted.
 */
function getRevenueChart(
  instructorId: number,
  range: AnalyticsRange,
  period: Period
) {
  const unit = CHART_UNITS[range];

  // Timestamps are ISO strings in UTC, so the first 10 characters are the day.
  const saleDay = sql<string>`substr(${purchases.createdAt}, 1, 10)`;
  const days = db
    .select({
      day: saleDay,
      revenue: sql<number>`sum(${purchases.amountPaid})`,
    })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(isSaleWithin(instructorId, period))
    .groupBy(saleDay)
    .orderBy(saleDay)
    .all();

  const start =
    period.start ?? (days.length > 0 ? new Date(days[0].day) : null);
  if (!start) return { unit, bars: [] };

  const revenueByBar = new Map<string, number>();
  for (
    let bar = getUnitStart(start, unit);
    bar < period.end;
    bar = getNextUnitStart(bar, unit)
  ) {
    revenueByBar.set(toDay(bar), 0);
  }
  for (const { day, revenue } of days) {
    const bar = toDay(getUnitStart(new Date(day), unit));
    revenueByBar.set(bar, (revenueByBar.get(bar) ?? 0) + revenue);
  }

  return {
    unit,
    bars: Array.from(revenueByBar, ([start, revenue]) => ({ start, revenue })),
  };
}

function toDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

/** The start of the day, week (Monday) or month containing a UTC midnight. */
function getUnitStart(date: Date, unit: ChartUnit) {
  const start = new Date(date);
  if (unit === "week") {
    const daysSinceMonday = (start.getUTCDay() + 6) % 7;
    start.setUTCDate(start.getUTCDate() - daysSinceMonday);
  } else if (unit === "month") {
    start.setUTCDate(1);
  }
  return start;
}

function getNextUnitStart(start: Date, unit: ChartUnit) {
  const next = new Date(start);
  if (unit === "month") {
    next.setUTCMonth(next.getUTCMonth() + 1);
  } else {
    next.setUTCDate(next.getUTCDate() + (unit === "week" ? 7 : 1));
  }
  return next;
}

const TOP_BUYERS_LIMIT = 10;

/** The people who spent the most on the instructor's courses, enrolled or not. */
function getTopBuyers(instructorId: number, period: Period) {
  const spent = sql<number>`sum(${purchases.amountPaid})`;

  // Counted per purchase before joining: joining the coupons themselves would
  // repeat a team purchase's amount once per seat.
  const teamSeats = db
    .select({
      purchaseId: coupons.purchaseId,
      seats: sql<number>`count(*)`.as("seats"),
    })
    .from(coupons)
    .groupBy(coupons.purchaseId)
    .as("team_seats");

  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      spent,
      purchases: sql<number>`count(*)`,
      seats: sql<number>`sum(coalesce(${teamSeats.seats}, 1))`,
    })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .innerJoin(users, eq(purchases.userId, users.id))
    .leftJoin(teamSeats, eq(teamSeats.purchaseId, purchases.id))
    .where(isSaleWithin(instructorId, period))
    .groupBy(users.id)
    .having(gt(spent, 0))
    .orderBy(desc(spent), desc(max(purchases.createdAt)))
    .limit(TOP_BUYERS_LIMIT)
    .all();
}

function getCourseRows(
  instructorCourses: ReturnType<typeof getCoursesByInstructor>,
  period: Period
) {
  const courseIds = instructorCourses.map((course) => course.id);

  // The period is applied inside the aggregates rather than in `where`, so a
  // course with only older sales or students still has an entry and stays listed.

  const soldInPeriod = isWithin(purchases.createdAt, period);
  const salesByCourse = new Map(
    db
      .select({
        courseId: purchases.courseId,
        revenue: sql<number>`sum(case when ${soldInPeriod} then ${purchases.amountPaid} else 0 end)`,
        buyers: sql<number>`count(distinct case when ${soldInPeriod} then ${purchases.userId} end)`,
      })
      .from(purchases)
      .where(inArray(purchases.courseId, courseIds))
      .groupBy(purchases.courseId)
      .all()
      .map((row) => [row.courseId, row])
  );

  const studentsByCourse = new Map(
    db
      .select({
        courseId: enrollments.courseId,
        students: sql<number>`count(distinct case when ${isWithin(enrollments.enrolledAt, period)} then ${enrollments.userId} end)`,
      })
      .from(enrollments)
      .where(inArray(enrollments.courseId, courseIds))
      .groupBy(enrollments.courseId)
      .all()
      .map((row) => [row.courseId, row.students])
  );

  const ratings = getCourseRatingSummaries(courseIds);

  return instructorCourses
    .filter(
      (course) =>
        course.status !== CourseStatus.Draft ||
        salesByCourse.has(course.id) ||
        studentsByCourse.has(course.id)
    )
    .map((course) => ({
      id: course.id,
      title: course.title,
      status: course.status,
      revenue: salesByCourse.get(course.id)?.revenue ?? 0,
      buyers: salesByCourse.get(course.id)?.buyers ?? 0,
      students: studentsByCourse.get(course.id) ?? 0,
      rating: ratings.get(course.id) ?? { average: null, count: 0 },
    }))
    .sort((a, b) => b.revenue - a.revenue || a.title.localeCompare(b.title));
}
