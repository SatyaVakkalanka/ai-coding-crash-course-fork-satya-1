// Extra courses for the seed, so each instructor has several to compare on the
// analytics pages. Kept short: a line of content per lesson is enough to render.

type SeedQuestion = {
  text: string;
  /** The first option is the correct one. */
  options: string[];
};

export type SeedCourse = {
  title: string;
  slug: string;
  instructor: "sarah" | "marcus";
  category: string;
  price: number;
  createdDaysAgo: number;
  description: string;
  salesCopy: string;
  modules: {
    title: string;
    lessons: { title: string; duration: number; content: string }[];
  }[];
  quizzes: {
    /** Position in the whole course, counting from 0. */
    lessonIndex: number;
    title: string;
    questions: SeedQuestion[];
  }[];
};

export const extraCourses: SeedCourse[] = [
  {
    title: "Advanced TypeScript Patterns",
    slug: "advanced-typescript-patterns",
    instructor: "sarah",
    category: "programming",
    price: 7999,
    createdDaysAgo: 300,
    description:
      "Go beyond the basics with conditional types, inference, branded types and type-safe API design. For developers who already use TypeScript every day.",
    salesCopy: `## Stop fighting the compiler

You know the basics. This course teaches the patterns behind the libraries you rely on, so you can write them yourself.

- **12 lessons** across 4 modules
- **Two quizzes** to check your understanding
- **Practical API design**, not type puzzles`,
    modules: [
      {
        title: "Inference in Depth",
        lessons: [
          { title: "How Inference Works", duration: 11, content: "TypeScript infers a type parameter from every place it is used in the arguments." },
          { title: "Const Type Parameters", duration: 9, content: "Add `const` to a type parameter to infer literal types without `as const`." },
          { title: "The satisfies Operator", duration: 8, content: "`satisfies` checks a value against a type without widening it." },
        ],
      },
      {
        title: "Conditional and Mapped Types",
        lessons: [
          { title: "Conditional Types", duration: 14, content: "`T extends U ? X : Y` chooses between two types." },
          { title: "Extracting Types with infer", duration: 16, content: "Use `infer` inside a conditional type to name part of the type being matched." },
          { title: "Key Remapping", duration: 13, content: "Rename or filter keys in a mapped type with an `as` clause." },
        ],
      },
      {
        title: "Modelling Your Domain",
        lessons: [
          { title: "Branded Types", duration: 12, content: "A brand stops a `UserId` being passed where a `CourseId` is expected." },
          { title: "Making Illegal States Unrepresentable", duration: 15, content: "Use a discriminated union rather than several optional properties." },
          { title: "Exhaustive Checks", duration: 9, content: "Assign to `never` in the default branch to catch unhandled cases." },
        ],
      },
      {
        title: "Type-Safe APIs",
        lessons: [
          { title: "Function Overloads", duration: 11, content: "Describe several call signatures for one implementation." },
          { title: "The Builder Pattern", duration: 18, content: "Accumulate type information with each chained call." },
          { title: "Publishing Typed Libraries", duration: 14, content: "Ship declaration files and test your types before you publish." },
        ],
      },
    ],
    quizzes: [
      {
        lessonIndex: 4,
        title: "Conditional Types Quiz",
        questions: [
          { text: "Which keyword names part of a type inside a conditional type?", options: ["infer", "typeof", "keyof", "satisfies"] },
          { text: "What does Exclude<'a' | 'b', 'a'> produce?", options: ["'b'", "'a'", "never"] },
          { text: "Where can infer be used?", options: ["In the extends clause of a conditional type", "In any type alias", "In function bodies"] },
        ],
      },
      {
        lessonIndex: 8,
        title: "Domain Modelling Quiz",
        questions: [
          { text: "What is a branded type for?", options: ["Telling apart values with the same underlying type", "Making code run faster", "Validating data at runtime"] },
          { text: "Which type is used for exhaustive checks?", options: ["never", "unknown", "void"] },
          { text: "What does a discriminated union need?", options: ["A shared property with literal types", "A class hierarchy", "An enum"] },
        ],
      },
    ],
  },
  {
    title: "React Testing Essentials",
    slug: "react-testing-essentials",
    instructor: "sarah",
    category: "programming",
    price: 3999,
    createdDaysAgo: 130,
    description:
      "Write tests that survive refactoring. Covers component tests, user events, mocking the network and running everything in CI.",
    salesCopy: `## Tests you can trust

Learn to test what your users see rather than how your components are built.

- **9 lessons** across 3 modules
- **One quiz** to check your understanding
- **A test suite** you can copy into your own projects`,
    modules: [
      {
        title: "Your First Tests",
        lessons: [
          { title: "What to Test", duration: 7, content: "Test behaviour that a user would notice if it broke." },
          { title: "Setting Up Vitest", duration: 10, content: "Install Vitest and Testing Library, then run your first test." },
          { title: "Queries and Assertions", duration: 12, content: "Prefer `getByRole`, which finds elements as assistive technology does." },
        ],
      },
      {
        title: "Testing Interactions",
        lessons: [
          { title: "Simulating User Events", duration: 11, content: "`userEvent` fires the same events that a real interaction would." },
          { title: "Testing Forms", duration: 14, content: "Fill in the form, submit it, then assert on what the user sees." },
          { title: "Async UI", duration: 13, content: "Use `findBy` queries to wait for content to appear." },
        ],
      },
      {
        title: "Beyond Components",
        lessons: [
          { title: "Mocking the Network", duration: 17, content: "Intercept requests at the network level so your components stay unchanged." },
          { title: "Testing Custom Hooks", duration: 10, content: "Test hooks through a component, or with `renderHook`." },
          { title: "Running Tests in CI", duration: 9, content: "Run your tests on every push, and fail the build when they fail." },
        ],
      },
    ],
    quizzes: [
      {
        lessonIndex: 2,
        title: "Queries Quiz",
        questions: [
          { text: "Which query should you reach for first?", options: ["getByRole", "getByTestId", "querySelector"] },
          { text: "Which query waits for an element?", options: ["findByRole", "getByRole", "queryByRole"] },
          { text: "Which query returns null when nothing matches?", options: ["queryByRole", "getByRole", "findByRole"] },
        ],
      },
    ],
  },
  {
    title: "Docker for Node.js Developers",
    slug: "docker-for-nodejs-developers",
    instructor: "marcus",
    category: "devops",
    price: 4499,
    createdDaysAgo: 220,
    description:
      "Package, run and ship Node.js applications with Docker. Learn images, Compose, multi-stage builds and production deployment.",
    salesCopy: `## Works on every machine

Take a Node.js app from your laptop to production in a container you understand.

- **10 lessons** across 3 modules
- **One quiz** to check your understanding
- **Production-ready Dockerfiles** to reuse`,
    modules: [
      {
        title: "Container Basics",
        lessons: [
          { title: "Why Containers?", duration: 8, content: "A container packages your app with everything it needs to run." },
          { title: "Images and Layers", duration: 12, content: "Each Dockerfile instruction adds a layer, and unchanged layers are cached." },
          { title: "Your First Dockerfile", duration: 14, content: "Copy the package files and install dependencies before copying your source." },
        ],
      },
      {
        title: "Local Development",
        lessons: [
          { title: "Volumes and Live Reload", duration: 13, content: "Mount your source code so that changes show up without a rebuild." },
          { title: "Docker Compose", duration: 16, content: "Describe your app and its database in one file." },
          { title: "Container Networking", duration: 15, content: "Containers on the same network reach each other by service name." },
          { title: "Debugging Inside Containers", duration: 11, content: "Expose the inspector port and attach your editor." },
        ],
      },
      {
        title: "Going to Production",
        lessons: [
          { title: "Multi-Stage Builds", duration: 14, content: "Build in one stage and copy only the output into the next." },
          { title: "Health Checks and Shutdown", duration: 12, content: "Handle `SIGTERM` so that requests in progress can finish." },
          { title: "Deploying Your Image", duration: 15, content: "Tag your image, push it to a registry and roll it out." },
        ],
      },
    ],
    quizzes: [
      {
        lessonIndex: 2,
        title: "Dockerfile Quiz",
        questions: [
          { text: "Why copy package.json before the source code?", options: ["To reuse the cached install layer", "Docker requires it", "To make the image smaller"] },
          { text: "Which instruction sets the base image?", options: ["FROM", "RUN", "COPY"] },
          { text: "Which file keeps node_modules out of the build context?", options: [".dockerignore", ".gitignore", "package.json"] },
        ],
      },
    ],
  },
];
