/**
 * The names of the `performance.mark`s Nexus sets at its key moments (P9.1).
 * The perf suite (`tests/perf/`) reads them from the main process and the
 * window; `docs/performance.md` says what each budget measures from them.
 * Marks cost next to nothing, so they are set in every build.
 */
export const PERF_MARKS = {
  /** Main: the first line of `main.ts` ran. */
  mainStart: 'nexus:main-start',
  /** Main: every service is constructed (the data folder was prepared first). */
  servicesCreated: 'nexus:services-created',
  /** Main: the window was created. */
  windowCreated: 'nexus:window-created',
  /** Main: the start-up work deferred until Home rendered has run. */
  deferredStartup: 'nexus:deferred-startup',
  /** Window: Home's Today, Upcoming and Needs you lists have their first data. */
  homeRendered: 'nexus:home-rendered',
  /** Window: a project view has its project's tasks and has painted. Set on every switch. */
  projectViewRendered: 'nexus:project-view-rendered',
  /** Window: My work (R3.1) has its tasks and has painted. Set on every load. */
  myWorkRendered: 'nexus:my-work-rendered',
  /** Window: Workload (R3.2) has its tasks and has painted. Set on every load. */
  workloadRendered: 'nexus:workload-rendered',
  /** Window: the Timeline across projects (N5.4) has its projects' milestones and has painted. Set on every load. */
  timelineOverviewRendered: 'nexus:timeline-overview-rendered',
  /** Window: a search request was sent, after typing settled (detail.key is the query). */
  searchStarted: 'nexus:search-started',
  /** Window: search results for a query are on screen. Set for every query. */
  searchResultsShown: 'nexus:search-results-shown'
} as const

export type PerfMark = (typeof PERF_MARKS)[keyof typeof PERF_MARKS]
