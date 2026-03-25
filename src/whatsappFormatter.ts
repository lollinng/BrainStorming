import type { BuildParams, AcademicResearchResult } from "./types.js";

export function buildWhatsAppMessage(params: BuildParams): string {
  const { date, domain, research, topIdeas } = params;

  const lines: string[] = [];

  lines.push(`*Startup Ideas: ${domain}*`);
  lines.push(date);
  lines.push("");

  // Market Pulse
  lines.push("*Market Pulse*");
  lines.push(research.summary.slice(0, 150) + (research.summary.length > 150 ? "..." : ""));
  lines.push(`Market size: ${research.marketSize.slice(0, 100)}`);
  lines.push("");
  lines.push("───────────────");

  // Top ideas
  for (let i = 0; i < topIdeas.length; i++) {
    const idea = topIdeas[i];
    const s = idea.scores;
    lines.push("");
    lines.push(`*#${i + 1} ${idea.name}* (${s.weightedTotal.toFixed(1)}/10)`);
    lines.push(`_${idea.oneLiner}_`);
    lines.push(`Problem: ${s.problemSeverity}/10 | Timing: ${s.marketTiming}/10 | Feasibility: ${s.executionFeasibility}/10`);
    lines.push(`Business Model: ${idea.businessModel.slice(0, 100)}${idea.businessModel.length > 100 ? "..." : ""}`);
  }

  lines.push("");
  lines.push("───────────────");
  lines.push("");

  // Top gaps
  const gaps = research.gaps.slice(0, 3);
  if (gaps.length > 0) {
    lines.push("*Top Market Gaps*");
    for (const gap of gaps) {
      lines.push(`• ${gap}`);
    }
    lines.push("");
  }

  lines.push("_Full HTML report sent via email_");

  return lines.join("\n");
}

export function buildAcademicWhatsAppMessage(params: {
  date: string;
  domain: string;
  research: AcademicResearchResult;
}): string {
  const { date, domain, research } = params;

  const lines: string[] = [];

  lines.push(`*Research: ${domain}*`);
  lines.push(date);
  lines.push("");

  // Overview
  lines.push("*Overview*");
  lines.push(research.overview.slice(0, 200) + (research.overview.length > 200 ? "..." : ""));
  lines.push("");
  lines.push("───────────────");

  // Key findings (top 5)
  const findings = research.keyFindings.slice(0, 5);
  if (findings.length > 0) {
    lines.push("");
    lines.push("*Key Findings*");
    for (const finding of findings) {
      lines.push(`• ${finding.slice(0, 120)}${finding.length > 120 ? "..." : ""}`);
    }
  }

  lines.push("");
  lines.push("───────────────");

  // Challenges (top 3)
  const challenges = research.challenges.slice(0, 3);
  if (challenges.length > 0) {
    lines.push("");
    lines.push("*Challenges*");
    for (const c of challenges) {
      lines.push(`• ${c.slice(0, 100)}${c.length > 100 ? "..." : ""}`);
    }
  }

  // Trends (top 3)
  const trends = research.emergingTrends.slice(0, 3);
  if (trends.length > 0) {
    lines.push("");
    lines.push("*Emerging Trends*");
    for (const t of trends) {
      lines.push(`• ${t.slice(0, 100)}${t.length > 100 ? "..." : ""}`);
    }
  }

  lines.push("");
  lines.push("───────────────");
  lines.push("");
  lines.push(`_${research.sources.length} sources · Full report sent via email_`);

  return lines.join("\n");
}
