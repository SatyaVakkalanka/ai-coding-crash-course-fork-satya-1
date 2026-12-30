import { Link, data } from "react-router";
import { ArrowLeft, Star } from "lucide-react";
import type { Route } from "./+types/instructor.$courseId.analytics";
import { getCourseAnalytics } from "~/services/analyticsService";
import { getCourseById } from "~/services/courseService";
import { requireInstructor } from "~/lib/access.server";
import { analyticsRangeSchema } from "~/lib/analytics-range";
import {
  AnalyticsError,
  EmptyRangeState,
  EmptyState,
  HeadlineStats,
  NumberCell,
  NumberHeader,
  PassRate,
  RangePicker,
  StatCard,
  formatCount,
} from "~/components/analytics";
import { LessonFunnel } from "~/components/lesson-funnel";
import { StarRating } from "~/components/star-rating";
import { Card, CardContent } from "~/components/ui/card";
import { Skeleton } from "~/components/ui/skeleton";

export function meta({ loaderData }: Route.MetaArgs) {
  const title = loaderData?.course.title ?? "Course";
  return [
    { title: `Analytics: ${title} — Cadence` },
    { name: "description", content: `How ${title} is performing` },
  ];
}

export async function loader({ params, request, url }: Route.LoaderArgs) {
  const currentUserId = await requireInstructor(request);

  const courseId = parseInt(params.courseId, 10);
  if (isNaN(courseId)) {
    throw data("Invalid course ID.", { status: 400 });
  }

  const course = getCourseById(courseId);

  if (!course) {
    throw data("This course doesn't exist or may have been removed.", {
      status: 404,
    });
  }

  if (course.instructorId !== currentUserId) {
    throw data("You can only view analytics for your own courses.", {
      status: 403,
    });
  }

  const range = analyticsRangeSchema.parse(url.searchParams.get("range"));

  return {
    range,
    course: { id: course.id, title: course.title },
    ...getCourseAnalytics(courseId, range),
  };
}

export function HydrateFallback() {
  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <Skeleton className="h-9 w-72" />
      <Skeleton className="mt-2 h-5 w-56" />
      <div className="mt-8 grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
      <Skeleton className="mt-8 h-96 rounded-xl" />
      <Skeleton className="mt-8 h-48 rounded-xl" />
    </div>
  );
}

/** What the range has none of, or null when it has both. */
function getMissing(buyers: number, students: number) {
  if (buyers === 0 && students === 0) return "No students or sales";
  if (buyers === 0) return "No sales";
  if (students === 0) return "No students";
  return null;
}

function Quizzes({
  quizzes,
}: {
  quizzes: Route.ComponentProps["loaderData"]["quizzes"];
}) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-semibold">Quiz pass rates</h2>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">
        All time. Of the enrolled students who attempted each quiz, how many
        have ever passed it.
      </p>
      {quizzes.length === 0 ? (
        <EmptyState title="No quizzes yet" className="rounded-xl border">
          Pass rates will appear here once a lesson has a quiz.
        </EmptyState>
      ) : (
        <Card className="py-0">
          <CardContent className="overflow-x-auto px-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th scope="col" className="px-4 py-3 font-medium">
                    Quiz
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Lesson
                  </th>
                  <NumberHeader>Attempted by</NumberHeader>
                  <NumberHeader>Pass rate</NumberHeader>
                </tr>
              </thead>
              <tbody>
                {quizzes.map((quiz) => (
                  <tr key={quiz.id} className="border-b last:border-0">
                    <th scope="row" className="px-4 py-3 text-left font-medium">
                      {quiz.title}
                    </th>
                    <td className="px-4 py-3">{quiz.lessonTitle}</td>
                    <NumberCell
                      value={quiz.passRate?.attempted ?? 0}
                      format={formatCount}
                      empty="No students"
                    />
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      <PassRate passRate={quiz.passRate} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </section>
  );
}

export default function InstructorCourseAnalytics({
  loaderData,
}: Route.ComponentProps) {
  const { range, course, buyers, students, rating, allTime, funnel, quizzes } =
    loaderData;
  const missing = getMissing(buyers, students);
  const longerRangeHelps =
    (buyers === 0 && allTime.buyers > 0) ||
    (students === 0 && allTime.students > 0);
  const overviewUrl = `/instructor/analytics?range=${range}`;

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <nav className="mb-6 text-sm text-muted-foreground">
        <Link to={overviewUrl} className="hover:text-foreground">
          Analytics
        </Link>
        <span className="mx-2">/</span>
        <span className="text-foreground">{course.title}</span>
      </nav>

      <Link
        to={overviewUrl}
        className="mb-4 inline-flex items-center text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="mr-1 size-4" />
        Back to all courses
      </Link>

      <div className="mb-8">
        <h1 className="text-3xl font-bold">{course.title}</h1>
        <p className="mt-1 text-muted-foreground">
          How this course is performing
        </p>
      </div>

      <RangePicker range={range} />

      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
        <HeadlineStats {...loaderData} />
        <StatCard
          label="Average rating"
          caption="All time"
          icon={<Star className="size-4" />}
          value={
            <StarRating
              average={rating.average}
              count={rating.count}
              size="md"
              className="min-h-9"
            />
          }
        />
      </div>

      {missing && (
        <EmptyRangeState
          missing={missing}
          range={longerRangeHelps ? range : "all"}
          className="mt-8 rounded-xl border"
        >
          This page will fill in as people buy and join the course.
        </EmptyRangeState>
      )}

      <section className="mt-8">
        <h2 className="text-xl font-semibold">Where students stop</h2>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">
          All time. A student has dropped off if they haven't finished the
          course and have done nothing in it in the last 30 days. They count
          once, at the furthest lesson they reached.
        </p>
        {funnel.modules.length === 0 ? (
          <EmptyState title="No lessons yet" className="rounded-xl border">
            The funnel will appear here once the course has lessons.
          </EmptyState>
        ) : funnel.students === 0 ? (
          <EmptyState title="No students yet" className="rounded-xl border">
            The funnel will appear here once someone joins the course.
          </EmptyState>
        ) : (
          <LessonFunnel {...funnel} />
        )}
      </section>

      <Quizzes quizzes={quizzes} />
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <AnalyticsError error={error} />;
}
