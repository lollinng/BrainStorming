---
name: brainstorm
description: Research a domain and generate niche startup ideas with scoring
argument-hint: <topic> [--startup] [--concise | --detailed] [--email]
---

Run the brainstorming pipeline for a custom topic.

## Modes

- **Research mode** (default): Deep academic research only — no startup ideas, no scoring. Produces a research report with key findings, major players, challenges, trends, and expert insights.
- **Startup mode** (`--startup`): Full startup pipeline — research competitors/gaps, generate ideas, score and rank them.

## Flags

- `--startup`: Run in startup mode (idea generation + scoring). Without this flag, runs research-only.
- `--concise` (default): Quick research, max **2 minutes**. Short WhatsApp-friendly summary (~500 chars).
- `--detailed`: Thorough research, max **7 minutes**. Full analysis (~2000 chars).
- `--email`: Also send the report via email. **Off by default** — WhatsApp always sends, email only when this flag is present.
- `--dry-run`: Skip all sending (WhatsApp + email). Just show the output.

Examples:
```
/brainstorm "quantum computing"
/brainstorm "AI for pet care" --startup --detailed
/brainstorm "niche SaaS for dentists" --concise --email
/brainstorm "vertical SaaS" --startup --detailed --email
/brainstorm "AI for pet care" --detailed --email --dry-run
```

## Instructions

### 1. Parse the arguments

Extract the topic text and flags from `$ARGUMENTS`:
- Strip `--startup`, `--concise`, `--detailed`, `--dry-run`, `--email` from the topic string
- If neither `--concise` nor `--detailed` is present, default to `--concise`
- If `--startup` is NOT present, run in research mode (default)
- If `--email` is NOT present, email is skipped

### 2. Run research (respect mode + time flag)

**If `--concise`:**
- Do NOT run the full pipeline (`src/index.ts`). It takes too long.
- Instead, use a single Explore agent (quick thoroughness) to do a fast web search on the topic. Cap research to ~2 minutes.
- **Research mode (default):** Produce a short academic summary: overview, top 3-5 key findings, 2-3 challenges, 2-3 trends. Format as a compact WhatsApp message under 500 chars.
- **Startup mode (`--startup`):** Produce a short summary: top 3-5 competitors (1 line each), 3-4 market gaps, 2-3 niche opportunities, viability score (1-10). Format as a compact WhatsApp message under 500 chars.

**If `--detailed`:**
- Determine the output folder name: `output/$(date +%Y-%m-%d)-<slug>` where `<slug>` is the topic lowercased, non-alphanumeric replaced with hyphens, truncated to 40 chars. Store this path in a variable — use it everywhere instead of globs.
- Run the pipeline with the right flags:
  - If `--email` is present (and NOT `--dry-run`): run WITHOUT `--skip-send` so the pipeline sends email itself. Only WhatsApp is handled by the skill.
  - Otherwise: run with `--skip-send`.
  - If `--startup` is present: add `--startup` to the pipeline command.
```bash
# Research mode (default), no email:
npx tsx src/index.ts --topic "<extracted topic>" --skip-send
# Startup mode, no email:
npx tsx src/index.ts --topic "<extracted topic>" --startup --skip-send
# Research mode, with email:
npx tsx src/index.ts --topic "<extracted topic>"
# Startup mode, with email:
npx tsx src/index.ts --topic "<extracted topic>" --startup
```
- IMPORTANT: Set `timeout: 900000` (15 minutes) on the Bash tool call. The research stage alone can take 7-12 minutes — an 8-minute timeout will kill the pipeline mid-research.
- NOTE: Use `--skip-send`, NOT `--dry-run`. The `--dry-run` flag is reserved for when the user explicitly passes it.

### 3. Send via WhatsApp

The pipeline always writes `whatsapp.txt` to the output folder (even with `--skip-send`). Use it directly — do NOT compose the message yourself.

Recipients are configured in `.env` as `WHATSAPP_RECIPIENTS`. The script reads them automatically when no number is passed:

```bash
node scripts/send-whatsapp.mjs "$(cat '<output-folder>/whatsapp.txt')"
```

For concise mode (no output folder), pass the composed message directly:

```bash
node scripts/send-whatsapp.mjs "message here"
```

IMPORTANT: Always set `timeout: 60000` on the Bash tool call to prevent Claude timeout.

If `--dry-run` is present, skip the WhatsApp send and just show the message content.

### 4. Open the summary

Use the exact output folder path (not a glob):
```bash
open "<output-folder>/summary.html"
```

### 5. Report to user

Tell the user:
- The mode used (research/startup) and depth (concise/detailed)
- For research mode: number of key findings and sources
- For startup mode: the top-ranked idea and score (read from `scored.json`)
- That WhatsApp messages were sent (or skipped if dry-run)
- Whether email was sent (only if `--email` was used)
- Where output files are saved (if detailed mode ran the pipeline)
