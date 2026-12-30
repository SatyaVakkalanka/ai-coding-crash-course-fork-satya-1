import { Link, data } from "react-router";
import { ArrowLeft, Star } from "lucide-react";
import type { Route } from "./+types/instructor.$courseId.analytics";
import { getCourseAnalytics } from "~/services/analyticsService";
import { getCourseById } from "~/services/courseService";
import { getUserById } from "~/services/userService";
import { getCurrentUserId } from "~/lib/session";
import { analyticsRangeSchema } from "~/lib/analytics-range";
import { UserRole } from "~/db/schema";
import {
  AnalyticsError,
  EmptyRangeState,
  HeadlineStats,
  RangePicker,
  StatCard,
} from "~/components/analytics";
import { StarRating } from "~/components/star-rating";
import { Skeleton } from "~/components/ui/skeleton";

export function meta({ loaderData }: Route.MetaArgs) {
  const title = loaderData?.course.title ?? "Course";
  return [
    { title: `Analytics: ${title} — Cadence` },
    { name: "description", content: `How ${title} is performing` },
  ];
}

export async function loader({ params, request, url }: Route.LoaderArgs) {
  const currentUserId = await getCurrentUserId(request);

  if (!currentUserId) {
    throw data("Select a user from the DevUI panel to view your analytics.", {
      status: 401,
    });
  }

  const user = getUserById(currentUserId);

  if (!user || user.role !== UserRole.Instructor) {
    throw data("Only instructors can access this page.", {
      status: 403,
    });
  }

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

export default function InstructorCourseAnalytics({
  loaderData,
}: Route.ComponentProps) {
  const { range, course, buyers, students, rating } = loaderData;
  const missing = getMissing(buyers, students);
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
          range={range}
          className="mt-8 rounded-xl border"
        >
          This page will fill in as people buy and join the course.
        </EmptyRangeState>
      )}
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <AnalyticsError error={error} />;
}
