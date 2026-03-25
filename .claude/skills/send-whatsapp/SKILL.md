---
name: send-whatsapp
description: Send a WhatsApp message to a phone number using the Baileys-based script
argument-hint: ["message"] or ["+91XXX" "message"]
---

Send a WhatsApp message. No research, no reasoning — just delivers the message.

## Instructions

### With default recipients (no number provided)

Sends to all numbers in `WHATSAPP_RECIPIENTS` from `.env`:

```bash
node scripts/send-whatsapp.mjs "message here"
```

### With a specific number

```bash
node scripts/send-whatsapp.mjs "+91XXXXXXXXXX" "message here"
```

### Multiple custom numbers

```bash
node scripts/send-whatsapp.mjs "+91XXX,+91YYY" "message here"
```

IMPORTANT: Always set `timeout: 60000` on the Bash tool call to prevent Claude timeout.
