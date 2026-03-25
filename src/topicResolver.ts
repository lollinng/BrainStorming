import { readFileSync, writeFileSync } from "fs";
import { resolve } from "path";
import { resolveDomain } from "./config.js";
import type { DomainConfig } from "./types.js";

const PROJECT_ROOT = resolve(import.meta.dirname, "..");
const CSV_PATH = resolve(PROJECT_ROOT, "config", "topics.csv");
const FALLBACK_PATH = resolve(PROJECT_ROOT, "config", "fallback-topics.txt");

export interface ResolvedTopic {
  topic: string;
  source: "csv" | "fallback" | "yaml";
  mode: "research" | "startup";
}

export function resolveTopicForDate(
  dateStr: string,
  domainConfig: DomainConfig,
  { peek = false }: { peek?: boolean } = {}
): ResolvedTopic | null {
  // Priority 1: CSV date-wise schedule
  const csvResult = resolveFromCsv(dateStr, peek);
  if (csvResult) return csvResult;

  // Priority 2: Random fallback (deterministic per date)
  const fallbackResult = resolveFromFallback(dateStr);
  if (fallbackResult) return fallbackResult;

  // Priority 3: Existing YAML schedule
  const yamlTopic = resolveDomain(domainConfig, dateStr);
  if (yamlTopic) return { topic: yamlTopic, source: "yaml", mode: "research" };

  return null;
}

function resolveFromCsv(dateStr: string, peek: boolean): ResolvedTopic | null {
  let lines: string[];
  try {
    lines = readFileSync(CSV_PATH, "utf-8").split("\n");
  } catch {
    return null;
  }

  const header = lines[0];
  if (!header) return null;

  // Detect CSV format: new format has "mode" column (date,topic,mode,used)
  const headerCols = header.split(",").map((h) => h.trim().toLowerCase());
  const hasMode = headerCols.includes("mode");

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const firstComma = line.indexOf(",");
    if (firstComma === -1) continue;

    const date = line.slice(0, firstComma).trim();
    const rest = line.slice(firstComma + 1);
    const lastComma = rest.lastIndexOf(",");

    let topic: string;
    let mode: "research" | "startup" = "research";
    let used: string;

    if (lastComma === -1) {
      topic = rest.trim();
      used = "";
    } else {
      // used is always the last field
      used = rest.slice(lastComma + 1).trim();
      const beforeUsed = rest.slice(0, lastComma);

      if (hasMode) {
        // Format: topic,mode,used — find the mode (second-to-last field)
        const modeComma = beforeUsed.lastIndexOf(",");
        if (modeComma === -1) {
          topic = beforeUsed.trim();
        } else {
          topic = beforeUsed.slice(0, modeComma).trim();
          const modeStr = beforeUsed.slice(modeComma + 1).trim().toLowerCase();
          if (modeStr === "startup") mode = "startup";
        }
      } else {
        topic = beforeUsed.trim();
      }
    }

    if (date === dateStr && !used) {
      if (!peek) {
        // Mark as used
        const timestamp = new Date().toISOString();
        const newLine = hasMode
          ? `${date},${topic},${mode},${timestamp}`
          : `${date},${topic},${timestamp}`;
        lines[i] = newLine;
        writeFileSync(CSV_PATH, lines.join("\n"), "utf-8");
      }

      return { topic, source: "csv", mode };
    }
  }

  return null;
}

function resolveFromFallback(dateStr: string): ResolvedTopic | null {
  let topics: string[];
  try {
    topics = readFileSync(FALLBACK_PATH, "utf-8")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  } catch {
    return null;
  }

  if (topics.length === 0) return null;

  // Deterministic hash from dateStr so same date always picks same topic
  let hash = 0;
  for (let i = 0; i < dateStr.length; i++) {
    hash = (hash * 31 + dateStr.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % topics.length;

  // Alternate mode by day-of-year: even = research, odd = startup
  const dayOfYear = Math.floor(
    (new Date(dateStr).getTime() - new Date(dateStr.slice(0, 4) + "-01-01").getTime()) /
      86_400_000
  );
  const mode: "research" | "startup" = dayOfYear % 2 === 0 ? "research" : "startup";

  return { topic: topics[index], source: "fallback", mode };
}
