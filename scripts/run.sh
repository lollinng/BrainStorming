#!/bin/bash
set -euo pipefail
export HOME="${HOME:-$(eval echo ~)}"
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

LOG_FILE="$PROJECT_DIR/output/cron.log"
mkdir -p "$PROJECT_DIR/output"
# Rotate log (keep last 1000 lines)
tail -1000 "$LOG_FILE" > "$LOG_FILE.tmp" 2>/dev/null && mv "$LOG_FILE.tmp" "$LOG_FILE" || true

exec >> "$LOG_FILE" 2>&1
echo ""
echo "=== Cron run: $(date '+%Y-%m-%d %H:%M:%S') ==="

# Run pipeline (generates reports + whatsapp.txt, skips sending)
npx tsx src/index.ts --skip-send

# Send WhatsApp via Baileys (reads WHATSAPP_RECIPIENTS from .env)
TODAY=$(date '+%Y-%m-%d')
# Find the output dir (could be date-only or date-topic-slug)
OUTDIR=$(ls -dt "$PROJECT_DIR/output/$TODAY"* 2>/dev/null | head -1)

if [ -n "$OUTDIR" ] && [ -f "$OUTDIR/whatsapp.txt" ]; then
  echo "[INFO] Sending WhatsApp from $OUTDIR/whatsapp.txt"
  node scripts/send-whatsapp.mjs "$OUTDIR/whatsapp.txt"
  echo "[INFO] WhatsApp sent"
else
  echo "[WARN] No whatsapp.txt found for $TODAY"
fi

echo "=== Done: $(date '+%Y-%m-%d %H:%M:%S') ==="
