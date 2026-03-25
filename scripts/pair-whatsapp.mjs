#!/usr/bin/env node
import makeWASocket, { DisconnectReason, useMultiFileAuthState } from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcodeTerminal from 'qrcode-terminal';
import { join } from 'path';
import { homedir } from 'os';
import { mkdirSync, readdirSync, watch } from 'fs';

const authDir = join(homedir(), '.whatsapp-mcp', 'baileys_auth_info');
mkdirSync(authDir, { recursive: true });

// Watch the auth directory for changes
const watcher = watch(authDir, (event, filename) => {
  const count = readdirSync(authDir).length;
  console.log(`[FS] ${event}: ${filename} (${count} files now)`);
});

const logger = pino({ level: 'silent' });

async function main() {
  const { state, saveCreds } = await useMultiFileAuthState(authDir);

  function createSocket() {
    console.log('Connecting to WhatsApp...');

    const sock = makeWASocket({
      auth: state,
      logger,
      browser: ['Mac OS', 'Chrome', '14.4.1'],
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        console.log('\nScan this QR with WhatsApp > Linked Devices > Link a Device:\n');
        qrcodeTerminal.generate(qr, { small: true }, (ascii) => {
          console.log(ascii);
        });
      }

      if (update.isNewLogin) {
        console.log('Pairing accepted!');
      }

      if (connection === 'open') {
        await saveCreds();
        const files = readdirSync(authDir);
        console.log(`\nConnected! Auth dir: ${files.length} files.`);
        console.log('Keeping alive — press Ctrl+C when done.\n');
      }

      if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode ??
                     lastDisconnect?.error?.error?.output?.statusCode ?? 0;

        if (code === DisconnectReason.loggedOut || code === 403 || code === 440) {
          console.error(`Fatal (${code}). Remove linked device and re-run.`);
          process.exit(1);
        }

        console.log(`Disconnect (${code}), flushing creds...`);
        await saveCreds();
        const files = readdirSync(authDir);
        console.log(`Auth dir after flush: ${files.length} files. Reconnecting...`);
        setTimeout(createSocket, 2000);
      }
    });
  }

  createSocket();
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
