import { Link, data, isRouteErrorResponse } from "react-router";
import {
  AlertTriangle,
  BarChart3,
  DollarSign,
  GraduationCap,
  Plus,
  ShoppingCart,
  Users,
} from "lucide-react";
import type { Route } from "./+types/instructor.analytics";
import { getInstructorOverview } from "~/services/analyticsService";
import { getUserById } from "~/services/userService";
import { getCurrentUserId } from "~/lib/session";
import {
  ANALYTICS_RANGES,
  ANALYTICS_RANGE_TEXT,
  analyticsRangeSchema,
  type AnalyticsRange,
} from "~/lib/analytics-range";
import { formatRevenue } from "~/lib/utils";
import { CourseStatus, UserRole } from "~/db/schema";
import { RevenueChart } from "~/components/revenue-chart";
import { StarRating } from "~/components/star-rating";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { Skeleton } from "~/components/ui/skeleton";

export function meta() {
  return [
    { title: "Analytics — Cadence" },
    { name: "description", content: "How your courses are performing" },
  ];
}

export async function loader({ request, url }: Route.LoaderArgs) {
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

  const range = analyticsRangeSchema.parse(url.searchParams.get("range"));

  return { range, ...getInstructorOverview(currentUserId, range) };
}

export function HydrateFallback() {
  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <Skeleton className="h-9 w-40" />
      <Skeleton className="mt-2 h-5 w-72" />
      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
      <Skeleton className="mt-8 h-80 rounded-xl" />
      <Skeleton className="mt-8 h-64 rounded-xl" />
    </div>
  );
}

function RangePicker({ range }: { range: AnalyticsRange }) {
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

function StatCard({
  label,
  value,
  change,
  range,
  format,
  icon,
}: {
  label: string;
  value: number;
  change: { previous: number; percent: number } | null;
  range: AnalyticsRange;
  format: (value: number) => string;
  icon: React.ReactNode;
}) {
  const { label: rangeLabel, period } = ANALYTICS_RANGE_TEXT[range];

  return (
    <Card>
      <CardContent>
        <div className="flex items-center justify-between text-muted-foreground">
          <h2 className="text-sm font-medium">{label}</h2>
          {icon}
        </div>
        <p className="mt-2 text-3xl font-bold">{format(value)}</p>
        <p className="mt-1 text-xs text-muted-foreground">{rangeLabel}</p>
        {change && (
          <p className="mt-1 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">
              {change.percent > 0 && "+"}
              {change.percent}%
            </span>{" "}
            vs previous {period} ({format(change.previous)})
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function formatCount(count: number) {
  return count.toLocaleString("en-US");
}

export default function InstructorAnalytics({
  loaderData,
}: Route.ComponentProps) {
  const {
    range,
    hasCourses,
    revenue,
    buyers,
    students,
    changes,
    revenueChart,
    courses,
  } = loaderData;

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <nav className="mb-6 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground">
          Home
        </Link>
        <span className="mx-2">/</span>
        <span className="text-foreground">Analytics</span>
      </nav>

      <div className="mb-8">
        <h1 className="text-3xl font-bold">Analytics</h1>
        <p className="mt-1 text-muted-foreground">
          How your courses are performing
        </p>
      </div>

      {!hasCourses ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <GraduationCap className="mb-4 size-12 text-muted-foreground/50" />
          <h2 className="text-lg font-medium">No courses yet</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Create your first course to start seeing analytics here.
          </p>
          <Button asChild className="mt-4">
            <Link to="/instructor/new">
              <Plus className="mr-2 size-4" />
              Create Course
            </Link>
          </Button>
        </div>
      ) : (
        <>
          <RangePicker range={range} />

          <div className="mb-8 grid gap-6 lg:grid-cols-3">
            <StatCard
              label="Revenue"
              value={revenue}
              change={changes.revenue}
              range={range}
              format={formatRevenue}
              icon={<DollarSign className="size-4" />}
            />
            <StatCard
              label="Buyers"
              value={buyers}
              change={changes.buyers}
              range={range}
              format={formatCount}
              icon={<ShoppingCart className="size-4" />}
            />
            <StatCard
              label="Students"
              value={students}
              change={changes.students}
              range={range}
              format={formatCount}
              icon={<Users className="size-4" />}
            />
          </div>

          <Card className="mb-8">
            <CardContent>
              <h2 className="text-xl font-semibold">Revenue over time</h2>
              {revenue === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <BarChart3 className="mb-4 size-10 text-muted-foreground/50" />
                  <h3 className="font-medium">
                    {buyers === 0 ? "No sales" : "No revenue"}{" "}
                    {range === "all" ? "yet" : "in this period"}
                  </h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {range === "all"
                      ? "Revenue will appear here once someone pays for a course."
                      : "Try a longer date range."}
                  </p>
                </div>
              ) : (
                <RevenueChart {...revenueChart} />
              )}
            </CardContent>
          </Card>

          <h2 className="text-xl font-semibold">Courses</h2>
          <p className="mb-4 mt-1 text-sm text-muted-foreground">
            Revenue, buyers and students:{" "}
            {ANALYTICS_RANGE_TEXT[range].label.toLowerCase()}. Average rating:
            all time.
          </p>
          {courses.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border py-12 text-center">
              <BarChart3 className="mb-4 size-10 text-muted-foreground/50" />
              <h3 className="font-medium">Nothing to report yet</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Your drafts will appear here once they're published.
              </p>
            </div>
          ) : (
            <Card className="py-0">
              <CardContent className="overflow-x-auto px-0">
                <table className="w-full whitespace-nowrap text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th scope="col" className="px-4 py-3 font-medium">
                        Course
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-3 text-right font-medium"
                      >
                        Revenue
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-3 text-right font-medium"
                      >
                        Buyers
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-3 text-right font-medium"
                      >
                        Students
                      </th>
                      <th scope="col" className="px-4 py-3 font-medium">
                        Average rating (all time)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {courses.map((course) => (
                      <tr key={course.id} className="border-b last:border-0">
                        <th
                          scope="row"
                          className="min-w-48 whitespace-normal px-4 py-3 text-left font-medium"
                        >
                          {course.title}
                          {course.status !== CourseStatus.Published && (
                            <span className="ml-2 text-xs font-normal capitalize text-muted-foreground">
                              {course.status}
                            </span>
                          )}
                        </th>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {course.revenue === 0 ? (
                            <span className="text-muted-foreground">
                              No revenue
                            </span>
                          ) : (
                            formatRevenue(course.revenue)
                          )}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {course.buyers === 0 ? (
                            <span className="text-muted-foreground">
                              No buyers
                            </span>
                          ) : (
                            formatCount(course.buyers)
                          )}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {course.students === 0 ? (
                            <span className="text-muted-foreground">
                              No students
                            </span>
                          ) : (
                            formatCount(course.students)
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StarRating
                            average={course.rating.average}
                            count={course.rating.count}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let message = "An unexpected error occurred while loading your analytics.";

  if (isRouteErrorResponse(error)) {
    if (error.status === 401) {
      title = "Sign in required";
    } else if (error.status === 403) {
      title = "Access denied";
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
