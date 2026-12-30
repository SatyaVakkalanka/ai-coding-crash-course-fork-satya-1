import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import type { AnalyticsRange } from "~/lib/analytics-range";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

// Import after mock so the module picks up our test db
import { getCourseAnalytics, getInstructorOverview } from "./analyticsService";

function createUser(name: string, role = schema.UserRole.Student) {
  return testDb
    .insert(schema.users)
    .values({ name, email: `${name.toLowerCase()}@example.com`, role })
    .returning()
    .get();
}

function createCourse(
  title: string,
  options: { instructorId?: number; status?: schema.CourseStatus } = {}
) {
  return testDb
    .insert(schema.courses)
    .values({
      title,
      slug: title.toLowerCase().replaceAll(" ", "-"),
      description: "Another course",
      salesCopy: "Sales copy for another course.",
      instructorId: options.instructorId ?? base.instructor.id,
      categoryId: base.category.id,
      status: options.status ?? schema.CourseStatus.Published,
    })
    .returning()
    .get();
}

function purchase(
  userId: number,
  courseId: number,
  amountPaid: number,
  createdAt?: string
) {
  return testDb
    .insert(schema.purchases)
    .values({ userId, courseId, amountPaid, country: "US", createdAt })
    .returning()
    .get();
}

/** Makes a purchase a team purchase, with the first seat optionally redeemed. */
function addSeats(
  teamPurchase: ReturnType<typeof purchase>,
  count: number,
  redeemedByUserId: number | null = null
) {
  const team = testDb.insert(schema.teams).values({}).returning().get();
  for (let seat = 1; seat <= count; seat++) {
    testDb
      .insert(schema.coupons)
      .values({
        teamId: team.id,
        courseId: teamPurchase.courseId,
        code: `PURCHASE-${teamPurchase.id}-SEAT-${seat}`,
        purchaseId: teamPurchase.id,
        redeemedByUserId: seat === 1 ? redeemedByUserId : null,
      })
      .run();
  }
}

function enroll(userId: number, courseId: number, enrolledAt?: string) {
  testDb
    .insert(schema.enrollments)
    .values({ userId, courseId, enrolledAt })
    .run();
}

/** Adds a module holding the given number of lessons. */
function addLessons(courseId: number, count: number, position = 1) {
  const module = testDb
    .insert(schema.modules)
    .values({ courseId, title: `Module ${position}`, position })
    .returning()
    .get();
  return Array.from({ length: count }, (_, index) =>
    testDb
      .insert(schema.lessons)
      .values({
        moduleId: module.id,
        title: `Lesson ${position}.${index + 1}`,
        position: index + 1,
      })
      .returning()
      .get()
  );
}

function progress(
  userId: number,
  lessons: { id: number }[],
  status = schema.LessonProgressStatus.Completed,
  completedAt?: string
) {
  for (const lesson of lessons) {
    testDb
      .insert(schema.lessonProgress)
      .values({ userId, lessonId: lesson.id, status, completedAt })
      .run();
  }
}

function rate(userId: number, courseId: number, rating: number) {
  testDb
    .insert(schema.courseRatings)
    .values({ userId, courseId, rating })
    .run();
}

function addQuiz(lessonId: number, title = "Quiz") {
  return testDb
    .insert(schema.quizzes)
    .values({ lessonId, title, passingScore: 0.7 })
    .returning()
    .get();
}

function attempt(
  userId: number,
  quizId: number,
  passed: boolean,
  attemptedAt?: string
) {
  testDb
    .insert(schema.quizAttempts)
    .values({ userId, quizId, passed, score: passed ? 1 : 0, attemptedAt })
    .run();
}

function watch(userId: number, lessonId: number, createdAt: string) {
  testDb
    .insert(schema.videoWatchEvents)
    .values({
      userId,
      lessonId,
      eventType: "play",
      positionSeconds: 0,
      createdAt,
    })
    .run();
}

beforeEach(() => {
  testDb = createTestDb();
  base = seedBaseData(testDb);
});

describe("getInstructorOverview", () => {
  it("adds up what was paid for the instructor's courses", () => {
    const second = createCourse("Second Course");
    purchase(base.user.id, base.course.id, 4999);
    purchase(base.user.id, second.id, 2500);

    expect(getInstructorOverview(base.instructor.id, "all").revenue).toBe(7499);
  });

  it("ignores another instructor's sales, even to the same buyer", () => {
    const rival = createUser("Rival", schema.UserRole.Instructor);
    const rivalCourse = createCourse("Rival Course", {
      instructorId: rival.id,
    });
    purchase(base.user.id, base.course.id, 4999);
    purchase(base.user.id, rivalCourse.id, 9900);

    expect(getInstructorOverview(base.instructor.id, "all").revenue).toBe(4999);
  });

  it("counts a repeat buyer once", () => {
    const second = createCourse("Second Course");
    const other = createUser("Other");
    purchase(base.user.id, base.course.id, 4999);
    purchase(base.user.id, second.id, 2500);
    purchase(other.id, base.course.id, 4999);

    expect(getInstructorOverview(base.instructor.id, "all").buyers).toBe(2);
  });

  it("counts someone enrolled in several courses as one student", () => {
    const second = createCourse("Second Course");
    const other = createUser("Other");
    enroll(base.user.id, base.course.id);
    enroll(base.user.id, second.id);
    enroll(other.id, second.id);

    expect(getInstructorOverview(base.instructor.id, "all").students).toBe(2);
  });

  it("counts a team purchase in full, from a buyer who is not a student", () => {
    const seatHolder = createUser("Holder");
    const boss = createUser("Boss");
    const teamPurchase = purchase(boss.id, base.course.id, 5 * 4999);
    addSeats(teamPurchase, 5, seatHolder.id);
    enroll(seatHolder.id, base.course.id);

    expect(getInstructorOverview(base.instructor.id, "all")).toMatchObject({
      revenue: 24995,
      buyers: 1,
      students: 1,
    });
  });

  it("keeps the sale but not the student when a buyer has unenrolled", () => {
    // Unenrolling deletes the enrolment and leaves the purchase.
    purchase(base.user.id, base.course.id, 4999);

    expect(getInstructorOverview(base.instructor.id, "all")).toMatchObject({
      revenue: 4999,
      buyers: 1,
      students: 0,
    });
  });

  it("breaks revenue, buyers, students and rating down by course, best seller first", () => {
    const second = createCourse("Second Course");
    const other = createUser("Other");
    purchase(base.user.id, base.course.id, 1000);
    purchase(base.user.id, second.id, 3000);
    purchase(other.id, second.id, 3000);
    // A repeat purchase is still one buyer.
    purchase(other.id, second.id, 500);
    enroll(base.user.id, base.course.id);
    enroll(base.user.id, second.id);
    enroll(other.id, second.id);
    rate(base.user.id, second.id, 5);
    rate(other.id, second.id, 4);

    expect(getInstructorOverview(base.instructor.id, "all").courses).toEqual([
      {
        id: second.id,
        title: "Second Course",
        status: schema.CourseStatus.Published,
        revenue: 6500,
        buyers: 2,
        students: 2,
        completion: null,
        biggestDropOff: null,
        rating: { average: 4.5, count: 2 },
      },
      {
        id: base.course.id,
        title: "Test Course",
        status: schema.CourseStatus.Published,
        revenue: 1000,
        buyers: 1,
        students: 1,
        completion: null,
        biggestDropOff: null,
        rating: { average: null, count: 0 },
      },
    ]);
  });

  it("lists published and archived courses, but drafts only once they have a student or a sale", () => {
    const { Archived, Draft } = schema.CourseStatus;
    createCourse("Archived", { status: Archived });
    createCourse("Empty Draft", { status: Draft });
    const sold = createCourse("Sold Draft", { status: Draft });
    const joined = createCourse("Joined Draft", { status: Draft });
    purchase(base.user.id, sold.id, 0);
    enroll(base.user.id, joined.id);

    const titles = getInstructorOverview(base.instructor.id, "all").courses.map(
      (course) => course.title
    );

    expect(titles.sort()).toEqual([
      "Archived",
      "Joined Draft",
      "Sold Draft",
      "Test Course",
    ]);
  });

  it("leaves another instructor's courses, students and ratings out", () => {
    const rival = createUser("Rival", schema.UserRole.Instructor);
    const rivalCourse = createCourse("Rival Course", {
      instructorId: rival.id,
    });
    enroll(base.user.id, rivalCourse.id);
    rate(base.user.id, rivalCourse.id, 1);

    const overview = getInstructorOverview(base.instructor.id, "all");

    expect(overview.students).toBe(0);
    expect(overview.courses.map((course) => course.title)).toEqual([
      "Test Course",
    ]);
    expect(overview.courses[0].rating.count).toBe(0);
  });

  it("tells an instructor with no courses apart from one with only empty drafts", () => {
    const newcomer = createUser("Newcomer", schema.UserRole.Instructor);
    expect(getInstructorOverview(newcomer.id, "all")).toEqual({
      hasCourses: false,
      revenue: 0,
      buyers: 0,
      students: 0,
      changes: { revenue: null, buyers: null, students: null },
      completion: null,
      revenueChart: { unit: "month", bars: [] },
      topBuyers: [],
      courses: [],
    });

    createCourse("First Draft", {
      instructorId: newcomer.id,
      status: schema.CourseStatus.Draft,
    });
    expect(getInstructorOverview(newcomer.id, "all")).toMatchObject({
      hasCourses: true,
      courses: [],
    });
  });
});

describe("getInstructorOverview date ranges", () => {
  // A Wednesday.
  const now = new Date("2026-12-30T15:00:00.000Z");

  it.each([
    // Each range includes today, so 30 days reaches back 29 days before it.
    ["30d", "2026-12-01T00:00:00.000Z", "2026-11-30T23:59:59.999Z"],
    ["90d", "2026-10-02T00:00:00.000Z", "2026-10-01T23:59:59.999Z"],
    ["12m", "2025-12-31T00:00:00.000Z", "2025-12-30T23:59:59.999Z"],
  ] as const)(
    "starts %s at midnight UTC on its first day",
    (range, firstInside, lastOutside) => {
      const outsider = createUser("Outsider");
      purchase(base.user.id, base.course.id, 1000, firstInside);
      enroll(base.user.id, base.course.id, firstInside);
      purchase(outsider.id, base.course.id, 7000, lastOutside);
      enroll(outsider.id, base.course.id, lastOutside);

      const overview = getInstructorOverview(base.instructor.id, range, now);

      expect(overview).toMatchObject({ revenue: 1000, buyers: 1, students: 1 });
      expect(overview.courses[0]).toMatchObject({
        revenue: 1000,
        buyers: 1,
        students: 1,
      });
    }
  );

  it("includes the whole of today in UTC and nothing after it", () => {
    purchase(base.user.id, base.course.id, 1000, "2026-12-30T23:59:59.999Z");
    purchase(base.user.id, base.course.id, 7000, "2026-12-31T00:00:00.000Z");

    // Already the 31st east of Greenwich; the range still ends on the UTC day.
    const lateEvening = new Date("2026-12-31T01:30:00.000+02:00");

    expect(
      getInstructorOverview(base.instructor.id, "30d", lateEvening).revenue
    ).toBe(1000);
  });

  it("counts everything up to today for all time", () => {
    purchase(base.user.id, base.course.id, 1000, "2019-03-04T00:00:00.000Z");
    purchase(base.user.id, base.course.id, 2000, "2026-12-30T09:00:00.000Z");

    expect(getInstructorOverview(base.instructor.id, "all", now).revenue).toBe(
      3000
    );
  });

  it("lists the same courses whatever the range, with all-time ratings", () => {
    const draft = createCourse("Old Draft", {
      status: schema.CourseStatus.Draft,
    });
    const joined = createCourse("Joined Draft", {
      status: schema.CourseStatus.Draft,
    });
    purchase(base.user.id, draft.id, 5000, "2020-01-01T00:00:00.000Z");
    enroll(base.user.id, joined.id, "2020-01-01T00:00:00.000Z");
    testDb
      .insert(schema.courseRatings)
      .values({
        userId: base.user.id,
        courseId: draft.id,
        rating: 4,
        createdAt: "2020-01-02T00:00:00.000Z",
      })
      .run();

    const { courses } = getInstructorOverview(base.instructor.id, "30d", now);

    expect(courses.map((course) => course.title).sort()).toEqual([
      "Joined Draft",
      "Old Draft",
      "Test Course",
    ]);
    expect(courses.find((course) => course.id === draft.id)).toMatchObject({
      revenue: 0,
      buyers: 0,
      students: 0,
      rating: { average: 4, count: 1 },
    });
  });

  it("compares with the equally long period immediately before", () => {
    const other = createUser("Other");
    const third = createUser("Third");
    // Previous period: 1 to 30 November.
    purchase(other.id, base.course.id, 9999, "2026-10-31T23:59:59.999Z");
    purchase(base.user.id, base.course.id, 1000, "2026-11-01T00:00:00.000Z");
    purchase(other.id, base.course.id, 3000, "2026-11-30T23:59:59.999Z");
    enroll(base.user.id, base.course.id, "2026-11-15T00:00:00.000Z");
    // Current period: 1 to 30 December.
    purchase(third.id, base.course.id, 5000, "2026-12-01T00:00:00.000Z");
    enroll(other.id, base.course.id, "2026-12-02T00:00:00.000Z");
    enroll(third.id, base.course.id, "2026-12-03T00:00:00.000Z");

    expect(
      getInstructorOverview(base.instructor.id, "30d", now).changes
    ).toEqual({
      revenue: { previous: 4000, percent: 25 },
      buyers: { previous: 2, percent: -50 },
      students: { previous: 1, percent: 100 },
    });
  });

  it("compares 12 months with the 12 months before", () => {
    // The range starts on 31 December 2025, so the previous one is
    // 31 December 2024 to 30 December 2025.
    purchase(base.user.id, base.course.id, 9999, "2024-12-30T23:59:59.999Z");
    purchase(base.user.id, base.course.id, 1000, "2024-12-31T00:00:00.000Z");
    purchase(base.user.id, base.course.id, 1000, "2025-12-30T23:59:59.999Z");
    purchase(base.user.id, base.course.id, 3000, "2025-12-31T00:00:00.000Z");

    expect(
      getInstructorOverview(base.instructor.id, "12m", now).changes.revenue
    ).toEqual({ previous: 2000, percent: 50 });
  });

  it("hides the change only for the figures whose previous value was zero", () => {
    purchase(base.user.id, base.course.id, 0, "2026-11-10T00:00:00.000Z");
    purchase(base.user.id, base.course.id, 5000, "2026-12-10T00:00:00.000Z");
    enroll(base.user.id, base.course.id, "2026-12-10T00:00:00.000Z");

    expect(
      getInstructorOverview(base.instructor.id, "30d", now).changes
    ).toEqual({
      revenue: null,
      buyers: { previous: 1, percent: 0 },
      students: null,
    });
  });

  it("hides every change for all time", () => {
    purchase(base.user.id, base.course.id, 5000, "2020-01-01T00:00:00.000Z");
    enroll(base.user.id, base.course.id, "2020-01-01T00:00:00.000Z");

    expect(
      getInstructorOverview(base.instructor.id, "all", now).changes
    ).toEqual({ revenue: null, buyers: null, students: null });
  });
});

describe("getInstructorOverview revenue chart", () => {
  // A Wednesday.
  const now = new Date("2026-12-30T15:00:00.000Z");

  function getChart(range: AnalyticsRange) {
    return getInstructorOverview(base.instructor.id, range, now).revenueChart;
  }

  it("has a bar for each of the last 30 days, with zero for days without sales", () => {
    purchase(base.user.id, base.course.id, 1000, "2026-12-01T00:00:00.000Z");
    purchase(base.user.id, base.course.id, 2000, "2026-12-30T00:00:00.000Z");
    purchase(base.user.id, base.course.id, 500, "2026-12-30T23:59:59.999Z");

    const chart = getChart("30d");

    expect(chart.unit).toBe("day");
    expect(chart.bars).toHaveLength(30);
    expect(chart.bars[0]).toEqual({ start: "2026-12-01", revenue: 1000 });
    expect(chart.bars[1]).toEqual({ start: "2026-12-02", revenue: 0 });
    expect(chart.bars[28]).toEqual({ start: "2026-12-29", revenue: 0 });
    expect(chart.bars[29]).toEqual({ start: "2026-12-30", revenue: 2500 });
  });

  it("has weekly bars starting on Mondays for 90 days", () => {
    // The range starts on Friday 2 October, part-way through its first week.
    purchase(base.user.id, base.course.id, 9999, "2026-10-01T12:00:00.000Z");
    purchase(base.user.id, base.course.id, 1000, "2026-10-02T12:00:00.000Z");
    purchase(base.user.id, base.course.id, 2000, "2026-10-04T23:59:59.999Z");
    purchase(base.user.id, base.course.id, 4000, "2026-10-05T00:00:00.000Z");

    const chart = getChart("90d");

    expect(chart.unit).toBe("week");
    expect(chart.bars).toHaveLength(14);
    expect(chart.bars.slice(0, 3)).toEqual([
      { start: "2026-09-28", revenue: 3000 },
      { start: "2026-10-05", revenue: 4000 },
      { start: "2026-10-12", revenue: 0 },
    ]);
    expect(chart.bars[13]).toEqual({ start: "2026-12-28", revenue: 0 });
  });

  it("has monthly bars for 12 months", () => {
    purchase(base.user.id, base.course.id, 1000, "2026-01-31T23:59:59.999Z");
    purchase(base.user.id, base.course.id, 2000, "2026-02-01T00:00:00.000Z");
    purchase(base.user.id, base.course.id, 4000, "2026-02-28T12:00:00.000Z");

    const chart = getChart("12m");

    expect(chart.unit).toBe("month");
    // The range starts on 31 December 2025, so that month has a bar too.
    expect(chart.bars).toHaveLength(13);
    expect(chart.bars.slice(0, 4)).toEqual([
      { start: "2025-12-01", revenue: 0 },
      { start: "2026-01-01", revenue: 1000 },
      { start: "2026-02-01", revenue: 6000 },
      { start: "2026-03-01", revenue: 0 },
    ]);
    expect(chart.bars[12]).toEqual({ start: "2026-12-01", revenue: 0 });
  });

  it("has monthly bars from the instructor's first purchase for all time", () => {
    const rival = createUser("Rival", schema.UserRole.Instructor);
    const rivalCourse = createCourse("Rival Course", {
      instructorId: rival.id,
    });
    purchase(base.user.id, rivalCourse.id, 9900, "2020-01-01T00:00:00.000Z");
    purchase(base.user.id, base.course.id, 1000, "2026-10-31T12:00:00.000Z");

    expect(getChart("all")).toEqual({
      unit: "month",
      bars: [
        { start: "2026-10-01", revenue: 1000 },
        { start: "2026-11-01", revenue: 0 },
        { start: "2026-12-01", revenue: 0 },
      ],
    });
  });

  it("has no bars for all time before the first purchase", () => {
    expect(getChart("all").bars).toEqual([]);
  });
});

describe("getInstructorOverview top buyers", () => {
  const now = new Date("2026-12-30T15:00:00.000Z");

  function getTopBuyers(range: AnalyticsRange = "all") {
    return getInstructorOverview(base.instructor.id, range, now).topBuyers;
  }

  it("ranks buyers by their total spend, whether or not they are enrolled", () => {
    const second = createCourse("Second Course");
    const amy = createUser("Amy");
    const ben = createUser("Ben");
    purchase(amy.id, base.course.id, 5000, "2026-12-01T12:00:00.000Z");
    purchase(ben.id, base.course.id, 3000, "2026-12-02T12:00:00.000Z");
    purchase(ben.id, second.id, 4000, "2026-12-03T12:00:00.000Z");
    enroll(amy.id, base.course.id);

    expect(getTopBuyers()).toEqual([
      {
        id: ben.id,
        name: "Ben",
        email: "ben@example.com",
        spent: 7000,
        purchases: 2,
        seats: 2,
      },
      {
        id: amy.id,
        name: "Amy",
        email: "amy@example.com",
        spent: 5000,
        purchases: 1,
        seats: 1,
      },
    ]);
  });

  it("counts one seat per individual purchase and every coupon of a team purchase", () => {
    const boss = createUser("Boss");
    const holder = createUser("Holder");
    purchase(boss.id, base.course.id, 1000, "2026-12-01T12:00:00.000Z");
    addSeats(
      purchase(boss.id, base.course.id, 5000, "2026-12-02T12:00:00.000Z"),
      5,
      holder.id
    );
    addSeats(
      purchase(boss.id, base.course.id, 3000, "2026-12-03T12:00:00.000Z"),
      3
    );

    expect(getTopBuyers()).toMatchObject([
      { name: "Boss", spent: 9000, purchases: 3, seats: 9 },
    ]);
  });

  it("leaves out buyers who spent nothing", () => {
    const freebie = createUser("Freebie");
    purchase(freebie.id, base.course.id, 0, "2026-12-01T12:00:00.000Z");

    expect(getTopBuyers()).toEqual([]);
  });

  it("puts the more recent purchase first when buyers spent the same", () => {
    const amy = createUser("Amy");
    const ben = createUser("Ben");
    const cat = createUser("Cat");
    purchase(amy.id, base.course.id, 5000, "2026-12-02T12:00:00.000Z");
    purchase(ben.id, base.course.id, 5000, "2026-12-03T12:00:00.000Z");
    purchase(cat.id, base.course.id, 2500, "2026-12-01T12:00:00.000Z");
    purchase(cat.id, base.course.id, 2500, "2026-12-04T12:00:00.000Z");

    expect(getTopBuyers().map((buyer) => buyer.name)).toEqual([
      "Cat",
      "Ben",
      "Amy",
    ]);
  });

  it("lists no more than 10 buyers", () => {
    for (let n = 1; n <= 11; n++) {
      const buyer = createUser(`Buyer${n}`);
      purchase(buyer.id, base.course.id, n * 100, "2026-12-01T12:00:00.000Z");
    }

    const topBuyers = getTopBuyers();

    expect(topBuyers).toHaveLength(10);
    expect(topBuyers[0].name).toBe("Buyer11");
    expect(topBuyers[9].name).toBe("Buyer2");
  });

  it("counts only what was bought in the range", () => {
    const amy = createUser("Amy");
    const ben = createUser("Ben");
    const old = createUser("Old");
    purchase(amy.id, base.course.id, 9000, "2026-11-30T23:59:59.999Z");
    purchase(amy.id, base.course.id, 1000, "2026-12-01T00:00:00.000Z");
    purchase(ben.id, base.course.id, 2000, "2026-12-30T23:59:59.999Z");
    purchase(old.id, base.course.id, 8000, "2026-11-01T12:00:00.000Z");

    expect(getTopBuyers("30d")).toMatchObject([
      { name: "Ben", spent: 2000, purchases: 1, seats: 1 },
      { name: "Amy", spent: 1000, purchases: 1, seats: 1 },
    ]);
    expect(getTopBuyers("all")).toMatchObject([
      { name: "Amy", spent: 10000, purchases: 2, seats: 2 },
      { name: "Old", spent: 8000 },
      { name: "Ben", spent: 2000 },
    ]);
  });

  it("ignores what a buyer spent with other instructors", () => {
    const rival = createUser("Rival", schema.UserRole.Instructor);
    const rivalCourse = createCourse("Rival Course", {
      instructorId: rival.id,
    });
    const amy = createUser("Amy");
    const ben = createUser("Ben");
    const outsider = createUser("Outsider");
    purchase(amy.id, base.course.id, 1000, "2026-12-01T12:00:00.000Z");
    addSeats(
      purchase(amy.id, rivalCourse.id, 9900, "2026-12-01T12:00:00.000Z"),
      4
    );
    purchase(ben.id, base.course.id, 2000, "2026-12-01T12:00:00.000Z");
    purchase(outsider.id, rivalCourse.id, 9900, "2026-12-01T12:00:00.000Z");

    expect(getTopBuyers()).toMatchObject([
      { name: "Ben", spent: 2000, purchases: 1, seats: 1 },
      { name: "Amy", spent: 1000, purchases: 1, seats: 1 },
    ]);
  });
});

describe("getInstructorOverview completion", () => {
  function getCompletion() {
    return getInstructorOverview(base.instructor.id, "all").completion;
  }

  it("counts students who have completed every lesson, across modules", () => {
    const first = addLessons(base.course.id, 2, 1);
    const second = addLessons(base.course.id, 1, 2);
    const [finished, partial, started, idle] = [
      "Finished",
      "Partial",
      "Started",
      "Idle",
    ].map((name) => createUser(name));
    for (const student of [finished, partial, started, idle]) {
      enroll(student.id, base.course.id);
    }
    progress(finished.id, [...first, ...second]);
    progress(partial.id, first);
    progress(
      started.id,
      [...first, ...second],
      schema.LessonProgressStatus.InProgress
    );

    expect(getCompletion()).toEqual({ percent: 25, completed: 1, enrolled: 4 });
  });

  it("gives each course its own rate and pools the enrolments overall", () => {
    const second = createCourse("Second Course");
    const firstLessons = addLessons(base.course.id, 1);
    const secondLessons = addLessons(second.id, 2);
    // Finishes both courses, so counts as two completed enrolments.
    enroll(base.user.id, base.course.id);
    enroll(base.user.id, second.id);
    progress(base.user.id, [...firstLessons, ...secondLessons]);
    for (const name of ["Amy", "Ben", "Cat"]) {
      enroll(createUser(name).id, second.id);
    }

    const { completion, courses } = getInstructorOverview(
      base.instructor.id,
      "all"
    );

    expect(courses).toMatchObject([
      {
        title: "Second Course",
        completion: { percent: 25, completed: 1, enrolled: 4 },
      },
      {
        title: "Test Course",
        completion: { percent: 100, completed: 1, enrolled: 1 },
      },
    ]);
    // Averaging the two rates would give 63%.
    expect(completion).toEqual({ percent: 40, completed: 2, enrolled: 5 });
  });

  it("ignores the enrolment's completion date", () => {
    const lessons = addLessons(base.course.id, 1);
    const undated = createUser("Undated");
    testDb
      .insert(schema.enrollments)
      .values({
        userId: base.user.id,
        courseId: base.course.id,
        completedAt: "2026-01-01T00:00:00.000Z",
      })
      .run();
    enroll(undated.id, base.course.id);
    progress(undated.id, lessons);

    expect(getCompletion()).toEqual({ percent: 50, completed: 1, enrolled: 2 });
  });

  it("makes earlier finishers incomplete again when a lesson is added", () => {
    const lessons = addLessons(base.course.id, 1);
    enroll(base.user.id, base.course.id);
    progress(base.user.id, lessons);
    addLessons(base.course.id, 1, 2);

    expect(getCompletion()).toEqual({ percent: 0, completed: 0, enrolled: 1 });
  });

  it("has no rate for courses without lessons or students, and leaves them out overall", () => {
    const noLessons = createCourse("No Lessons");
    const noStudents = createCourse("No Students");
    addLessons(noStudents.id, 1);
    enroll(base.user.id, noLessons.id);
    expect(getCompletion()).toBeNull();

    const lessons = addLessons(base.course.id, 1);
    enroll(base.user.id, base.course.id);
    progress(base.user.id, lessons);

    const { completion, courses } = getInstructorOverview(
      base.instructor.id,
      "all"
    );
    expect(completion).toEqual({ percent: 100, completed: 1, enrolled: 1 });
    expect(courses).toMatchObject([
      { title: "No Lessons", completion: null },
      { title: "No Students", completion: null },
      { title: "Test Course", completion: { percent: 100 } },
    ]);
  });

  it("excludes students who have unenrolled, even if they finished", () => {
    // Unenrolling deletes the enrolment and leaves the lesson progress.
    const lessons = addLessons(base.course.id, 1);
    progress(createUser("Gone").id, lessons);
    enroll(base.user.id, base.course.id);

    expect(getCompletion()).toEqual({ percent: 0, completed: 0, enrolled: 1 });
  });

  it("does not follow the date range", () => {
    const now = new Date("2026-12-30T15:00:00.000Z");
    const lessons = addLessons(base.course.id, 1);
    enroll(base.user.id, base.course.id, "2020-01-01T00:00:00.000Z");
    progress(base.user.id, lessons);

    const overview = getInstructorOverview(base.instructor.id, "30d", now);

    const expected = { percent: 100, completed: 1, enrolled: 1 };
    expect(overview.students).toBe(0);
    expect(overview.completion).toEqual(expected);
    expect(overview.courses[0].completion).toEqual(expected);
  });
});

describe("getCourseAnalytics", () => {
  const now = new Date("2026-12-30T15:00:00.000Z");

  it("reports one course on its own, without the instructor's others", () => {
    const second = createCourse("Second Course");
    const boss = createUser("Boss");
    const lessons = addLessons(base.course.id, 1);
    const secondLessons = addLessons(second.id, 1);
    addSeats(purchase(boss.id, base.course.id, 9000), 3, base.user.id);
    purchase(base.user.id, base.course.id, 1000);
    purchase(base.user.id, base.course.id, 500);
    enroll(base.user.id, base.course.id);
    progress(base.user.id, lessons);
    rate(base.user.id, base.course.id, 4);

    purchase(boss.id, second.id, 7000);
    enroll(boss.id, second.id);
    progress(boss.id, secondLessons);
    rate(boss.id, second.id, 1);

    expect(getCourseAnalytics(base.course.id, "all")).toMatchObject({
      revenue: 10500,
      buyers: 2,
      students: 1,
      changes: { revenue: null, buyers: null, students: null },
      completion: { percent: 100, completed: 1, enrolled: 1 },
      rating: { average: 4, count: 1 },
      allTime: { buyers: 2, students: 1 },
    });
  });

  it("follows the date range and compares with the previous period, except for completion and rating", () => {
    const second = createCourse("Second Course");
    const other = createUser("Other");
    const lessons = addLessons(base.course.id, 1);
    // Previous period: 1 to 30 November.
    purchase(base.user.id, base.course.id, 2000, "2026-11-30T23:59:59.999Z");
    enroll(base.user.id, base.course.id, "2026-11-30T23:59:59.999Z");
    progress(base.user.id, lessons);
    rate(base.user.id, base.course.id, 5);
    purchase(other.id, second.id, 9000, "2026-11-15T00:00:00.000Z");
    // Current period: 1 to 30 December.
    purchase(other.id, base.course.id, 3000, "2026-12-01T00:00:00.000Z");
    enroll(other.id, base.course.id, "2026-12-01T00:00:00.000Z");

    expect(getCourseAnalytics(base.course.id, "30d", now)).toMatchObject({
      revenue: 3000,
      buyers: 1,
      students: 1,
      changes: {
        revenue: { previous: 2000, percent: 50 },
        buyers: { previous: 1, percent: 0 },
        students: { previous: 1, percent: 0 },
      },
      completion: { percent: 50, completed: 1, enrolled: 2 },
      rating: { average: 5, count: 1 },
      allTime: { buyers: 2, students: 2 },
    });
  });

  it("has zeros and no rates for a course with no students or sales", () => {
    addLessons(base.course.id, 1);

    expect(getCourseAnalytics(base.course.id, "30d", now)).toMatchObject({
      revenue: 0,
      buyers: 0,
      students: 0,
      changes: { revenue: null, buyers: null, students: null },
      completion: null,
      rating: { average: null, count: 0 },
      allTime: { buyers: 0, students: 0 },
    });
  });
});

describe("getCourseAnalytics funnel", () => {
  const now = new Date("2026-12-30T15:00:00.000Z");

  function getFunnel(courseId = base.course.id) {
    return getCourseAnalytics(courseId, "30d", now).funnel;
  }

  /** Lesson title to how many students reached it, in funnel order. */
  function getReached() {
    return getFunnel().modules.flatMap((module) =>
      module.lessons.map((lesson) => [lesson.title, lesson.reached])
    );
  }

  it("groups lessons by module, ordered by module position then lesson position", () => {
    // Created out of order, so ids disagree with positions.
    addLessons(base.course.id, 1, 2);
    const [first] = addLessons(base.course.id, 1, 1);
    testDb
      .insert(schema.lessons)
      .values({ moduleId: first.moduleId, title: "Lesson 1.0", position: 0 })
      .run();
    addLessons(createCourse("Second Course").id, 1);

    expect(getFunnel().modules).toMatchObject([
      {
        title: "Module 1",
        lessons: [{ title: "Lesson 1.0" }, { title: "Lesson 1.1" }],
      },
      { title: "Module 2", lessons: [{ title: "Lesson 2.1" }] },
    ]);
  });

  it("counts a student as reaching a lesson if they have progress on it or any later one", () => {
    const { InProgress, NotStarted } = schema.LessonProgressStatus;
    // The later module comes first by id.
    const second = addLessons(base.course.id, 2, 2);
    const first = addLessons(base.course.id, 2, 1);
    const [starter, skipper, untouched] = [
      "Starter",
      "Skipper",
      "Untouched",
    ].map((name) => createUser(name));
    for (const student of [starter, skipper, untouched]) {
      enroll(student.id, base.course.id);
    }
    progress(starter.id, [first[0]], InProgress);
    progress(skipper.id, [second[0]], InProgress);
    progress(untouched.id, second, NotStarted);
    // Unenrolled students leave their progress behind.
    progress(createUser("Gone").id, [...first, ...second]);

    expect(getReached()).toEqual([
      ["Lesson 1.1", 2],
      ["Lesson 1.2", 1],
      ["Lesson 2.1", 1],
      ["Lesson 2.2", 0],
    ]);
  });

  // Matches the "Last 30 days" range: whole UTC days, including today.
  const firstActive = "2026-12-01T00:00:00.000Z";
  const lastInactive = "2026-11-30T23:59:59.999Z";
  const longAgo = "2026-01-01T00:00:00.000Z";

  /** Lesson title to how many students dropped off there, in funnel order. */
  function getDroppedOff() {
    return getFunnel().modules.flatMap((module) =>
      module.lessons.map((lesson) => [lesson.title, lesson.droppedOff])
    );
  }

  it("counts a student without activity for 30 days once, at the furthest lesson they reached", () => {
    const first = addLessons(base.course.id, 2, 1);
    const second = addLessons(base.course.id, 2, 2);
    enroll(base.user.id, base.course.id, longAgo);
    // Skips a lesson, and leaves the furthest one unfinished.
    progress(base.user.id, [first[0]]);
    progress(base.user.id, [second[0]], schema.LessonProgressStatus.InProgress);

    expect(getDroppedOff()).toEqual([
      ["Lesson 1.1", 0],
      ["Lesson 1.2", 0],
      ["Lesson 2.1", 1],
      ["Lesson 2.2", 0],
    ]);
  });

  it.each<[string, (lessonId: number, at: string) => void]>([
    ["enrolment", (_, at) => enroll(base.user.id, base.course.id, at)],
    [
      "lesson completion",
      (lessonId, at) => {
        enroll(base.user.id, base.course.id, longAgo);
        progress(base.user.id, [{ id: lessonId }], undefined, at);
      },
    ],
    [
      "quiz attempt",
      (lessonId, at) => {
        enroll(base.user.id, base.course.id, longAgo);
        attempt(base.user.id, addQuiz(lessonId).id, false, at);
      },
    ],
    [
      "video watch event",
      (lessonId, at) => {
        enroll(base.user.id, base.course.id, longAgo);
        watch(base.user.id, lessonId, at);
      },
    ],
  ])("keeps a student active for 30 days after a %s", (_, act) => {
    const countDroppedOff = (at: string) => {
      testDb = createTestDb();
      base = seedBaseData(testDb);
      const [first, second] = addLessons(base.course.id, 3);
      progress(base.user.id, [second], schema.LessonProgressStatus.InProgress);
      act(first.id, at);
      return getDroppedOff()[1];
    };

    expect(countDroppedOff(firstActive)).toEqual(["Lesson 1.2", 0]);
    expect(countDroppedOff(lastInactive)).toEqual(["Lesson 1.2", 1]);
  });

  it("ignores activity in another course", () => {
    const [lesson] = addLessons(base.course.id, 2);
    const second = createCourse("Second Course");
    const [secondLesson] = addLessons(second.id, 1);
    enroll(base.user.id, base.course.id, longAgo);
    progress(base.user.id, [lesson]);
    enroll(base.user.id, second.id, firstActive);
    progress(base.user.id, [secondLesson], undefined, firstActive);
    attempt(base.user.id, addQuiz(secondLesson.id).id, true, firstActive);
    watch(base.user.id, secondLesson.id, firstActive);

    expect(getDroppedOff()[0]).toEqual(["Lesson 1.1", 1]);
  });

  it("never counts a completed student as dropped off", () => {
    const lessons = addLessons(base.course.id, 2);
    enroll(base.user.id, base.course.id, longAgo);
    progress(base.user.id, lessons, undefined, longAgo);
    // Reached the end without finishing everything.
    const skipper = createUser("Skipper");
    enroll(skipper.id, base.course.id, longAgo);
    progress(skipper.id, [lessons[1]], undefined, longAgo);

    expect(getDroppedOff()).toEqual([
      ["Lesson 1.1", 0],
      ["Lesson 1.2", 1],
    ]);
  });

  it("counts dropped-off students with no progress as never started, not at a lesson", () => {
    addLessons(base.course.id, 1);
    const newcomer = createUser("Newcomer");
    const gone = createUser("Gone");
    enroll(base.user.id, base.course.id, longAgo);
    enroll(newcomer.id, base.course.id, firstActive);
    enroll(gone.id, createCourse("Second Course").id, longAgo);

    expect(getFunnel()).toMatchObject({
      students: 2,
      neverStarted: 1,
      biggestDropOff: null,
    });
    expect(getDroppedOff()).toEqual([["Lesson 1.1", 0]]);
  });

  /** Enrols students long ago who each stopped at the given lesson. */
  function stopAt(lesson: { id: number }, ...names: string[]) {
    for (const name of names) {
      const student = createUser(name);
      enroll(student.id, base.course.id, longAgo);
      progress(student.id, [lesson], schema.LessonProgressStatus.InProgress);
    }
  }

  it("names the lesson with the most dropped-off students", () => {
    const lessons = addLessons(base.course.id, 3);
    stopAt(lessons[0], "Amy");
    stopAt(lessons[1], "Ben", "Cat");
    // Never started is the largest group, but is not a lesson.
    for (const name of ["Dan", "Eve", "Fay"]) {
      enroll(createUser(name).id, base.course.id, longAgo);
    }

    expect(getFunnel().biggestDropOff).toEqual({
      id: lessons[1].id,
      title: "Lesson 1.2",
      droppedOff: 2,
    });
  });

  it("names each course's biggest drop-off on the overview", () => {
    const [lesson] = addLessons(base.course.id, 2);
    stopAt(lesson, "Amy");
    addLessons(createCourse("Second Course").id, 1);

    expect(
      getInstructorOverview(base.instructor.id, "30d", now).courses
    ).toMatchObject([
      { title: "Second Course", biggestDropOff: null },
      { title: "Test Course", biggestDropOff: { title: "Lesson 1.1" } },
    ]);
  });

  it("gives a tie for the biggest drop-off to the earlier lesson", () => {
    // The earlier lesson has the higher id.
    const [later] = addLessons(base.course.id, 1, 2);
    const [earlier] = addLessons(base.course.id, 1, 1);
    stopAt(later, "Amy");
    stopAt(earlier, "Ben");

    expect(getFunnel().biggestDropOff?.title).toBe("Lesson 1.1");
  });

  it("has no biggest drop-off when nobody dropped off", () => {
    const [lesson] = addLessons(base.course.id, 2);
    enroll(base.user.id, base.course.id, firstActive);
    progress(base.user.id, [lesson]);

    expect(getFunnel().biggestDropOff).toBeNull();
  });

  it("does not follow the date range", () => {
    const [lesson] = addLessons(base.course.id, 2);
    stopAt(lesson, "Amy");

    expect(getCourseAnalytics(base.course.id, "all", now).funnel).toEqual(
      getFunnel()
    );
    expect(getDroppedOff()[0]).toEqual(["Lesson 1.1", 1]);
  });
});

describe("getCourseAnalytics quizzes", () => {
  const now = new Date("2026-12-30T15:00:00.000Z");

  function getQuizzes() {
    return getCourseAnalytics(base.course.id, "30d", now).quizzes;
  }

  it("counts each student once, as passed if any of their attempts did", () => {
    const [lesson] = addLessons(base.course.id, 1);
    const quiz = addQuiz(lesson.id);
    const [retrier, slipper, failer, absent] = [
      "Retrier",
      "Slipper",
      "Failer",
      "Absent",
    ].map((name) => createUser(name));
    for (const student of [retrier, slipper, failer, absent]) {
      enroll(student.id, base.course.id);
    }
    attempt(retrier.id, quiz.id, false);
    attempt(retrier.id, quiz.id, false);
    attempt(retrier.id, quiz.id, true);
    // Passing still counts after a later failure.
    attempt(slipper.id, quiz.id, true);
    attempt(slipper.id, quiz.id, false);
    attempt(failer.id, quiz.id, false);

    expect(getQuizzes()).toEqual([
      {
        id: quiz.id,
        title: "Quiz",
        lessonTitle: "Lesson 1.1",
        passRate: { percent: 67, passed: 2, attempted: 3 },
      },
    ]);
  });

  it("has no pass rate without attempts by enrolled students", () => {
    const [lesson] = addLessons(base.course.id, 1);
    const attempted = addQuiz(lesson.id, "Attempted");
    addQuiz(lesson.id, "Untouched");
    const second = createCourse("Second Course");
    // Unenrolled here, though still in another course.
    const gone = createUser("Gone");
    enroll(gone.id, second.id);
    attempt(gone.id, attempted.id, true);
    enroll(base.user.id, base.course.id);

    expect(getQuizzes()).toMatchObject([
      { title: "Attempted", passRate: null },
      { title: "Untouched", passRate: null },
    ]);
  });

  it("leaves unenrolled students out of a quiz others attempted", () => {
    const [lesson] = addLessons(base.course.id, 1);
    const quiz = addQuiz(lesson.id);
    enroll(base.user.id, base.course.id);
    attempt(base.user.id, quiz.id, false);
    attempt(createUser("Gone").id, quiz.id, true);

    expect(getQuizzes()[0].passRate).toEqual({
      percent: 0,
      passed: 0,
      attempted: 1,
    });
  });

  it("lists this course's quizzes in lesson order, whatever the date range", () => {
    const [later] = addLessons(base.course.id, 1, 2);
    const [earlier] = addLessons(base.course.id, 1, 1);
    const [elsewhere] = addLessons(createCourse("Second Course").id, 1);
    const last = addQuiz(later.id, "Last");
    addQuiz(earlier.id, "First");
    addQuiz(elsewhere.id, "Elsewhere");
    enroll(base.user.id, base.course.id, "2020-01-01T00:00:00.000Z");
    attempt(base.user.id, last.id, true, "2020-01-02T00:00:00.000Z");

    expect(getQuizzes()).toMatchObject([
      { title: "First", passRate: null },
      { title: "Last", passRate: { percent: 100, passed: 1, attempted: 1 } },
    ]);
  });
});
