import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

// Import after mock so the module picks up our test db
import { getInstructorOverview } from "./analyticsService";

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

function purchase(userId: number, courseId: number, amountPaid: number) {
  return testDb
    .insert(schema.purchases)
    .values({ userId, courseId, amountPaid, country: "US" })
    .returning()
    .get();
}

function enroll(userId: number, courseId: number) {
  testDb.insert(schema.enrollments).values({ userId, courseId }).run();
}

function rate(userId: number, courseId: number, rating: number) {
  testDb.insert(schema.courseRatings).values({ userId, courseId, rating }).run();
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

    expect(getInstructorOverview(base.instructor.id).revenue).toBe(7499);
  });

  it("ignores another instructor's sales, even to the same buyer", () => {
    const rival = createUser("Rival", schema.UserRole.Instructor);
    const rivalCourse = createCourse("Rival Course", {
      instructorId: rival.id,
    });
    purchase(base.user.id, base.course.id, 4999);
    purchase(base.user.id, rivalCourse.id, 9900);

    expect(getInstructorOverview(base.instructor.id).revenue).toBe(4999);
  });

  it("counts a repeat buyer once", () => {
    const second = createCourse("Second Course");
    const other = createUser("Other");
    purchase(base.user.id, base.course.id, 4999);
    purchase(base.user.id, second.id, 2500);
    purchase(other.id, base.course.id, 4999);

    expect(getInstructorOverview(base.instructor.id).buyers).toBe(2);
  });

  it("counts someone enrolled in several courses as one student", () => {
    const second = createCourse("Second Course");
    const other = createUser("Other");
    enroll(base.user.id, base.course.id);
    enroll(base.user.id, second.id);
    enroll(other.id, second.id);

    expect(getInstructorOverview(base.instructor.id).students).toBe(2);
  });

  it("counts a team purchase in full, from a buyer who is not a student", () => {
    const seatHolder = createUser("Holder");
    const boss = createUser("Boss");
    const team = testDb.insert(schema.teams).values({}).returning().get();
    const teamPurchase = purchase(boss.id, base.course.id, 5 * 4999);
    for (const n of [1, 2, 3, 4, 5]) {
      testDb
        .insert(schema.coupons)
        .values({
          teamId: team.id,
          courseId: base.course.id,
          code: `SEAT-${n}`,
          purchaseId: teamPurchase.id,
          redeemedByUserId: n === 1 ? seatHolder.id : null,
        })
        .run();
    }
    enroll(seatHolder.id, base.course.id);

    expect(getInstructorOverview(base.instructor.id)).toMatchObject({
      revenue: 24995,
      buyers: 1,
      students: 1,
    });
  });

  it("keeps the sale but not the student when a buyer has unenrolled", () => {
    // Unenrolling deletes the enrolment and leaves the purchase.
    purchase(base.user.id, base.course.id, 4999);

    expect(getInstructorOverview(base.instructor.id)).toMatchObject({
      revenue: 4999,
      buyers: 1,
      students: 0,
    });
  });

  it("breaks revenue, students and rating down by course, best seller first", () => {
    const second = createCourse("Second Course");
    const other = createUser("Other");
    purchase(base.user.id, base.course.id, 1000);
    purchase(base.user.id, second.id, 3000);
    purchase(other.id, second.id, 3000);
    enroll(base.user.id, base.course.id);
    enroll(base.user.id, second.id);
    enroll(other.id, second.id);
    rate(base.user.id, second.id, 5);
    rate(other.id, second.id, 4);

    expect(getInstructorOverview(base.instructor.id).courses).toEqual([
      {
        id: second.id,
        title: "Second Course",
        status: schema.CourseStatus.Published,
        revenue: 6000,
        students: 2,
        rating: { average: 4.5, count: 2 },
      },
      {
        id: base.course.id,
        title: "Test Course",
        status: schema.CourseStatus.Published,
        revenue: 1000,
        students: 1,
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

    const titles = getInstructorOverview(base.instructor.id).courses.map(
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

    const overview = getInstructorOverview(base.instructor.id);

    expect(overview.students).toBe(0);
    expect(overview.courses.map((course) => course.title)).toEqual([
      "Test Course",
    ]);
    expect(overview.courses[0].rating.count).toBe(0);
  });

  it("tells an instructor with no courses apart from one with only empty drafts", () => {
    const newcomer = createUser("Newcomer", schema.UserRole.Instructor);
    expect(getInstructorOverview(newcomer.id)).toEqual({
      hasCourses: false,
      revenue: 0,
      buyers: 0,
      students: 0,
      courses: [],
    });

    createCourse("First Draft", {
      instructorId: newcomer.id,
      status: schema.CourseStatus.Draft,
    });
    expect(getInstructorOverview(newcomer.id)).toMatchObject({
      hasCourses: true,
      courses: [],
    });
  });
});
