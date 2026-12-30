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
  type SQL,
} from "drizzle-orm";
import { db } from "~/db";
import {
  coupons,
  courses,
  CourseStatus,
  enrollments,
  lessonProgress,
  LessonProgressStatus,
  lessons,
  modules,
  purchases,
  users,
} from "~/db/schema";
import type { AnalyticsRange } from "~/lib/analytics-range";
import { getCoursesByInstructor } from "./courseService";
import {
  getCourseRatingSummaries,
  getCourseRatingSummary,
} from "./courseRatingService";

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
 * from "nothing to report". Completion and ratings are always all time.
 */
export function getInstructorOverview(
  instructorId: number,
  range: AnalyticsRange,
  now: Date = new Date()
) {
  const period = getPeriod(range, now);
  const ownCourses = eq(courses.instructorId, instructorId);
  const instructorCourses = getCoursesByInstructor(instructorId);

  const completion = getCompletionByCourse(
    instructorCourses.map((course) => course.id)
  );

  return {
    hasCourses: instructorCourses.length > 0,
    ...getTotalsWithChanges(ownCourses, period),
    completion: poolCompletion([...completion.values()]),
    revenueChart: getRevenueChart(ownCourses, range, period),
    topBuyers: getTopBuyers(ownCourses, period),
    courses: getCourseRows(instructorCourses, completion, period),
  };
}

/**
 * The headline figures for one course. Revenue, buyers and students follow the
 * date range; completion and rating are always all time. `allTime` tells a
 * course with nobody in the range from one that has never had anyone.
 */
export function getCourseAnalytics(
  courseId: number,
  range: AnalyticsRange,
  now: Date = new Date()
) {
  const thisCourse = eq(courses.id, courseId);
  const { buyers, students } = getTotals(thisCourse, getPeriod("all", now));

  return {
    ...getTotalsWithChanges(thisCourse, getPeriod(range, now)),
    allTime: { buyers, students },
    completion: getCompletionByCourse([courseId]).get(courseId) ?? null,
    rating: getCourseRatingSummary(courseId),
  };
}

/** Shared so the totals, the chart and the top buyers count the same sales. */
function isSaleWithin(courseFilter: SQL, period: Period) {
  return and(courseFilter, isWithin(purchases.createdAt, period));
}

/** Null when there is nothing meaningful to compare with. */
function getChange(current: number, previous: number | undefined) {
  if (!previous) return null;
  return {
    previous,
    percent: Math.round(((current - previous) / previous) * 100),
  };
}

function getTotalsWithChanges(courseFilter: SQL, period: Period) {
  const previousPeriod = getPreviousPeriod(period);
  const totals = getTotals(courseFilter, period);
  const previous = previousPeriod && getTotals(courseFilter, previousPeriod);

  return {
    ...totals,
    changes: {
      revenue: getChange(totals.revenue, previous?.revenue),
      buyers: getChange(totals.buyers, previous?.buyers),
      students: getChange(totals.students, previous?.students),
    },
  };
}

/** `courseFilter` is a condition on `courses` choosing which ones to count. */
function getTotals(courseFilter: SQL, period: Period) {
  const sales = db
    .select({
      revenue: sql<number>`coalesce(sum(${purchases.amountPaid}), 0)`,
      buyers: sql<number>`count(distinct ${purchases.userId})`,
    })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(isSaleWithin(courseFilter, period))
    .get();

  const enrolled = db
    .select({ students: sql<number>`count(distinct ${enrollments.userId})` })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(and(courseFilter, isWithin(enrollments.enrolledAt, period)))
    .get();

  return {
    revenue: sales?.revenue ?? 0,
    buyers: sales?.buyers ?? 0,
    students: enrolled?.students ?? 0,
  };
}

export type Completion = {
  percent: number;
  completed: number;
  enrolled: number;
};

function toCompletion(completed: number, enrolled: number): Completion {
  return {
    percent: Math.round((completed / enrolled) * 100),
    completed,
    enrolled,
  };
}

/**
 * How many of each course's enrolments are completed, for all time. Courses
 * with no lessons or no students have no rate, so they have no entry.
 *
 * Completed means every lesson currently in the course is done. The enrolment's
 * own `completedAt` is not used: no route ever sets it.
 */
function getCompletionByCourse(courseIds: number[]) {
  const lessonTotals = db
    .select({
      courseId: modules.courseId,
      total: sql<number>`count(*)`.as("total"),
    })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(inArray(modules.courseId, courseIds))
    .groupBy(modules.courseId)
    .as("lesson_totals");

  const lessonsDone = db
    .select({
      userId: lessonProgress.userId,
      courseId: modules.courseId,
      done: sql<number>`count(distinct ${lessonProgress.lessonId})`.as("done"),
    })
    .from(lessonProgress)
    .innerJoin(lessons, eq(lessonProgress.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(
      and(
        inArray(modules.courseId, courseIds),
        eq(lessonProgress.status, LessonProgressStatus.Completed)
      )
    )
    .groupBy(lessonProgress.userId, modules.courseId)
    .as("lessons_done");

  const rows = db
    .select({
      courseId: enrollments.courseId,
      enrolled: sql<number>`count(*)`,
      completed: sql<number>`count(case when ${lessonsDone.done} = ${lessonTotals.total} then 1 end)`,
    })
    .from(enrollments)
    .innerJoin(lessonTotals, eq(lessonTotals.courseId, enrollments.courseId))
    .leftJoin(
      lessonsDone,
      and(
        eq(lessonsDone.courseId, enrollments.courseId),
        eq(lessonsDone.userId, enrollments.userId)
      )
    )
    .groupBy(enrollments.courseId)
    .all();

  return new Map(
    rows.map((row) => [row.courseId, toCompletion(row.completed, row.enrolled)])
  );
}

/** Every enrolment counts equally, so this is not an average of the rates. */
function poolCompletion(completions: Completion[]) {
  if (completions.length === 0) return null;
  return toCompletion(
    completions.reduce((sum, { completed }) => sum + completed, 0),
    completions.reduce((sum, { enrolled }) => sum + enrolled, 0)
  );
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
  courseFilter: SQL,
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
    .where(isSaleWithin(courseFilter, period))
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

/** The people who spent the most on the chosen courses, enrolled or not. */
function getTopBuyers(courseFilter: SQL, period: Period) {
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
    .where(isSaleWithin(courseFilter, period))
    .groupBy(users.id)
    .having(gt(spent, 0))
    .orderBy(desc(spent), desc(max(purchases.createdAt)))
    .limit(TOP_BUYERS_LIMIT)
    .all();
}

function getCourseRows(
  instructorCourses: ReturnType<typeof getCoursesByInstructor>,
  completion: Map<number, Completion>,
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
      completion: completion.get(course.id) ?? null,
      rating: ratings.get(course.id) ?? { average: null, count: 0 },
    }))
    .sort((a, b) => b.revenue - a.revenue || a.title.localeCompare(b.title));
}
