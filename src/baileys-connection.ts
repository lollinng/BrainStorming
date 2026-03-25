/**
 * Baileys v6 (@whiskeysockets/baileys ^6.6.0+) — Robust Connection Pattern
 *
 * Handles:
 *   - 515 "Stream Errored (restart required)" during initial pairing
 *   - Credential persistence via useMultiFileAuthState (called ONCE)
 *   - Proper reconnection with credential flush before restart
 *   - All DisconnectReason codes with appropriate actions
 *
 * Sources & references:
 *   - Official example: https://github.com/WhiskeySockets/Baileys/blob/master/Example/example.ts
 *   - Baileys wiki:     https://baileys.wiki/docs/socket/connecting/
 *   - 515 bug analysis: https://github.com/WhiskeySockets/Baileys/issues/1218
 *   - 515 pairing fix:  https://github.com/WhiskeySockets/Baileys/issues/313
 *   - getStatusCode bug: https://github.com/openclaw/openclaw/issues/33961
 */

import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WASocket,
  type WAMessageContent,
  type WAMessageKey,
  type CacheStore,
  Browsers,
} from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import NodeCache from "@cacheable/node-cache";
import pino from "pino";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const AUTH_FOLDER = "./baileys_auth_info";
const USE_PAIRING_CODE = true; // set false for QR mode
const PHONE_NUMBER = process.env.WA_PHONE_NUMBER || ""; // E.164 without +, e.g. "19995551234"
const RECONNECT_DELAY_MS = 3_000; // base delay before reconnecting
const MAX_RECONNECT_ATTEMPTS = 10;

const logger = pino({
  level: process.env.LOG_LEVEL || "warn",
});

// ---------------------------------------------------------------------------
// These MUST live OUTSIDE the connection function so they survive reconnects
// ---------------------------------------------------------------------------

// Retry counter cache — prevents infinite decrypt/encrypt retry loops
const msgRetryCounterCache = new NodeCache() as CacheStore;

// Track reconnect attempts for exponential backoff
let reconnectAttempts = 0;

// The live socket reference (updated on each reconnect)
let sock: WASocket | null = null;

// ---------------------------------------------------------------------------
// Defensive status code extraction
//
// lastDisconnect can be:
//   { error: Boom }                    — typical case
//   { error: { error: Boom, date } }   — wrapper case (the known bug)
//   undefined                          — unknown disconnect
// ---------------------------------------------------------------------------
function getStatusCode(lastDisconnect: { error: Error | undefined } | undefined): number | undefined {
  if (!lastDisconnect?.error) return undefined;

  const err = lastDisconnect.error;

  // Direct Boom error
  const directCode = (err as Boom)?.output?.statusCode;
  if (directCode) return directCode;

  // Wrapped Boom error — the getStatusCode() bug workaround
  const wrappedErr = (err as any)?.error;
  if (wrappedErr) {
    const wrappedCode = (wrappedErr as Boom)?.output?.statusCode;
    if (wrappedCode) return wrappedCode;
  }

  // Fallback: check .status property
  const fallback = (err as any)?.status;
  if (typeof fallback === "number") return fallback;

  return undefined;
}

// ---------------------------------------------------------------------------
// Delay helper
// ---------------------------------------------------------------------------
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// Main connection function
//
// CRITICAL: useMultiFileAuthState is called ONCE here. The returned `state`
// object holds live in-memory references that Baileys mutates. `saveCreds`
// flushes the current in-memory state to disk. Both are reused across
// reconnects by passing them into `createSocket`.
// ---------------------------------------------------------------------------
export async function startBaileysConnection(): Promise<WASocket> {
  // ----- STEP 1: Initialize auth state ONCE -----
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER);

  logger.info("Auth state loaded from %s", AUTH_FOLDER);

  // ----- STEP 2: Create the initial socket -----
  sock = await createSocket(state, saveCreds);
  return sock;
}

// ---------------------------------------------------------------------------
// Socket factory — called on initial connect AND on every reconnect.
// Receives the SAME state/saveCreds from the single useMultiFileAuthState call.
// ---------------------------------------------------------------------------
async function createSocket(
  state: Awaited<ReturnType<typeof useMultiFileAuthState>>["state"],
  saveCreds: Awaited<ReturnType<typeof useMultiFileAuthState>>["saveCreds"],
): Promise<WASocket> {
  const { version, isLatest } = await fetchLatestBaileysVersion();
  logger.info({ version: version.join("."), isLatest }, "Using WA Web version");

  const socket = makeWASocket({
    version,
    logger,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger),
    },
    browser: Browsers.ubuntu("BrainstormIdeas"),
    msgRetryCounterCache,
    generateHighQualityLinkPreview: true,
    // Print QR to terminal only in QR mode
    printQRInTerminal: !USE_PAIRING_CODE,
    // Tuning for stability
    connectTimeoutMs: 20_000,
    keepAliveIntervalMs: 25_000,
    // Message retrieval callback — implement with your message store
    getMessage,
  });

  // -------------------------------------------------------------------
  // Event handling via batch processor (more efficient than individual
  // listeners — all events in a single tick are processed together)
  // -------------------------------------------------------------------
  socket.ev.process(async (events) => {
    // ----- CONNECTION LIFECYCLE -----
    if (events["connection.update"]) {
      const update = events["connection.update"];
      const { connection, lastDisconnect, qr } = update;

      // --- Pairing code request (fires when we get the first QR) ---
      if (qr && USE_PAIRING_CODE && !socket.authState.creds.registered) {
        if (!PHONE_NUMBER) {
          logger.error("WA_PHONE_NUMBER not set — cannot request pairing code");
        } else {
          try {
            const code = await socket.requestPairingCode(PHONE_NUMBER);
            console.log(`\n==============================`);
            console.log(`  Pairing code: ${code}`);
            console.log(`  Enter this in WhatsApp > Linked Devices > Link with phone number`);
            console.log(`==============================\n`);
          } catch (err) {
            logger.error({ err }, "Failed to request pairing code");
          }
        }
      }

      // --- Connection opened successfully ---
      if (connection === "open") {
        reconnectAttempts = 0; // reset backoff
        logger.info("Connection opened successfully");
        console.log("WhatsApp connected!");
      }

      // --- Connection closed — decide whether to reconnect ---
      if (connection === "close") {
        const statusCode = getStatusCode(lastDisconnect);
        const errorMessage = lastDisconnect?.error?.message || "unknown";

        logger.warn(
          { statusCode, errorMessage, reconnectAttempts },
          "Connection closed",
        );

        // ---- Determine action based on disconnect reason ----
        switch (statusCode) {
          // FATAL: Do NOT reconnect
          case DisconnectReason.loggedOut: // 401
            console.error(
              "Logged out of WhatsApp. Delete the auth folder and re-pair.",
            );
            logger.fatal("Logged out — not reconnecting");
            process.exit(1);
            break;

          case DisconnectReason.forbidden: // 403
            console.error("Forbidden — account may be banned.");
            logger.fatal("Forbidden — not reconnecting");
            process.exit(1);
            break;

          case DisconnectReason.connectionReplaced: // 440
            console.error(
              "Connection replaced by another client. Only one active session allowed.",
            );
            logger.fatal("Connection replaced — not reconnecting");
            process.exit(1);
            break;

          // BAD SESSION: Delete creds and re-pair
          case DisconnectReason.badSession: // 500
            console.error(
              "Bad session detected. You may need to delete auth folder and re-pair.",
            );
            logger.error("Bad session — will attempt reconnect with existing creds");
            await scheduleReconnect(state, saveCreds);
            break;

          // RESTART REQUIRED (515): The critical case during pairing
          // WhatsApp sends this during key exchange. We MUST flush creds
          // to disk before reconnecting, otherwise the new socket reads
          // stale/empty credentials.
          case DisconnectReason.restartRequired: // 515
            logger.info(
              "Restart required (515) — flushing credentials before reconnect",
            );
            try {
              await saveCreds(); // <-- CRITICAL: flush creds to disk NOW
            } catch (err) {
              logger.error({ err }, "Failed to flush creds before 515 reconnect");
            }
            // Use shorter delay for 515 — it's an expected part of pairing
            reconnectAttempts = 0; // don't count 515 toward backoff
            await delay(1_000);
            sock = await createSocket(state, saveCreds);
            break;

          // TRANSIENT ERRORS: Reconnect with backoff
          case DisconnectReason.connectionClosed: // 428
          case DisconnectReason.connectionLost: // 408
          case DisconnectReason.timedOut: // 408
          case DisconnectReason.multideviceMismatch: // 411
          case DisconnectReason.unavailableService: // 503
          default:
            // Default: any unrecognized code is treated as transient
            await scheduleReconnect(state, saveCreds);
            break;
        }
      }
    }

    // ----- CREDENTIAL UPDATES — ALWAYS PERSIST -----
    if (events["creds.update"]) {
      await saveCreds();
      logger.debug("Credentials saved");
    }

    // ----- MESSAGE HANDLING -----
    if (events["messages.upsert"]) {
      const upsert = events["messages.upsert"];
      if (upsert.type === "notify") {
        for (const msg of upsert.messages) {
          // Your message handling logic here
          const text =
            msg.message?.conversation ||
            msg.message?.extendedTextMessage?.text;
          if (text && !msg.key.fromMe) {
            logger.info(
              { from: msg.key.remoteJid, text },
              "Incoming message",
            );
          }
        }
      }
    }

    // ----- HISTORY SYNC -----
    if (events["messaging-history.set"]) {
      const { chats, contacts, messages, isLatest, progress, syncType } =
        events["messaging-history.set"];
      logger.info(
        { chats: chats.length, contacts: contacts.length, messages: messages.length, isLatest, progress },
        "History sync received",
      );
    }
  });

  return socket;
}

// ---------------------------------------------------------------------------
// Reconnect with exponential backoff
// ---------------------------------------------------------------------------
async function scheduleReconnect(
  state: Awaited<ReturnType<typeof useMultiFileAuthState>>["state"],
  saveCreds: Awaited<ReturnType<typeof useMultiFileAuthState>>["saveCreds"],
): Promise<void> {
  reconnectAttempts++;

  if (reconnectAttempts > MAX_RECONNECT_ATTEMPTS) {
    logger.fatal(
      "Exceeded max reconnect attempts (%d). Giving up.",
      MAX_RECONNECT_ATTEMPTS,
    );
    console.error(
      `Failed to reconnect after ${MAX_RECONNECT_ATTEMPTS} attempts. Exiting.`,
    );
    process.exit(1);
  }

  // Exponential backoff: 3s, 6s, 12s, 24s, ... capped at 60s
  const backoff = Math.min(
    RECONNECT_DELAY_MS * Math.pow(2, reconnectAttempts - 1),
    60_000,
  );

  logger.info(
    "Reconnecting in %dms (attempt %d/%d)",
    backoff,
    reconnectAttempts,
    MAX_RECONNECT_ATTEMPTS,
  );
  console.log(
    `Reconnecting in ${(backoff / 1000).toFixed(1)}s (attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})...`,
  );

  await delay(backoff);

  // Flush any pending credential writes before reconnecting
  try {
    await saveCreds();
  } catch (err) {
    logger.error({ err }, "Failed to flush creds before reconnect");
  }

  sock = await createSocket(state, saveCreds);
}

// ---------------------------------------------------------------------------
// getMessage callback — Baileys calls this when it needs to retry a message.
// In production, implement this to retrieve messages from your store/database.
// ---------------------------------------------------------------------------
async function getMessage(
  key: WAMessageKey,
): Promise<WAMessageContent | undefined> {
  // TODO: Replace with actual message store lookup
  return undefined;
}

// ---------------------------------------------------------------------------
// Public API: Get the current live socket
// ---------------------------------------------------------------------------
export function getSocket(): WASocket | null {
  return sock;
}

// ---------------------------------------------------------------------------
// Public API: Send a message through the current socket
// ---------------------------------------------------------------------------
export async function sendMessage(
  jid: string,
  content: { text: string } | { image: { url: string }; caption?: string },
): Promise<void> {
  if (!sock) {
    throw new Error("WhatsApp socket not connected");
  }
  await sock.sendMessage(jid, content);
}

// ---------------------------------------------------------------------------
// Graceful shutdown
// ---------------------------------------------------------------------------
async function shutdown(): Promise<void> {
  logger.info("Shutting down...");
  if (sock) {
    sock.end(undefined);
    sock = null;
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// ---------------------------------------------------------------------------
// Standalone entry point — run this file directly to test the connection
// ---------------------------------------------------------------------------
const isDirectRun =
  process.argv[1]?.endsWith("baileys-connection.ts") ||
  process.argv[1]?.endsWith("baileys-connection.js");

if (isDirectRun) {
  startBaileysConnection().catch((err) => {
    console.error("Fatal error starting Baileys connection:", err);
    process.exit(1);
  });
}
