import { spawn } from "child_process";
import { writeFileSync, existsSync, readFileSync } from "fs";
import { resolve } from "path";
import {
  StartupIdeaSchema,
  ScoredIdeaSchema,
  type ResearchResult,
  type StartupIdea,
  type ScoredIdea,
} from "./types.js";
import { z } from "zod";

function cleanEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return env;
}

function runClaude(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("claude", ["-p", "--output-format", "text"], {
      env: cleanEnv(),
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (data: Buffer) => {
      stdout += data.toString();
    });
    child.stderr.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    child.on("error", (err) => reject(new Error(`spawn failed: ${err.message}`)));
    child.on("close", (code) => {
      if (code !== 0 && !stdout) {
        reject(new Error(`claude exited ${code}: ${stderr || "(no stderr)"}`));
      } else {
        resolve(stdout);
      }
    });

    child.stdin.write(prompt);
    child.stdin.end();

    setTimeout(() => {
      child.kill();
      reject(new Error(`claude timed out after 8 minutes. stderr: ${stderr}`));
    }, 480_000);
  });
}

function extractJson(text: string): string {
  const codeBlockMatch = text.match(/```(?:json)?\s*\n([\s\S]*?)\n```/);
  if (codeBlockMatch) return codeBlockMatch[1].trim();
  const arrayMatch = text.match(/\[[\s\S]*\]/);
  if (arrayMatch) return arrayMatch[0];
  const objMatch = text.match(/\{[\s\S]*\}/);
  if (objMatch) return objMatch[0];
  return text;
}

export async function generateIdeas(
  research: ResearchResult,
  maxIdeas: number,
  outputDir: string
): Promise<StartupIdea[]> {
  const checkpointPath = resolve(outputDir, "ideas.json");

  if (existsSync(checkpointPath)) {
    console.log("  ↳ Found ideas checkpoint, loading...");
    const cached = JSON.parse(readFileSync(checkpointPath, "utf-8"));
    return z.array(StartupIdeaSchema).parse(cached);
  }

  const prompt = `You are an elite startup strategist who finds NICHE opportunities others miss. Based on this research, generate exactly ${maxIdeas} startup ideas.

**Critical constraints:**
- Each idea must target a sub-niche with VERY FEW existing competitors (< 5)
- Each idea must have a CLEAR, UNIQUE edge — something no current player does
- Ideas should be specific enough to build an MVP in 4-8 weeks
- No generic "AI-powered X" ideas — be precise about the mechanism

**Market Research:**
${JSON.stringify(research, null, 2)}

Return ONLY a valid JSON array of ${maxIdeas} ideas:

[
  {
    "name": "Startup Name",
    "oneLiner": "One sentence pitch (be specific, not generic)",
    "problem": "The specific, painful problem — who has it and why current solutions fail",
    "solution": "Exactly how this solves it — the unique mechanism/approach",
    "targetCustomer": "Specific persona with demographics, not vague segments",
    "businessModel": "Revenue model with concrete unit economics",
    "pricing": "Specific pricing tiers with justification",
    "marketSizeEstimate": "TAM/SAM/SOM with reasoning",
    "competitiveAdvantage": "The specific edge — why this is hard to copy. Name existing competitors and explain what they're missing",
    "goToMarket": "Concrete first 6 months plan with specific channels and milestones",
    "risks": [
      {"risk": "Specific risk", "mitigation": "Concrete mitigation strategy"}
    ],
    "validationSteps": ["Specific action to validate THIS WEEK", "Step 2", "Step 3"]
  }
]

Return ONLY the JSON array`;

  console.log("  ↳ Running Claude CLI for idea generation...");

  const result = await runClaude(prompt);

  const jsonStr = extractJson(result);
  let ideas: StartupIdea[];
  try {
    ideas = z.array(StartupIdeaSchema).parse(JSON.parse(jsonStr));
  } catch {
    writeFileSync(resolve(outputDir, "ideas_raw.txt"), result, "utf-8");
    throw new Error(
      "Failed to parse ideas output as JSON. Raw output saved to ideas_raw.txt"
    );
  }

  writeFileSync(checkpointPath, JSON.stringify(ideas, null, 2), "utf-8");
  console.log(`  ↳ ${ideas.length} ideas saved to ideas.json`);

  return ideas;
}

export async function scoreAndRankIdeas(
  ideas: StartupIdea[],
  topN: number,
  outputDir: string
): Promise<ScoredIdea[]> {
  const checkpointPath = resolve(outputDir, "scored.json");

  if (existsSync(checkpointPath)) {
    console.log("  ↳ Found scored checkpoint, loading...");
    const cached = JSON.parse(readFileSync(checkpointPath, "utf-8"));
    return z.array(ScoredIdeaSchema).parse(cached);
  }

  const prompt = `You are a startup evaluator. Score and rank these ${ideas.length} niche startup ideas.

**Ideas:**
${JSON.stringify(ideas, null, 2)}

Score each on (1-10):
- problemSeverity (weight 0.25): How painful and frequent is this problem?
- marketTiming (weight 0.20): Is the market ready NOW? Are there tailwinds?
- executionFeasibility (weight 0.20): Can a solo dev build MVP in 4-8 weeks?
- defensibility (weight 0.20): Network effects, data moats, switching costs?
- revenueClarity (weight 0.15): How obvious is the path to first $1K MRR?

Calculate weightedTotal = problemSeverity*0.25 + marketTiming*0.20 + executionFeasibility*0.20 + defensibility*0.20 + revenueClarity*0.15

For ALL ${topN} ideas, add "foundersQuickStart" — a specific, actionable paragraph: what to build in week 1, who to talk to, what to validate, first launch channel.

Return ONLY a valid JSON array sorted by rank (best first):

[
  {
    "name": "...", "oneLiner": "...", "problem": "...", "solution": "...",
    "targetCustomer": "...", "businessModel": "...", "pricing": "...",
    "marketSizeEstimate": "...", "competitiveAdvantage": "...", "goToMarket": "...",
    "risks": [{"risk": "...", "mitigation": "..."}],
    "validationSteps": ["..."],
    "scores": {
      "problemSeverity": 8, "marketTiming": 7, "executionFeasibility": 9,
      "defensibility": 6, "revenueClarity": 8, "weightedTotal": 7.6
    },
    "rank": 1,
    "foundersQuickStart": "Week 1: Build a simple..."
  }
]

Return ONLY the JSON array`;

  console.log("  ↳ Running Claude CLI for scoring & ranking...");

  const result = await runClaude(prompt);

  const jsonStr = extractJson(result);
  let scored: ScoredIdea[];
  try {
    scored = z.array(ScoredIdeaSchema).parse(JSON.parse(jsonStr));
  } catch {
    writeFileSync(resolve(outputDir, "scored_raw.txt"), result, "utf-8");
    throw new Error(
      "Failed to parse scored output as JSON. Raw output saved to scored_raw.txt"
    );
  }

  scored.sort((a, b) => a.rank - b.rank);

  writeFileSync(checkpointPath, JSON.stringify(scored, null, 2), "utf-8");
  console.log(`  ↳ ${scored.length} scored ideas saved to scored.json`);

  return scored;
}
