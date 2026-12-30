import { z } from "zod";

// Lives here rather than in analyticsService so that client components can
// import it without pulling the database driver into the browser bundle.

export const ANALYTICS_RANGES = ["30d", "90d", "12m", "all"] as const;

export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

/** `label` names the range; `period` is its length, as in "previous 30 days". */
export const ANALYTICS_RANGE_TEXT: Record<
  AnalyticsRange,
  { label: string; period: string }
> = {
  "30d": { label: "Last 30 days", period: "30 days" },
  "90d": { label: "Last 90 days", period: "90 days" },
  "12m": { label: "Last 12 months", period: "12 months" },
  all: { label: "All time", period: "all time" },
};

/** Missing or invalid values fall back to the last 30 days. */
export const analyticsRangeSchema = z.enum(ANALYTICS_RANGES).catch("30d");
