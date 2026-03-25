#!/usr/bin/env node
/**
 * Connect to WhatsApp and send a message to one or more recipients.
 *
 * Usage:
 *   node scripts/send-whatsapp.mjs "hello"                           # uses WHATSAPP_RECIPIENTS from .env
 *   node scripts/send-whatsapp.mjs "+91XXXXXXXXXX" "hello"           # specific number
 *   node scripts/send-whatsapp.mjs "+91XXX,+91YYY,+91ZZZ" "hello"   # multiple numbers
 *
 * Comma-separated numbers send to all in a single session (no reconnect needed).
 * First run: shows QR code to pair. Subsequent runs: auto-connects.
 */
import makeWASocket, { DisconnectReason, initAuthCreds, BufferJSON } from '@whiskeysockets/baileys';
import { proto } from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcodeTerminal from 'qrcode-terminal';
import { join, dirname } from 'path';
import { homedir } from 'os';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { config } from 'dotenv';

// Load .env from project root
const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: join(__dirname, '..', '.env') });

// ── Config ────────────────────────────────────────────────────
const storeDir = join(homedir(), '.whatsapp-mcp');
mkdirSync(storeDir, { recursive: true });
const STORE_FILE = join(storeDir, 'auth-store.json');

// If only one arg, treat it as the message (or a .txt file path) and use env defaults
let toArg, message;
if (process.argv.length === 3) {
  const arg = process.argv[2];
  // If arg is a .txt file that exists, read message from it
  if (arg.endsWith('.txt') && existsSync(arg)) {
    message = readFileSync(arg, 'utf-8');
  } else {
    message = arg;
  }
  toArg = process.env.WHATSAPP_RECIPIENTS;
  if (!toArg) {
    console.error('No recipients: pass a number or set WHATSAPP_RECIPIENTS in .env');
    process.exit(1);
  }
} else {
  toArg = process.argv[2];
  message = process.argv[3];
}

if (!toArg || !message) {
  console.error('Usage: node scripts/send-whatsapp.mjs "hello"  (uses .env defaults)');
  console.error('       node scripts/send-whatsapp.mjs "+91XXX" "hello"');
  process.exit(1);
}

// Use group JID if set, otherwise fall back to individual numbers
const groupJid = process.env.WHATSAPP_GROUP;
let jids, recipients;
if (groupJid) {
  jids = [groupJid];
  recipients = [groupJid];
} else {
  recipients = toArg.split(',').map(n => n.trim()).filter(Boolean);
  jids = recipients.map(n => n.replace(/[+\s-]/g, '') + '@s.whatsapp.net');
}

const logger = pino({ level: 'silent' });

// ── Single-file auth state (never deletes keys) ──────────────
function useSingleFileAuthState(file) {
  let data = { creds: initAuthCreds(), keys: {} };

  if (existsSync(file)) {
    try {
      const raw = readFileSync(file, 'utf-8');
      data = JSON.parse(raw, BufferJSON.reviver);
    } catch {
      data = { creds: initAuthCreds(), keys: {} };
    }
  }

  function save() {
    writeFileSync(file, JSON.stringify(data, BufferJSON.replacer));
  }

  return {
    state: {
      creds: data.creds,
      keys: {
        get: async (type, ids) => {
          const result = {};
          for (const id of ids) {
            const key = `${type}-${id}`;
            let value = data.keys[key] ?? null;
            if (type === 'app-state-sync-key' && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value);
            }
            result[id] = value;
          }
          return result;
        },
        set: async (keyData) => {
          for (const category in keyData) {
            for (const id in keyData[category]) {
              const key = `${category}-${id}`;
              const value = keyData[category][id];
              if (value) {
                data.keys[key] = value;
              } else {
                delete data.keys[key];
              }
            }
          }
          save();
        },
      },
    },
    saveCreds: () => {
      save();
    },
  };
}

// ── Main ──────────────────────────────────────────────────────
const { state, saveCreds } = useSingleFileAuthState(STORE_FILE);
let sent = false;

function createSocket() {
  const sock = makeWASocket({
    auth: state,
    logger,
    browser: ['Mac OS', 'Chrome', '14.4.1'],
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log('\nScan QR with WhatsApp > Linked Devices > Link a Device:\n');
      qrcodeTerminal.generate(qr, { small: true }, (ascii) => {
        console.log(ascii);
      });
    }

    if (update.isNewLogin) {
      console.log('Pairing accepted!');
    }

    if (connection === 'open') {
      saveCreds();

      if (!sent) {
        sent = true;
        try {
          for (let i = 0; i < jids.length; i++) {
            await sock.sendMessage(jids[i], { text: message });
            console.log(`Sent to ${recipients[i]}`);
            // Small delay between sends to avoid rate limiting
            if (i < jids.length - 1) {
              await new Promise(r => setTimeout(r, 1000));
            }
          }
          saveCreds();
          setTimeout(() => process.exit(0), 1500);
        } catch (err) {
          console.error('Send failed:', err.message);
          process.exit(1);
        }
      }
    }

    if (connection === 'close') {
      const code =
        lastDisconnect?.error?.output?.statusCode ??
        lastDisconnect?.error?.error?.output?.statusCode ??
        0;

      if (code === DisconnectReason.loggedOut || code === 403 || code === 440) {
        console.error(`Fatal (${code}). Remove linked device and re-run.`);
        process.exit(1);
      }

      saveCreds();
      setTimeout(createSocket, 2000);
    }
  });
}

createSocket();
