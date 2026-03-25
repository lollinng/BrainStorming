import { readFileSync } from "fs";
import { resolve } from "path";
import Handlebars from "handlebars";
import type { BuildParams, AcademicResearchResult } from "./types.js";

const PROJECT_ROOT = resolve(import.meta.dirname, "..");

// Register helpers
Handlebars.registerHelper("scoreBadgeColor", (score: number) => {
  if (score >= 8) return "#16a34a";
  if (score >= 6) return "#ca8a04";
  return "#dc2626";
});

Handlebars.registerHelper("scoreBadgeBg", (score: number) => {
  if (score >= 8) return "#dcfce7";
  if (score >= 6) return "#fef9c3";
  return "#fee2e2";
});

Handlebars.registerHelper("fixedScore", (score: number) => {
  return typeof score === "number" ? score.toFixed(1) : score;
});

Handlebars.registerHelper("inc", (value: number) => value + 1);

Handlebars.registerHelper("eq", (a: unknown, b: unknown) => a === b);

export function buildEmailHtml(params: BuildParams): string {
  const templatePath = resolve(PROJECT_ROOT, "templates", "email.html");
  const templateSrc = readFileSync(templatePath, "utf-8");
  const template = Handlebars.compile(templateSrc);

  return template({
    date: params.date,
    domain: params.domain,
    summary: params.research.summary,
    marketSize: params.research.marketSize,
    topIdeas: params.topIdeas,
    otherIdeas: params.otherIdeas,
    sources: params.research.sources,
    tomorrowDomain: params.tomorrowDomain,
    gaps: params.research.gaps,
    trends: params.research.trends,
  });
}

export function buildSummaryHtml(params: BuildParams): string {
  const templatePath = resolve(PROJECT_ROOT, "templates", "summary.html");
  const templateSrc = readFileSync(templatePath, "utf-8");
  const template = Handlebars.compile(templateSrc);

  return template({
    date: params.date,
    domain: params.domain,
    summary: params.research.summary,
    marketSize: params.research.marketSize,
    topIdeas: params.topIdeas,
    otherIdeas: params.otherIdeas,
    sources: params.research.sources,
    tomorrowDomain: params.tomorrowDomain,
    gaps: params.research.gaps,
    trends: params.research.trends,
  });
}

export function buildResearchHtml(params: {
  date: string;
  domain: string;
  research: AcademicResearchResult;
  tomorrowDomain: string | null;
}): string {
  const templatePath = resolve(PROJECT_ROOT, "templates", "research.html");
  const templateSrc = readFileSync(templatePath, "utf-8");
  const template = Handlebars.compile(templateSrc);

  return template({
    date: params.date,
    domain: params.domain,
    overview: params.research.overview,
    keyFindings: params.research.keyFindings,
    currentState: params.research.currentState,
    majorPlayers: params.research.majorPlayers,
    challenges: params.research.challenges,
    emergingTrends: params.research.emergingTrends,
    expertInsights: params.research.expertInsights,
    regulatoryLandscape: params.research.regulatoryLandscape,
    futureOutlook: params.research.futureOutlook,
    sources: params.research.sources,
    summary: params.research.summary,
    tomorrowDomain: params.tomorrowDomain,
  });
}
