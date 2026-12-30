import { Link, data } from "react-router";
import { GraduationCap, Plus } from "lucide-react";
import type { Route } from "./+types/instructor.analytics";
import { getInstructorOverview } from "~/services/analyticsService";
import { getUserById } from "~/services/userService";
import { getCurrentUserId } from "~/lib/session";
import {
  ANALYTICS_RANGE_TEXT,
  analyticsRangeSchema,
  type AnalyticsRange,
} from "~/lib/analytics-range";
import { formatRevenue } from "~/lib/utils";
import { CourseStatus, UserRole } from "~/db/schema";
import {
  AnalyticsError,
  CompletionRate,
  EmptyRangeState,
  EmptyState,
  HeadlineStats,
  RangePicker,
  formatCount,
} from "~/components/analytics";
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
      <div className="mt-8 grid gap-6 lg:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
      <Skeleton className="mt-8 h-80 rounded-xl" />
      <Skeleton className="mt-8 h-64 rounded-xl" />
    </div>
  );
}

function NumberHeader({ children }: { children: React.ReactNode }) {
  return (
    <th scope="col" className="px-4 py-3 text-right font-medium">
      {children}
    </th>
  );
}

function NumberCell({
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

function TopBuyers({
  buyers,
  range,
}: {
  buyers: Route.ComponentProps["loaderData"]["topBuyers"];
  range: AnalyticsRange;
}) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-semibold">Top buyers</h2>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">
        Who spent the most on your courses:{" "}
        {ANALYTICS_RANGE_TEXT[range].label.toLowerCase()}.
        {buyers.length > 0 && " Email them to offer further support."}
      </p>
      {buyers.length === 0 ? (
        <EmptyRangeState
          missing="No paid purchases"
          range={range}
          className="rounded-xl border"
        >
          Your biggest buyers will appear here once someone pays for a course.
        </EmptyRangeState>
      ) : (
        <Card className="py-0">
          <CardContent className="overflow-x-auto px-0">
            <table className="w-full whitespace-nowrap text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <NumberHeader>Rank</NumberHeader>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Buyer
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Email
                  </th>
                  <NumberHeader>Total spent</NumberHeader>
                  <NumberHeader>Purchases</NumberHeader>
                  <NumberHeader>Seats</NumberHeader>
                </tr>
              </thead>
              <tbody>
                {buyers.map((buyer, index) => (
                  <tr key={buyer.id} className="border-b last:border-0">
                    <td className="w-0 px-4 py-3 text-right tabular-nums text-muted-foreground">
                      {index + 1}
                    </td>
                    <th scope="row" className="px-4 py-3 text-left font-medium">
                      {buyer.name}
                    </th>
                    <td className="px-4 py-3">
                      <a
                        href={`mailto:${buyer.email}`}
                        className="text-primary underline underline-offset-4"
                      >
                        {buyer.email}
                      </a>
                    </td>
                    <NumberCell value={buyer.spent} format={formatRevenue} />
                    <NumberCell value={buyer.purchases} format={formatCount} />
                    <NumberCell value={buyer.seats} format={formatCount} />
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

export default function InstructorAnalytics({
  loaderData,
}: Route.ComponentProps) {
  const {
    range,
    hasCourses,
    revenue,
    buyers,
    revenueChart,
    topBuyers,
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

          <div className="mb-8 grid gap-6 lg:grid-cols-2 xl:grid-cols-4">
            <HeadlineStats {...loaderData} />
          </div>

          <Card className="mb-8">
            <CardContent>
              <h2 className="text-xl font-semibold">Revenue over time</h2>
              {revenue === 0 ? (
                <EmptyRangeState
                  missing={buyers === 0 ? "No sales" : "No revenue"}
                  range={range}
                >
                  Revenue will appear here once someone pays for a course.
                </EmptyRangeState>
              ) : (
                <RevenueChart {...revenueChart} />
              )}
            </CardContent>
          </Card>

          <h2 className="text-xl font-semibold">Courses</h2>
          <p className="mb-4 mt-1 text-sm text-muted-foreground">
            Revenue, buyers and students:{" "}
            {ANALYTICS_RANGE_TEXT[range].label.toLowerCase()}. Completion rate
            and average rating: all time.
          </p>
          {courses.length === 0 ? (
            <EmptyState
              title="Nothing to report yet"
              className="rounded-xl border"
            >
              Your drafts will appear here once they're published.
            </EmptyState>
          ) : (
            <Card className="py-0">
              <CardContent className="overflow-x-auto px-0">
                <table className="w-full whitespace-nowrap text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th scope="col" className="px-4 py-3 font-medium">
                        Course
                      </th>
                      <NumberHeader>Revenue</NumberHeader>
                      <NumberHeader>Buyers</NumberHeader>
                      <NumberHeader>Students</NumberHeader>
                      <NumberHeader>Completion rate (all time)</NumberHeader>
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
                          <Link
                            to={`/instructor/${course.id}/analytics?range=${range}`}
                            className="text-primary underline underline-offset-4"
                          >
                            {course.title}
                          </Link>
                          {course.status !== CourseStatus.Published && (
                            <span className="ml-2 text-xs font-normal capitalize text-muted-foreground">
                              {course.status}
                            </span>
                          )}
                        </th>
                        <NumberCell
                          value={course.revenue}
                          format={formatRevenue}
                          empty="No revenue"
                        />
                        <NumberCell
                          value={course.buyers}
                          format={formatCount}
                          empty="No buyers"
                        />
                        <NumberCell
                          value={course.students}
                          format={formatCount}
                          empty="No students"
                        />
                        <td className="px-4 py-3 text-right tabular-nums">
                          <CompletionRate completion={course.completion} />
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

          <TopBuyers buyers={topBuyers} range={range} />
        </>
      )}
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <AnalyticsError error={error} />;
}
