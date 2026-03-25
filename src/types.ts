import { z } from "zod";

// --- Domain Config ---

export interface DomainConfig {
  calendar: Record<string, string>;
  weekly: Record<string, string | null>;
  rotation: string[];
  settings: {
    recipient: string;
    max_ideas: number;
    top_ideas: number;
    whatsapp_recipient?: string;
  };
}

// --- Research ---

export interface ResearchResult {
  domain: string;
  timestamp: string;
  marketSize: string;
  competitors: Array<{
    name: string;
    description: string;
    funding?: string;
  }>;
  painPoints: string[];
  trends: string[];
  regulatoryLandscape: string;
  recentFunding: string[];
  gaps: string[];
  sources: string[];
  summary: string;
}

// --- Academic Research ---

export interface AcademicResearchResult {
  domain: string;
  timestamp: string;
  overview: string;
  keyFindings: string[];
  currentState: string;
  majorPlayers: Array<{ name: string; approach: string }>;
  challenges: string[];
  emergingTrends: string[];
  expertInsights: string[];
  regulatoryLandscape: string;
  futureOutlook: string;
  sources: string[];
  summary: string;
}

export const AcademicResearchResultSchema = z.object({
  domain: z.string(),
  timestamp: z.string(),
  overview: z.string(),
  keyFindings: z.array(z.string()),
  currentState: z.string(),
  majorPlayers: z.array(z.object({ name: z.string(), approach: z.string() })),
  challenges: z.array(z.string()),
  emergingTrends: z.array(z.string()),
  expertInsights: z.array(z.string()),
  regulatoryLandscape: z.string(),
  futureOutlook: z.string(),
  sources: z.array(z.string()),
  summary: z.string(),
});

// --- Ideas ---

export interface StartupIdea {
  name: string;
  oneLiner: string;
  problem: string;
  solution: string;
  targetCustomer: string;
  businessModel: string;
  pricing: string;
  marketSizeEstimate: string;
  competitiveAdvantage: string;
  goToMarket: string;
  risks: Array<{ risk: string; mitigation: string }>;
  validationSteps: string[];
}

export interface IdeaScores {
  problemSeverity: number;
  marketTiming: number;
  executionFeasibility: number;
  defensibility: number;
  revenueClarity: number;
  weightedTotal: number;
}

export interface ScoredIdea extends StartupIdea {
  scores: IdeaScores;
  rank: number;
  foundersQuickStart?: string;
}

// --- Build Params ---

export interface BuildParams {
  date: string;
  domain: string;
  research: ResearchResult;
  topIdeas: ScoredIdea[];
  otherIdeas: ScoredIdea[];
  tomorrowDomain: string | null;
}

// --- Pipeline ---

export interface PipelineState {
  date: string;
  domain: string;
  outputDir: string;
  mode: "research" | "startup";
  research?: ResearchResult;
  academicResearch?: AcademicResearchResult;
  ideas?: StartupIdea[];
  scoredIdeas?: ScoredIdea[];
  emailHtml?: string;
  emailSent?: boolean;
}

// --- Zod schemas for parsing Claude CLI output ---

export const ResearchResultSchema = z.object({
  domain: z.string(),
  timestamp: z.string(),
  marketSize: z.string(),
  competitors: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      funding: z.string().optional(),
    })
  ),
  painPoints: z.array(z.string()),
  trends: z.array(z.string()),
  regulatoryLandscape: z.string(),
  recentFunding: z.array(z.string()),
  gaps: z.array(z.string()),
  sources: z.array(z.string()),
  summary: z.string(),
});

export const StartupIdeaSchema = z.object({
  name: z.string(),
  oneLiner: z.string(),
  problem: z.string(),
  solution: z.string(),
  targetCustomer: z.string(),
  businessModel: z.string(),
  pricing: z.string(),
  marketSizeEstimate: z.string(),
  competitiveAdvantage: z.string(),
  goToMarket: z.string(),
  risks: z.array(z.object({ risk: z.string(), mitigation: z.string() })),
  validationSteps: z.array(z.string()),
});

export const IdeaScoresSchema = z.object({
  problemSeverity: z.number().min(1).max(10),
  marketTiming: z.number().min(1).max(10),
  executionFeasibility: z.number().min(1).max(10),
  defensibility: z.number().min(1).max(10),
  revenueClarity: z.number().min(1).max(10),
  weightedTotal: z.number(),
});

export const ScoredIdeaSchema = StartupIdeaSchema.extend({
  scores: IdeaScoresSchema,
  rank: z.number(),
  foundersQuickStart: z.string().optional(),
});
