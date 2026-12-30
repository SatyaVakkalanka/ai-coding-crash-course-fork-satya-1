import { TrendingDown } from "lucide-react";
import type { CourseFunnel } from "~/services/analyticsService";
import { cn } from "~/lib/utils";
import { NumberCell, NumberHeader, formatCount } from "~/components/analytics";
import { Card, CardContent } from "~/components/ui/card";

const REACHED_COLOR = "bg-chart-2";
// The dark theme's chart-1 is too dim against the card.
const DROPPED_OFF_COLOR = "bg-chart-1 dark:bg-chart-5";

/**
 * The share of all students who reached a lesson, with those who dropped off
 * there at the end. Decorative: the same numbers are in the table's cells.
 */
function FunnelBar({
  reached,
  droppedOff,
  students,
}: {
  reached: number;
  droppedOff: number;
  students: number;
}) {
  return (
    <div
      aria-hidden="true"
      className="mt-2 flex h-2 gap-px overflow-hidden rounded-sm bg-muted"
    >
      <div
        className={REACHED_COLOR}
        style={{ width: `${((reached - droppedOff) / students) * 100}%` }}
      />
      <div
        className={DROPPED_OFF_COLOR}
        style={{ width: `${(droppedOff / students) * 100}%` }}
      />
    </div>
  );
}

function LegendItem({
  className,
  children,
}: {
  className: string;
  children: React.ReactNode;
}) {
  return (
    <span className="flex items-center gap-2">
      <span className={cn("size-3 shrink-0 rounded-sm", className)} />
      {children}
    </span>
  );
}

/**
 * How many students reached and dropped off at each lesson, by module. Expects
 * at least one student and one lesson; callers render their own empty state.
 */
export function LessonFunnel({
  students,
  neverStarted,
  biggestDropOff,
  modules,
}: CourseFunnel) {
  return (
    <Card className="py-0">
      <CardContent className="overflow-x-auto px-0">
        <div
          aria-hidden="true"
          className="flex flex-wrap gap-x-6 gap-y-2 px-4 pt-4 text-xs text-muted-foreground"
        >
          <LegendItem className={REACHED_COLOR}>
            Reached the lesson and didn't drop off there
          </LegendItem>
          <LegendItem className={DROPPED_OFF_COLOR}>
            Dropped off there
          </LegendItem>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th scope="col" className="w-full px-4 py-3 font-medium">
                Lesson
              </th>
              <NumberHeader>Reached</NumberHeader>
              <NumberHeader>Dropped off</NumberHeader>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b">
              <th scope="row" className="px-4 py-3 text-left font-medium">
                Never started
                <FunnelBar
                  reached={neverStarted}
                  droppedOff={neverStarted}
                  students={students}
                />
              </th>
              <td className="px-4 py-3 text-right text-muted-foreground">—</td>
              <NumberCell value={neverStarted} format={formatCount} />
            </tr>
          </tbody>
          {modules.map((module) => (
            <tbody key={module.id} className="border-b last:border-0">
              <tr className="bg-muted/50">
                <th
                  scope="rowgroup"
                  colSpan={3}
                  className="px-4 py-2 text-left font-semibold"
                >
                  {module.title}
                </th>
              </tr>
              {module.lessons.map((lesson) => {
                const isBiggest = lesson.id === biggestDropOff?.id;
                return (
                  <tr
                    key={lesson.id}
                    className={cn(
                      isBiggest && "bg-chart-1/10 dark:bg-chart-5/15"
                    )}
                  >
                    <th scope="row" className="px-4 py-3 text-left font-normal">
                      <span className={cn(isBiggest && "font-semibold")}>
                        {lesson.title}
                      </span>
                      {isBiggest && (
                        <span className="ml-2 inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-foreground/30 px-2 py-0.5 text-xs font-medium">
                          <TrendingDown aria-hidden="true" className="size-3" />
                          Biggest drop-off
                        </span>
                      )}
                      <FunnelBar {...lesson} students={students} />
                    </th>
                    <NumberCell value={lesson.reached} format={formatCount} />
                    <NumberCell
                      value={lesson.droppedOff}
                      format={formatCount}
                    />
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </CardContent>
    </Card>
  );
}
