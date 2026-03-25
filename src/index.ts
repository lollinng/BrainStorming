import { mkdirSync, writeFileSync } from "fs";
import { loadConfig } from "./config.js";
import { resolveTopicForDate } from "./topicResolver.js";
import { runResearch } from "./researcher.js";
import { generateIdeas, scoreAndRankIdeas } from "./ideaGenerator.js";
import { buildEmailHtml, buildSummaryHtml, buildResearchHtml } from "./emailBuilder.js";
import { sendEmail } from "./emailSender.js";
import { buildWhatsAppMessage, buildAcademicWhatsAppMessage } from "./whatsappFormatter.js";
import { sendWhatsApp } from "./whatsappSender.js";
import { PipelineProgress } from "./progress.js";
import type { AcademicResearchResult, ResearchResult } from "./types.js";

const DRY_RUN = process.argv.includes("--dry-run");
const SKIP_SEND = process.argv.includes("--skip-send");
const STARTUP_FLAG = process.argv.includes("--startup");

function parseTopic(): string | null {
  const idx = process.argv.indexOf("--topic");
  if (idx === -1) return null;
  // Collect everything after --topic until the next flag
  const parts: string[] = [];
  for (let i = idx + 1; i < process.argv.length; i++) {
    if (process.argv[i].startsWith("--")) break;
    parts.push(process.argv[i]);
  }
  return parts.join(" ").trim() || null;
}

async function withRetry<T>(
  label: string,
  fn: () => Promise<T>,
  progress: PipelineProgress,
  stageName: string,
  retries = 2
): Promise<T> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      if (attempt > 1) {
        progress.updateDetail(stageName, `retry ${attempt}/${retries}`);
      }
      return await fn();
    } catch (err: any) {
      if (attempt === retries) {
        progress.fail(stageName, err.message.slice(0, 80));
        throw err;
      }
      progress.updateDetail(stageName, `attempt ${attempt} failed, retrying...`);
    }
  }
  throw new Error("Unreachable");
}

async function main() {
  const { domainConfig, today, outputDir: defaultOutputDir } = loadConfig();

  const customTopic = parseTopic();
  const resolved = customTopic
    ? { topic: customTopic, source: "cli" as const, mode: "research" as const }
    : resolveTopicForDate(today, domainConfig);
  const domain = resolved?.topic ?? null;

  if (!domain) {
    console.log(`No domain scheduled for ${today}. Exiting.`);
    return;
  }

  // CLI --startup flag overrides CSV/fallback mode
  const mode: "research" | "startup" = STARTUP_FLAG ? "startup" : (resolved!.mode ?? "research");

  console.log(`[topic] source: ${resolved!.source} → "${domain}" (mode: ${mode})`);

  // Custom topics get their own subfolder to avoid overwriting daily runs
  const outputDir = customTopic
    ? defaultOutputDir + "-" + domain.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)
    : defaultOutputDir;

  mkdirSync(outputDir, { recursive: true });

  // Tomorrow's domain (peek only — don't mark CSV as used)
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().slice(0, 10);
  const tomorrowResolved = resolveTopicForDate(tomorrowStr, domainConfig, { peek: true });
  const tomorrowDomain = tomorrowResolved?.topic ?? null;

  if (mode === "research") {
    await runResearchPipeline(domain, outputDir, today, tomorrowDomain, domainConfig);
  } else {
    await runStartupPipeline(domain, outputDir, today, tomorrowDomain, domainConfig);
  }
}

async function runResearchPipeline(
  domain: string,
  outputDir: string,
  today: string,
  tomorrowDomain: string | null,
  domainConfig: any
) {
  const progress = new PipelineProgress({ outputDir, domain, date: today });
  progress.addStage("research", "Academic Research     (Claude + web search)");
  progress.addStage("report", "Build Report          (research template)");
  progress.addStage("send", DRY_RUN ? "Send Email            (skipped — dry run)" : SKIP_SEND ? "Send Email            (skipped — external)" : "Send Email            (Gmail SMTP)");
  progress.addStage("whatsapp", DRY_RUN ? "Send WhatsApp         (skipped — dry run)" : SKIP_SEND ? "Send WhatsApp         (skipped — external)" : "Send WhatsApp         (Claude + MCP)");

  // Research (academic mode)
  progress.start("research", "deep research...");
  const research = await withRetry(
    "Research",
    () => runResearch(domain, outputDir, "research"),
    progress,
    "research"
  ) as AcademicResearchResult;
  progress.done("research", `${research.keyFindings.length} findings, ${research.majorPlayers.length} players`);

  // Build research report
  progress.start("report", "rendering HTML...");

  const reportHtml = buildResearchHtml({ date: today, domain, research, tomorrowDomain });
  writeFileSync(`${outputDir}/email.html`, reportHtml, "utf-8");
  writeFileSync(`${outputDir}/summary.html`, reportHtml, "utf-8");

  progress.done("report", "research report saved");

  // Send email
  if (DRY_RUN || SKIP_SEND) {
    progress.skip("send", DRY_RUN ? "dry run — email not sent" : "handled externally");
  } else {
    progress.start("send", "connecting to Gmail SMTP...");
    const recipient = domainConfig.settings?.recipient ?? process.env.GMAIL_USER;
    try {
      await sendEmail({
        to: recipient,
        subject: `Research: ${domain} | ${today}`,
        html: reportHtml,
      });
      progress.done("send", `sent to ${recipient}`);
    } catch (err: any) {
      progress.fail("send", err.message.slice(0, 80));
    }
  }

  // Build WhatsApp message (always write the file)
  const whatsappMessage = buildAcademicWhatsAppMessage({ date: today, domain, research });
  writeFileSync(`${outputDir}/whatsapp.txt`, whatsappMessage, "utf-8");

  // Send WhatsApp
  const whatsappRecipient = domainConfig.settings?.whatsapp_recipient;
  if (DRY_RUN || SKIP_SEND || !whatsappRecipient) {
    progress.skip("whatsapp", DRY_RUN ? "dry run" : SKIP_SEND ? "handled externally" : "no recipient configured");
  } else {
    progress.start("whatsapp", "sending via Claude + MCP...");
    try {
      await sendWhatsApp({ to: whatsappRecipient, message: whatsappMessage });
      progress.done("whatsapp", `sent to ${whatsappRecipient}`);
    } catch (err: any) {
      progress.fail("whatsapp", err.message.slice(0, 80));
    }
  }

  progress.finish();
}

async function runStartupPipeline(
  domain: string,
  outputDir: string,
  today: string,
  tomorrowDomain: string | null,
  domainConfig: any
) {
  const progress = new PipelineProgress({ outputDir, domain, date: today });
  progress.addStage("research", "Market Research       (Claude + web search)");
  progress.addStage("ideation", "Idea Generation       (Claude analysis)");
  progress.addStage("scoring", "Scoring & Ranking     (Claude evaluation)");
  progress.addStage("email", "Build Reports         (detail + summary)");
  progress.addStage("send", DRY_RUN ? "Send Email            (skipped — dry run)" : SKIP_SEND ? "Send Email            (skipped — external)" : "Send Email            (Gmail SMTP)");
  progress.addStage("whatsapp", DRY_RUN ? "Send WhatsApp         (skipped — dry run)" : SKIP_SEND ? "Send WhatsApp         (skipped — external)" : "Send WhatsApp         (Claude + MCP)");

  // Research (startup mode)
  progress.start("research", "searching the web...");
  const research = await withRetry(
    "Research",
    () => runResearch(domain, outputDir, "startup"),
    progress,
    "research"
  ) as ResearchResult;
  progress.done("research", `${research.competitors.length} competitors, ${research.gaps.length} gaps found`);

  // Generate ideas
  const maxIdeas = domainConfig.settings?.max_ideas ?? 3;
  progress.start("ideation", `generating ${maxIdeas} niche ideas...`);
  const ideas = await withRetry(
    "Idea Generation",
    () => generateIdeas(research, maxIdeas, outputDir),
    progress,
    "ideation"
  );
  progress.done("ideation", `${ideas.length} ideas generated`);

  // Score and rank
  const topN = domainConfig.settings?.top_ideas ?? 3;
  progress.start("scoring", `scoring & picking top ${topN}...`);
  const scored = await withRetry(
    "Scoring",
    () => scoreAndRankIdeas(ideas, topN, outputDir),
    progress,
    "scoring"
  );
  progress.done("scoring", `top: ${scored[0]?.name ?? "N/A"} (${scored[0]?.scores.weightedTotal.toFixed(1)})`);

  const topIdeas = scored.slice(0, topN);
  const otherIdeas = scored.slice(topN);

  const buildParams = { date: today, domain, research, topIdeas, otherIdeas, tomorrowDomain };

  // Build both reports
  progress.start("email", "rendering HTML...");

  const emailHtml = buildEmailHtml(buildParams);
  writeFileSync(`${outputDir}/email.html`, emailHtml, "utf-8");

  const summaryHtml = buildSummaryHtml(buildParams);
  writeFileSync(`${outputDir}/summary.html`, summaryHtml, "utf-8");

  progress.done("email", "email.html + summary.html saved");

  // Send email
  if (DRY_RUN || SKIP_SEND) {
    progress.skip("send", DRY_RUN ? "dry run — email not sent" : "handled externally");
  } else {
    progress.start("send", "connecting to Gmail SMTP...");
    const recipient = domainConfig.settings?.recipient ?? process.env.GMAIL_USER;
    try {
      await sendEmail({
        to: recipient,
        subject: `Startup Ideas: ${domain} | ${today}`,
        html: emailHtml,
      });
      progress.done("send", `sent to ${recipient}`);
    } catch (err: any) {
      progress.fail("send", err.message.slice(0, 80));
    }
  }

  // Build WhatsApp message (always write the file, even if not sending)
  const whatsappMessage = buildWhatsAppMessage(buildParams);
  writeFileSync(`${outputDir}/whatsapp.txt`, whatsappMessage, "utf-8");

  // Send WhatsApp
  const whatsappRecipient = domainConfig.settings?.whatsapp_recipient;
  if (DRY_RUN || SKIP_SEND || !whatsappRecipient) {
    progress.skip("whatsapp", DRY_RUN ? "dry run" : SKIP_SEND ? "handled externally" : "no recipient configured");
  } else {
    progress.start("whatsapp", "sending via Claude + MCP...");
    try {
      await sendWhatsApp({ to: whatsappRecipient, message: whatsappMessage });
      progress.done("whatsapp", `sent to ${whatsappRecipient}`);
    } catch (err: any) {
      progress.fail("whatsapp", err.message.slice(0, 80));
    }
  }

  progress.finish();
}

main().catch((err) => {
  console.error("\nPipeline failed:", err.message);
  process.exit(1);
});
