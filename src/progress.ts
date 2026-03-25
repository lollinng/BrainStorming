import { writeFileSync, mkdirSync } from "fs";
import { resolve } from "path";

export type StageStatus = "pending" | "running" | "done" | "failed" | "skipped";

export interface Stage {
  name: string;
  label: string;
  status: StageStatus;
  startedAt?: number;
  finishedAt?: number;
  detail?: string;
}

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

const STATUS_ICON: Record<StageStatus, string> = {
  pending: "○",
  running: "●",  // replaced by spinner in render
  done: "✔",
  failed: "✘",
  skipped: "⊘",
};

const STATUS_COLOR: Record<StageStatus, string> = {
  pending: "\x1b[90m",   // gray
  running: "\x1b[36m",   // cyan
  done: "\x1b[32m",      // green
  failed: "\x1b[31m",    // red
  skipped: "\x1b[33m",   // yellow
};

const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";

function elapsed(ms: number): string {
  const secs = Math.floor(ms / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${rem}s`;
}

function progressBar(done: number, total: number, width = 24): string {
  const filled = Math.round((done / total) * width);
  const empty = width - filled;
  return `${"█".repeat(filled)}${"░".repeat(empty)}`;
}

export class PipelineProgress {
  private stages: Stage[] = [];
  private spinnerIdx = 0;
  private interval: ReturnType<typeof setInterval> | null = null;
  private outputDir: string;
  private pipelineStart: number;
  private domain: string;
  private date: string;
  private lineCount = 0;

  constructor(opts: { outputDir: string; domain: string; date: string }) {
    this.outputDir = opts.outputDir;
    this.domain = opts.domain;
    this.date = opts.date;
    this.pipelineStart = Date.now();
  }

  addStage(name: string, label: string): void {
    this.stages.push({ name, label, status: "pending" });
  }

  start(name: string, detail?: string): void {
    const stage = this.stages.find((s) => s.name === name);
    if (stage) {
      stage.status = "running";
      stage.startedAt = Date.now();
      stage.detail = detail;
      this.writeStatus();
    }
    if (!this.interval) {
      this.interval = setInterval(() => this.render(), 120);
    }
  }

  done(name: string, detail?: string): void {
    const stage = this.stages.find((s) => s.name === name);
    if (stage) {
      stage.status = "done";
      stage.finishedAt = Date.now();
      if (detail) stage.detail = detail;
      this.writeStatus();
    }
  }

  fail(name: string, detail?: string): void {
    const stage = this.stages.find((s) => s.name === name);
    if (stage) {
      stage.status = "failed";
      stage.finishedAt = Date.now();
      if (detail) stage.detail = detail;
      this.writeStatus();
    }
  }

  skip(name: string, detail?: string): void {
    const stage = this.stages.find((s) => s.name === name);
    if (stage) {
      stage.status = "skipped";
      stage.finishedAt = Date.now();
      if (detail) stage.detail = detail;
    }
  }

  updateDetail(name: string, detail: string): void {
    const stage = this.stages.find((s) => s.name === name);
    if (stage) stage.detail = detail;
  }

  finish(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    this.render();
    this.writeStatus();
    // Final newline after clearing
    process.stderr.write("\n");
  }

  private render(): void {
    this.spinnerIdx = (this.spinnerIdx + 1) % SPINNER.length;
    const now = Date.now();
    const totalElapsed = elapsed(now - this.pipelineStart);
    const doneCount = this.stages.filter((s) => s.status === "done" || s.status === "skipped").length;
    const total = this.stages.length;
    const bar = progressBar(doneCount, total);

    const lines: string[] = [];

    lines.push("");
    lines.push(`${BOLD}  🚀 Startup Ideas Pipeline${RESET}  ${DIM}${this.date}${RESET}`);
    lines.push(`  ${DIM}Domain:${RESET} ${this.domain}`);
    lines.push(`  ${bar} ${doneCount}/${total} stages  ${DIM}${totalElapsed}${RESET}`);
    lines.push("");

    for (const stage of this.stages) {
      const color = STATUS_COLOR[stage.status];
      const icon =
        stage.status === "running"
          ? SPINNER[this.spinnerIdx]
          : STATUS_ICON[stage.status];

      let time = "";
      if (stage.status === "running" && stage.startedAt) {
        time = `${DIM}${elapsed(now - stage.startedAt)}${RESET}`;
      } else if (stage.finishedAt && stage.startedAt) {
        time = `${DIM}${elapsed(stage.finishedAt - stage.startedAt)}${RESET}`;
      }

      const detail = stage.detail ? `  ${DIM}${stage.detail}${RESET}` : "";
      lines.push(`  ${color}${icon}${RESET} ${stage.label}  ${time}${detail}`);
    }

    lines.push("");

    // Clear previous render and write new one
    if (this.lineCount > 0) {
      process.stderr.write(`\x1b[${this.lineCount}A\x1b[J`);
    }
    const output = lines.join("\n");
    process.stderr.write(output);
    this.lineCount = lines.length;
  }

  private writeStatus(): void {
    try {
      mkdirSync(this.outputDir, { recursive: true });
      const status = {
        pipeline: {
          date: this.date,
          domain: this.domain,
          startedAt: new Date(this.pipelineStart).toISOString(),
          elapsed: elapsed(Date.now() - this.pipelineStart),
        },
        stages: this.stages.map((s) => ({
          name: s.name,
          label: s.label,
          status: s.status,
          detail: s.detail ?? null,
          elapsed:
            s.startedAt
              ? elapsed((s.finishedAt ?? Date.now()) - s.startedAt)
              : null,
        })),
      };
      writeFileSync(
        resolve(this.outputDir, "status.json"),
        JSON.stringify(status, null, 2),
        "utf-8"
      );
    } catch {
      // non-critical, ignore
    }
  }
}
