import fs from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { AnalyticsDashboard } from "@/components/AnalyticsDashboard";
import type { AnalyticsReport } from "@/lib/analyticsTypes";

export const metadata: Metadata = {
  title: "SF 311 Analytics | San Francisco 30-Day Civic Trends & Neighborhood Scorecard",
  description:
    "Explore 30-day San Francisco 311 civic trends, median agency resolution speeds, peak call hours, recurring street hotspots, and a sortable 118-neighborhood scorecard powered by DataSF and live Open311 data.",
  openGraph: {
    title: "SF 311 Analytics | San Francisco Civic Scorecard & Trends",
    description:
      "30-day SF 311 volume trends, DPW/SFMTA/SFPUC turnaround times, 7x24 call heatmap, and sortable neighborhood scorecard.",
    type: "website",
  },
};

function loadStaticAnalytics(): AnalyticsReport {
  const filePath = path.join(process.cwd(), "public", "data", "analytics.json");
  const raw = fs.readFileSync(filePath, "utf-8");
  return JSON.parse(raw) as AnalyticsReport;
}

export default function AnalyticsPage() {
  const initialData = loadStaticAnalytics();
  return <AnalyticsDashboard initialData={initialData} />;
}
