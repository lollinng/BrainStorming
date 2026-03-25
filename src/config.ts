import { readFileSync } from "fs";
import { resolve } from "path";
import { parse as parseYaml } from "yaml";
import { config as loadEnv } from "dotenv";
import type { DomainConfig } from "./types.js";

const PROJECT_ROOT = resolve(import.meta.dirname, "..");

export function loadConfig(): {
  domainConfig: DomainConfig;
  today: string;
  outputDir: string;
} {
  loadEnv({ path: resolve(PROJECT_ROOT, ".env") });

  const yamlPath = resolve(PROJECT_ROOT, "config", "domains.yaml");
  const yamlContent = readFileSync(yamlPath, "utf-8");
  const domainConfig = parseYaml(yamlContent) as DomainConfig;

  const now = new Date();
  const today = now.toISOString().slice(0, 10); // YYYY-MM-DD
  const outputDir = resolve(PROJECT_ROOT, "output", today);

  return { domainConfig, today, outputDir };
}

export function resolveDomain(
  domainConfig: DomainConfig,
  dateStr: string
): string | null {
  // Priority 1: Specific calendar date
  if (domainConfig.calendar?.[dateStr]) {
    return domainConfig.calendar[dateStr];
  }

  // Priority 2: Day of week
  const dayOfWeek = new Date(dateStr)
    .toLocaleDateString("en-US", { weekday: "long" })
    .toLowerCase();

  if (domainConfig.weekly?.[dayOfWeek]) {
    return domainConfig.weekly[dayOfWeek];
  }

  // Priority 3: Rotation based on day-of-year
  const rotation = domainConfig.rotation;
  if (rotation && rotation.length > 0) {
    const startOfYear = new Date(new Date(dateStr).getFullYear(), 0, 0);
    const diff = new Date(dateStr).getTime() - startOfYear.getTime();
    const dayOfYear = Math.floor(diff / (1000 * 60 * 60 * 24));
    const index = dayOfYear % rotation.length;
    return rotation[index];
  }

  return null;
}
