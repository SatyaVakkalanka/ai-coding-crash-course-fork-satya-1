import { eq, sql } from "drizzle-orm";
import { db } from "~/db";
import { courses, CourseStatus, enrollments, purchases } from "~/db/schema";
import { getCoursesByInstructor } from "./courseService";
import { getCourseRatingSummaries } from "./courseRatingService";

// ─── Analytics Service ───
// Owns every calculation behind the instructor analytics pages.
// Uses positional parameters (project convention).

/**
 * All-time totals across an instructor's courses, plus a row per course.
 *
 * Buyers and students are distinct people, so the totals are not the sum of the
 * course rows: someone in two courses is one student overall.
 *
 * Drafts nobody has joined or bought are left out of `courses`; `hasCourses`
 * still counts them, so callers can tell "no courses" from "nothing to report".
 */
export function getInstructorOverview(instructorId: number) {
  const sales = db
    .select({
      revenue: sql<number>`coalesce(sum(${purchases.amountPaid}), 0)`,
      buyers: sql<number>`count(distinct ${purchases.userId})`,
    })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(eq(courses.instructorId, instructorId))
    .get();

  const enrolled = db
    .select({ students: sql<number>`count(distinct ${enrollments.userId})` })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(eq(courses.instructorId, instructorId))
    .get();

  const instructorCourses = getCoursesByInstructor(instructorId);

  return {
    hasCourses: instructorCourses.length > 0,
    revenue: sales?.revenue ?? 0,
    buyers: sales?.buyers ?? 0,
    students: enrolled?.students ?? 0,
    courses: getCourseRows(instructorId, instructorCourses),
  };
}

function getCourseRows(
  instructorId: number,
  instructorCourses: ReturnType<typeof getCoursesByInstructor>
) {
  const revenueByCourse = new Map(
    db
      .select({
        courseId: purchases.courseId,
        revenue: sql<number>`sum(${purchases.amountPaid})`,
      })
      .from(purchases)
      .innerJoin(courses, eq(purchases.courseId, courses.id))
      .where(eq(courses.instructorId, instructorId))
      .groupBy(purchases.courseId)
      .all()
      .map((row) => [row.courseId, row.revenue])
  );

  const studentsByCourse = new Map(
    db
      .select({
        courseId: enrollments.courseId,
        students: sql<number>`count(distinct ${enrollments.userId})`,
      })
      .from(enrollments)
      .innerJoin(courses, eq(enrollments.courseId, courses.id))
      .where(eq(courses.instructorId, instructorId))
      .groupBy(enrollments.courseId)
      .all()
      .map((row) => [row.courseId, row.students])
  );

  const ratings = getCourseRatingSummaries(
    instructorCourses.map((course) => course.id)
  );

  return instructorCourses
    .filter(
      (course) =>
        course.status !== CourseStatus.Draft ||
        revenueByCourse.has(course.id) ||
        studentsByCourse.has(course.id)
    )
    .map((course) => ({
      id: course.id,
      title: course.title,
      status: course.status,
      revenue: revenueByCourse.get(course.id) ?? 0,
      students: studentsByCourse.get(course.id) ?? 0,
      rating: ratings.get(course.id) ?? { average: null, count: 0 },
    }))
    .sort((a, b) => b.revenue - a.revenue || a.title.localeCompare(b.title));
}
