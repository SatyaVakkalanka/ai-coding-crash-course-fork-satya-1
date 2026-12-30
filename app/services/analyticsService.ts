import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  max,
  ne,
  sql,
  type Column,
  type SQL,
} from "drizzle-orm";
import { union } from "drizzle-orm/sqlite-core";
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
  quizAttempts,
  quizzes,
  users,
  videoWatchEvents,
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
 * from "nothing to report". Completion, biggest drop-off and ratings are always
 * all time.
 */
export function getInstructorOverview(
  instructorId: number,
  range: AnalyticsRange,
  now: Date = new Date()
) {
  const period = getPeriod(range, now);
  const ownCourses = eq(courses.instructorId, instructorId);
  const instructorCourses = getCoursesByInstructor(instructorId);

  const progress = getProgressByCourse(
    instructorCourses.map((course) => course.id),
    now
  );

  return {
    hasCourses: instructorCourses.length > 0,
    ...getTotalsWithChanges(ownCourses, period),
    completion: poolCompletion([...progress.values()]),
    revenueChart: getRevenueChart(ownCourses, range, period),
    topBuyers: getTopBuyers(ownCourses, period),
    courses: getCourseRows(instructorCourses, progress, period),
  };
}

/**
 * Everything about one course. Revenue, buyers and students follow the date
 * range; completion, rating, the funnel and quizzes are always all time. `allTime` tells a
 * course with nobody in the range from one that has never had anyone.
 */
export function getCourseAnalytics(
  courseId: number,
  range: AnalyticsRange,
  now: Date = new Date()
) {
  const thisCourse = eq(courses.id, courseId);
  const { buyers, students } = getTotals(thisCourse, getPeriod("all", now));
  const {
    completion,
    lessons: courseLessons,
    ...funnel
  } = getCourseProgress(
    courseId,
    getStudentsByFurthestLesson([courseId], now),
    getLessonsInOrder([courseId])
  );

  return {
    ...getTotalsWithChanges(thisCourse, getPeriod(range, now)),
    allTime: { buyers, students },
    completion,
    rating: getCourseRatingSummary(courseId),
    funnel: { ...funnel, modules: groupByModule(courseLessons) },
    quizzes: getQuizPassRates(courseId),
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

function toPercent(part: number, whole: number) {
  return Math.round((part / whole) * 100);
}

function toCompletion(completed: number, enrolled: number): Completion {
  return {
    percent: toPercent(completed, enrolled),
    completed,
    enrolled,
  };
}

/** Every enrolment counts equally, so this is not an average of the rates. */
function poolCompletion(courseProgress: { completion: Completion | null }[]) {
  const completions = courseProgress.flatMap(({ completion }) =>
    completion ? [completion] : []
  );
  if (completions.length === 0) return null;
  return toCompletion(
    sumOf(completions, ({ completed }) => completed),
    sumOf(completions, ({ enrolled }) => enrolled)
  );
}

/** Ids settle equal positions, so every query agrees on which comes first. */
const LESSON_ORDER = sql`${modules.position}, ${modules.id}, ${lessons.position}, ${lessons.id}`;

/**
 * Everyone who did something dated in each course in the last 30 days, meaning
 * whole UTC days ending with today, as in the "Last 30 days" range: joined,
 * completed a lesson, attempted a quiz or watched a video. Opening a lesson is
 * not dated, so it doesn't count.
 */
function getActiveStudents(courseIds: number[], now: Date) {
  const period = getPeriod("30d", now);
  const isRecent = (date: Column, courseId: Column = modules.courseId) =>
    and(inArray(courseId, courseIds), isWithin(date, period));

  return union(
    db
      .select({ userId: enrollments.userId, courseId: enrollments.courseId })
      .from(enrollments)
      .where(isRecent(enrollments.enrolledAt, enrollments.courseId)),
    db
      .select({ userId: lessonProgress.userId, courseId: modules.courseId })
      .from(lessonProgress)
      .innerJoin(lessons, eq(lessonProgress.lessonId, lessons.id))
      .innerJoin(modules, eq(lessons.moduleId, modules.id))
      .where(isRecent(lessonProgress.completedAt)),
    db
      .select({ userId: quizAttempts.userId, courseId: modules.courseId })
      .from(quizAttempts)
      .innerJoin(quizzes, eq(quizAttempts.quizId, quizzes.id))
      .innerJoin(lessons, eq(quizzes.lessonId, lessons.id))
      .innerJoin(modules, eq(lessons.moduleId, modules.id))
      .where(isRecent(quizAttempts.attemptedAt)),
    db
      .select({ userId: videoWatchEvents.userId, courseId: modules.courseId })
      .from(videoWatchEvents)
      .innerJoin(lessons, eq(videoWatchEvents.lessonId, lessons.id))
      .innerJoin(modules, eq(lessons.moduleId, modules.id))
      .where(isRecent(videoWatchEvents.createdAt))
  ).as("active");
}

/**
 * Enrolled students grouped by course and by the furthest lesson they have
 * progress on: its number in course order, counting from 1, or 0 for none.
 *
 * Completed means every lesson currently in the course is done. The enrolment's
 * own `completedAt` is not used: no route ever sets it.
 */
function getStudentsByFurthestLesson(courseIds: number[], now: Date) {
  const lessonSteps = db
    .select({
      lessonId: lessons.id,
      courseId: modules.courseId,
      step: sql<number>`row_number() over (partition by ${modules.courseId} order by ${LESSON_ORDER})`.as(
        "step"
      ),
      total: sql<number>`count(*) over (partition by ${modules.courseId})`.as(
        "total"
      ),
    })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(inArray(modules.courseId, courseIds))
    .as("lesson_steps");

  const isDone = eq(lessonProgress.status, LessonProgressStatus.Completed);
  const reached = db
    .select({
      userId: lessonProgress.userId,
      courseId: lessonSteps.courseId,
      furthest: sql<number>`max(${lessonSteps.step})`.as("furthest"),
      finished:
        sql<number>`count(distinct case when ${isDone} then ${lessonProgress.lessonId} end) = max(${lessonSteps.total})`.as(
          "finished"
        ),
    })
    .from(lessonProgress)
    .innerJoin(lessonSteps, eq(lessonProgress.lessonId, lessonSteps.lessonId))
    .where(ne(lessonProgress.status, LessonProgressStatus.NotStarted))
    .groupBy(lessonProgress.userId, lessonSteps.courseId)
    .as("reached");

  const active = getActiveStudents(courseIds, now);

  // Null, for students with no progress, counts as not finished.
  const furthest = sql<number>`coalesce(${reached.furthest}, 0)`;
  const isFinished = sql`coalesce(${reached.finished}, 0)`;

  return db
    .select({
      courseId: enrollments.courseId,
      furthest,
      students: sql<number>`count(distinct ${enrollments.userId})`,
      completed: sql<number>`count(distinct case when ${isFinished} then ${enrollments.userId} end)`,
      droppedOff: sql<number>`count(distinct case when not ${isFinished} and ${active.userId} is null then ${enrollments.userId} end)`,
    })
    .from(enrollments)
    .leftJoin(
      reached,
      and(
        eq(reached.courseId, enrollments.courseId),
        eq(reached.userId, enrollments.userId)
      )
    )
    .leftJoin(
      active,
      and(
        eq(active.courseId, enrollments.courseId),
        eq(active.userId, enrollments.userId)
      )
    )
    .where(inArray(enrollments.courseId, courseIds))
    .groupBy(enrollments.courseId, furthest)
    .all();
}

/** Every lesson in the courses, in course order. */
function getLessonsInOrder(courseIds: number[]) {
  return db
    .select({
      id: lessons.id,
      title: lessons.title,
      moduleId: modules.id,
      moduleTitle: modules.title,
      courseId: modules.courseId,
    })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(inArray(modules.courseId, courseIds))
    .orderBy(LESSON_ORDER)
    .all();
}

/**
 * How far one course's enrolled students get, for all time. A course with no
 * lessons or no students has no completion. The standings and lessons may
 * include other courses, so that callers can fetch several at once.
 */
function getCourseProgress(
  courseId: number,
  allStandings: ReturnType<typeof getStudentsByFurthestLesson>,
  allLessons: ReturnType<typeof getLessonsInOrder>
) {
  const standings = allStandings.filter((row) => row.courseId === courseId);
  const byFurthest = new Map(standings.map((row) => [row.furthest, row]));
  const students = sumOf(standings, (row) => row.students);
  const completed = sumOf(standings, (row) => row.completed);

  // Whoever stopped before a lesson is no longer there to reach it.
  let remaining = students;
  const courseLessons = allLessons
    .filter((lesson) => lesson.courseId === courseId)
    .map((lesson, index) => {
      remaining -= byFurthest.get(index)?.students ?? 0;
      return {
        ...lesson,
        reached: remaining,
        droppedOff: byFurthest.get(index + 1)?.droppedOff ?? 0,
      };
    });

  return {
    students,
    completion:
      courseLessons.length > 0 && students > 0
        ? toCompletion(completed, students)
        : null,
    neverStarted: byFurthest.get(0)?.droppedOff ?? 0,
    biggestDropOff: getBiggestDropOff(courseLessons),
    lessons: courseLessons,
  };
}

export type CourseFunnel = ReturnType<typeof getCourseAnalytics>["funnel"];

type CourseProgress = ReturnType<typeof getCourseProgress>;

function getProgressByCourse(courseIds: number[], now: Date) {
  const standings = getStudentsByFurthestLesson(courseIds, now);
  const courseLessons = getLessonsInOrder(courseIds);

  return new Map(
    courseIds.map((id) => [id, getCourseProgress(id, standings, courseLessons)])
  );
}

/** Null if nobody dropped off. Expects course order: a tie goes to the first. */
function getBiggestDropOff(courseLessons: FunnelLesson[]) {
  let biggest: FunnelLesson | null = null;
  for (const lesson of courseLessons) {
    if (lesson.droppedOff > (biggest?.droppedOff ?? 0)) biggest = lesson;
  }
  return (
    biggest && {
      id: biggest.id,
      title: biggest.title,
      droppedOff: biggest.droppedOff,
    }
  );
}

function sumOf<Row>(rows: Row[], getValue: (row: Row) => number) {
  return rows.reduce((sum, row) => sum + getValue(row), 0);
}

type FunnelLesson = {
  id: number;
  title: string;
  reached: number;
  droppedOff: number;
};

/** Expects lessons in course order, so each module's are next to each other. */
function groupByModule(funnelLessons: CourseProgress["lessons"]) {
  const grouped: { id: number; title: string; lessons: FunnelLesson[] }[] = [];

  for (const lesson of funnelLessons) {
    let current = grouped.at(-1);
    if (current?.id !== lesson.moduleId) {
      current = { id: lesson.moduleId, title: lesson.moduleTitle, lessons: [] };
      grouped.push(current);
    }
    const { id, title, reached, droppedOff } = lesson;
    current.lessons.push({ id, title, reached, droppedOff });
  }

  return grouped;
}

export type QuizPassRate = {
  percent: number;
  passed: number;
  attempted: number;
};

/**
 * Of the enrolled students who attempted each quiz, how many have ever passed
 * it, for all time. Quizzes nobody has attempted have no pass rate.
 */
function getQuizPassRates(courseId: number) {
  // Counted through the enrolment, which leaves out unenrolled students.
  const attempted = sql<number>`count(distinct ${enrollments.userId})`;
  const passed = sql<number>`count(distinct case when ${quizAttempts.passed} then ${enrollments.userId} end)`;

  return db
    .select({
      id: quizzes.id,
      title: quizzes.title,
      lessonTitle: lessons.title,
      attempted,
      passed,
    })
    .from(quizzes)
    .innerJoin(lessons, eq(quizzes.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .leftJoin(quizAttempts, eq(quizAttempts.quizId, quizzes.id))
    .leftJoin(
      enrollments,
      and(
        eq(enrollments.userId, quizAttempts.userId),
        eq(enrollments.courseId, modules.courseId)
      )
    )
    .where(eq(modules.courseId, courseId))
    .groupBy(quizzes.id)
    .orderBy(LESSON_ORDER, quizzes.id)
    .all()
    .map(({ attempted, passed, ...quiz }) => ({
      ...quiz,
      passRate:
        attempted > 0
          ? { percent: toPercent(passed, attempted), passed, attempted }
          : null,
    }));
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
  progress: Map<number, CourseProgress>,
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
      completion: progress.get(course.id)?.completion ?? null,
      biggestDropOff: progress.get(course.id)?.biggestDropOff ?? null,
      rating: ratings.get(course.id) ?? { average: null, count: 0 },
    }))
    .sort((a, b) => b.revenue - a.revenue || a.title.localeCompare(b.title));
}
