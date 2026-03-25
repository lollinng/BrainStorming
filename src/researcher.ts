import { spawn } from "child_process";
import { writeFileSync, existsSync, readFileSync } from "fs";
import { resolve } from "path";
import {
  ResearchResultSchema,
  AcademicResearchResultSchema,
  type ResearchResult,
  type AcademicResearchResult,
} from "./types.js";

function cleanEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return env;
}

function runClaude(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("claude", ["-p", "--output-format", "text", "--allowedTools", "WebSearch,WebFetch"], {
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
      reject(new Error(`claude timed out after 12 minutes. stderr: ${stderr}`));
    }, 720_000);
  });
}

function extractJson(text: string): string {
  const codeBlockMatch = text.match(/```(?:json)?\s*\n([\s\S]*?)\n```/);
  if (codeBlockMatch) return codeBlockMatch[1].trim();
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (jsonMatch) return jsonMatch[0];
  return text;
}

export async function runResearch(
  domain: string,
  outputDir: string,
  mode: "research" | "startup" = "startup"
): Promise<ResearchResult | AcademicResearchResult> {
  if (mode === "research") {
    return runAcademicResearch(domain, outputDir);
  }
  return runStartupResearch(domain, outputDir);
}

async function runStartupResearch(
  domain: string,
  outputDir: string
): Promise<ResearchResult> {
  const checkpointPath = resolve(outputDir, "research.json");

  if (existsSync(checkpointPath)) {
    console.log("  ↳ Found research checkpoint, loading...");
    const cached = JSON.parse(readFileSync(checkpointPath, "utf-8"));
    return ResearchResultSchema.parse(cached);
  }

  const prompt = `You are a startup research analyst specializing in finding UNDERSERVED niches with low competition. Research the following domain using web search:

**Domain: "${domain}"**

Focus specifically on:
- Sub-niches within this domain where VERY FEW startups exist (< 5 notable players)
- Gaps that big companies are ignoring
- Frustrated users whose needs are unmet by current solutions
- Emerging shifts that haven't been capitalized on yet

Search the web extensively. Return ONLY a valid JSON object (no markdown, no explanation):

{
  "domain": "${domain}",
  "timestamp": "${new Date().toISOString()}",
  "marketSize": "Market size with growth projections, focus on underserved sub-segments",
  "competitors": [
    {"name": "Company Name", "description": "What they do", "funding": "Known funding"}
  ],
  "painPoints": ["Specific unmet customer pain point 1", ...],
  "trends": ["Emerging trend creating new opportunity 1", ...],
  "regulatoryLandscape": "Key regulations and upcoming changes creating opportunities",
  "recentFunding": ["Recent funding activity showing where money is flowing", ...],
  "gaps": ["Specific underserved niche with few/no startups 1", ...],
  "sources": ["https://source1.com", ...],
  "summary": "3-4 sentence summary focused on the biggest UNDERSERVED opportunities"
}

Requirements:
- Search for REAL, current data
- Focus on identifying niches with FEWER than 5 competitors
- Include at least 5 specific pain points from real users (forums, Reddit, reviews)
- Include at least 5 gaps where no good solution exists yet
- Prioritize quality of insights over quantity
- Return ONLY the JSON object`;

  console.log("  ↳ Running Claude CLI for web research...");

  const result = await runClaude(prompt);

  const jsonStr = extractJson(result);
  let parsed: ResearchResult;
  try {
    parsed = ResearchResultSchema.parse(JSON.parse(jsonStr));
  } catch {
    writeFileSync(resolve(outputDir, "research_raw.txt"), result, "utf-8");
    throw new Error(
      "Failed to parse research output as JSON. Raw output saved to research_raw.txt"
    );
  }

  writeFileSync(checkpointPath, JSON.stringify(parsed, null, 2), "utf-8");
  console.log("  ↳ Research saved to research.json");

  return parsed;
}

async function runAcademicResearch(
  domain: string,
  outputDir: string
): Promise<AcademicResearchResult> {
  const checkpointPath = resolve(outputDir, "research.json");

  if (existsSync(checkpointPath)) {
    console.log("  ↳ Found research checkpoint, loading...");
    const cached = JSON.parse(readFileSync(checkpointPath, "utf-8"));
    return AcademicResearchResultSchema.parse(cached);
  }

  const prompt = `You are a thorough academic research analyst. Conduct deep research on the following domain using web search:

**Domain: "${domain}"**

Provide a comprehensive, informational analysis covering:
- A broad overview of the domain landscape
- Key findings backed by data, statistics, and recent developments
- The current state of the industry or field
- Major players and their approaches (informational, not competitive framing)
- Core challenges facing the domain
- Emerging trends and where the field is heading
- Expert insights and notable perspectives from thought leaders
- Regulatory landscape and policy considerations
- Future outlook with projections

Search the web extensively. Return ONLY a valid JSON object (no markdown, no explanation):

{
  "domain": "${domain}",
  "timestamp": "${new Date().toISOString()}",
  "overview": "Comprehensive 3-5 sentence overview of the domain landscape",
  "keyFindings": ["Key finding with supporting data 1", "Key finding 2", ...],
  "currentState": "Detailed description of where the industry stands today",
  "majorPlayers": [
    {"name": "Organization/Company", "approach": "Their strategy and contribution to the space"}
  ],
  "challenges": ["Major challenge facing the domain 1", ...],
  "emergingTrends": ["Emerging trend shaping the future 1", ...],
  "expertInsights": ["Notable expert perspective or quote 1", ...],
  "regulatoryLandscape": "Overview of regulations, policies, and upcoming changes",
  "futureOutlook": "Where the domain is heading in the next 3-5 years",
  "sources": ["https://source1.com", ...],
  "summary": "3-4 sentence executive summary of the most important takeaways"
}

Requirements:
- Search for REAL, current data — cite statistics and recent developments
- Include at least 5 key findings with supporting evidence
- Include at least 5 major players with their approaches
- Include at least 5 challenges and 5 emerging trends
- Include at least 3 expert insights from real thought leaders
- Provide thorough regulatory context
- Prioritize depth and accuracy over brevity
- Return ONLY the JSON object`;

  console.log("  ↳ Running Claude CLI for academic research...");

  const result = await runClaude(prompt);

  const jsonStr = extractJson(result);
  let parsed: AcademicResearchResult;
  try {
    parsed = AcademicResearchResultSchema.parse(JSON.parse(jsonStr));
  } catch {
    writeFileSync(resolve(outputDir, "research_raw.txt"), result, "utf-8");
    throw new Error(
      "Failed to parse academic research output as JSON. Raw output saved to research_raw.txt"
    );
  }

  writeFileSync(checkpointPath, JSON.stringify(parsed, null, 2), "utf-8");
  console.log("  ↳ Academic research saved to research.json");

  return parsed;
}
