import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import QRCode from 'qrcode';
import type {
  BotCommand,
  BotLogEntry,
  BotRecord,
  PairingMethod,
  WsServerEvent,
} from '../src/types.ts';
import {
  extractAndScanZip,
  getBuiltinCommands,
  safeResolveChild,
} from './zipHandler.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const SESSIONS_DIR = path.join(DATA_DIR, 'sessions');
const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
const BOTS_DB_FILE = path.join(DATA_DIR, 'bots.json');

const BOT_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;
const MAX_LOGS = 120;
const MAX_SENT_IDS = 500;
const logger = pino({ level: 'silent' });

interface RuntimeState {
  socket: WASocket | null;
  reconnectTimer: NodeJS.Timeout | null;
  pairingTimer: NodeJS.Timeout | null;
  reconnectAttempts: number;
  closingIntentionally: boolean;
  sentMessageIds: Set<string>;
}

type Broadcaster = (event: WsServerEvent, ownerId?: string) => void;

export function normalizePhoneNumber(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('0')) {
    digits = '62' + digits.slice(1);
  }
  return digits;
}

export function formatPairingCode(code: string): string {
  const clean = code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  }
  return clean;
}

export function formatUptime(startIso: string | null): string {
  if (!startIso) return '0d 0j 0m 0d';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(startIso).getTime()) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `${days}h ${hours}j ${mins}m`;
  if (hours > 0) return `${hours}j ${mins}m ${secs}d`;
  return `${mins}m ${secs}d`;
}

function getMessageText(message: unknown): string {
  if (!message || typeof message !== 'object') return '';
  const m = message as Record<string, unknown>;
  if (typeof m.conversation === 'string') return m.conversation;
  const ext = m.extendedTextMessage as Record<string, unknown> | undefined;
  if (ext && typeof ext.text === 'string') return ext.text;
  const img = m.imageMessage as Record<string, unknown> | undefined;
  if (img && typeof img.caption === 'string') return img.caption;
  const vid = m.videoMessage as Record<string, unknown> | undefined;
  if (vid && typeof vid.caption === 'string') return vid.caption;
  const eph = m.ephemeralMessage as { message?: unknown } | undefined;
  if (eph?.message) return getMessageText(eph.message);
  return '';
}

export class BotManager {
  private bots = new Map<string, BotRecord>();
  private runtimes = new Map<string, RuntimeState>();
  private logs: BotLogEntry[] = [];
  private broadcast: Broadcaster;
  private saveTimeout: NodeJS.Timeout | null = null;
  private cachedVersion: [number, number, number] | null = null;
  private startedAt = Date.now();

  constructor(broadcast: Broadcaster) {
    this.broadcast = broadcast;
    this.ensureDirs();
    this.loadBots();
  }

  private ensureDirs() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
    fs.mkdirSync(PROJECTS_DIR, { recursive: true });
  }

  private getSessionDir(botId: string): string {
    if (!BOT_ID_REGEX.test(botId)) throw new Error('ID bot tidak valid.');
    const resolved = safeResolveChild(SESSIONS_DIR, botId);
    if (!resolved) throw new Error('Path session bot tidak valid.');
    return resolved;
  }

  private getProjectDir(botId: string): string {
    if (!BOT_ID_REGEX.test(botId)) throw new Error('ID bot tidak valid.');
    const resolved = safeResolveChild(PROJECTS_DIR, botId);
    if (!resolved) throw new Error('Path project bot tidak valid.');
    return resolved;
  }

  private hasRegisteredCreds(botId: string): boolean {
    try {
      const credsPath = path.join(this.getSessionDir(botId), 'creds.json');
      if (!fs.existsSync(credsPath)) return false;
      const raw = JSON.parse(fs.readFileSync(credsPath, 'utf8')) as { registered?: boolean };
      return Boolean(raw?.registered);
    } catch {
      return false;
    }
  }

  private loadBots() {
    try {
      if (!fs.existsSync(BOTS_DB_FILE)) return;
      const raw = JSON.parse(fs.readFileSync(BOTS_DB_FILE, 'utf8')) as BotRecord[];
      if (!Array.isArray(raw)) return;
      for (const item of raw) {
        if (!item?.id || !BOT_ID_REGEX.test(item.id)) continue;
        this.bots.set(item.id, {
          ...item,
          status: 'idle',
          pairingCode: null,
          qrDataUrl: null,
          lastError: null,
          commands: Array.isArray(item.commands) && item.commands.length > 0
            ? item.commands
            : getBuiltinCommands(item.prefix || '.', item.botName || 'Bot'),
        });
      }
    } catch {
      // Corrupt db starts fresh
    }
  }

  private scheduleSave() {
    if (this.saveTimeout) return;
    this.saveTimeout = setTimeout(() => {
      this.saveTimeout = null;
      this.persistNow();
    }, 200);
  }

  private persistNow() {
    try {
      const serializable = Array.from(this.bots.values()).map((bot) => ({
        ...bot,
        pairingCode: null,
        qrDataUrl: null,
      }));
      const tmp = `${BOTS_DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(serializable, null, 2), 'utf8');
      fs.renameSync(tmp, BOTS_DB_FILE);
    } catch {
      // Ignore write error
    }
  }

  private getRuntime(botId: string): RuntimeState {
    let rt = this.runtimes.get(botId);
    if (!rt) {
      rt = {
        socket: null,
        reconnectTimer: null,
        pairingTimer: null,
        reconnectAttempts: 0,
        closingIntentionally: false,
        sentMessageIds: new Set(),
      };
      this.runtimes.set(botId, rt);
    }
    return rt;
  }

  private pushLog(botId: string, level: BotLogEntry['level'], text: string) {
    const bot = this.bots.get(botId);
    const entry: BotLogEntry = {
      id: crypto.randomUUID(),
      botId,
      botName: bot?.botName || bot?.phoneNumber || 'Bot',
      timestamp: new Date().toISOString(),
      level,
      text: text.slice(0, 260),
    };
    this.logs.unshift(entry);
    if (this.logs.length > MAX_LOGS) {
      this.logs.length = MAX_LOGS;
    }
    this.broadcast({ type: 'log:add', log: entry }, bot?.ownerId);
  }

  private emitBot(bot: BotRecord, persist = true) {
    this.broadcast({ type: 'bot:update', bot: { ...bot } }, bot.ownerId);
    if (persist) {
      this.scheduleSave();
    }
  }

  private async getBaileysVersion(): Promise<[number, number, number]> {
    if (this.cachedVersion) return this.cachedVersion;
    try {
      const fetched = await Promise.race([
        fetchLatestBaileysVersion(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000)),
      ]);
      this.cachedVersion = fetched.version;
      return fetched.version;
    } catch {
      return [2, 3000, 1025190524];
    }
  }

  public claimOrphanedBots(ownerId: string) {
    let changed = false;
    for (const bot of this.bots.values()) {
      if (!bot.ownerId) {
        bot.ownerId = ownerId;
        changed = true;
      }
    }
    if (changed) {
      this.persistNow();
    }
  }

  public getSnapshot(ownerId?: string) {
    const bots = this.listBots(ownerId);
    const botIds = new Set(bots.map((b) => b.id));
    const logs = ownerId
      ? this.logs.filter((l) => botIds.has(l.botId)).slice(0, 60)
      : this.logs.slice(0, 60);
    return {
      bots,
      logs,
      serverTime: new Date().toISOString(),
      uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
    };
  }

  public listBots(ownerId?: string): BotRecord[] {
    return Array.from(this.bots.values())
      .filter((b) => (ownerId ? b.ownerId === ownerId : true))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public getBot(id: string, ownerId?: string): BotRecord | undefined {
    if (!BOT_ID_REGEX.test(id)) return undefined;
    const bot = this.bots.get(id);
    if (!bot) return undefined;
    if (ownerId && bot.ownerId !== ownerId) return undefined;
    return bot;
  }

  public resumeAutoStartBots() {
    for (const bot of this.bots.values()) {
      if (bot.autoStart && this.hasRegisteredCreds(bot.id)) {
        this.pushLog(bot.id, 'info', `Melanjutkan koneksi 24 jam untuk ${bot.botName}...`);
        void this.startSocket(bot.id, false);
      }
    }
  }

  public createBot(input: {
    ownerId: string;
    phoneNumber: string;
    pairingMethod: PairingMethod;
    botName?: string;
  }): BotRecord {
    const phone = normalizePhoneNumber(input.phoneNumber || '');
    if (phone.length < 8 || phone.length > 15) {
      throw new Error('Nomor WhatsApp tidak valid. Gunakan format angka seperti 6281234567890.');
    }

    const method: PairingMethod = input.pairingMethod === 'qr' ? 'qr' : 'pairing';
    const defaultName = (input.botName || '').trim().slice(0, 40) || `Sender ${phone.slice(-4)}`;
    const id = `bot_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();

    const record: BotRecord = {
      id,
      ownerId: input.ownerId,
      phoneNumber: phone,
      botName: defaultName,
      prefix: '.',
      pairingMethod: method,
      status: 'connecting',
      pairingCode: null,
      qrDataUrl: null,
      autoStart: true,
      generated: false,
      generatedAt: null,
      connectedAt: null,
      lastSeenAt: null,
      lastError: null,
      messagesIn: 0,
      messagesOut: 0,
      project: null,
      commands: getBuiltinCommands('.', defaultName),
      createdAt: now,
    };

    this.bots.set(id, record);
    this.emitBot(record, true);
    this.pushLog(id, 'info', `Menyiapkan sender ${phone} dengan metode ${method === 'qr' ? 'QR Code' : 'Pairing Code'}...`);
    void this.startSocket(id, true);
    return record;
  }

  public repairBot(id: string, input: { pairingMethod?: PairingMethod; phoneNumber?: string }, ownerId?: string): BotRecord {
    const bot = this.getBot(id, ownerId);
    if (!bot) throw new Error('Bot tidak ditemukan.');

    if (input.phoneNumber) {
      const phone = normalizePhoneNumber(input.phoneNumber);
      if (phone.length < 8 || phone.length > 15) {
        throw new Error('Nomor WhatsApp tidak valid.');
      }
      bot.phoneNumber = phone;
    }
    if (input.pairingMethod === 'qr' || input.pairingMethod === 'pairing') {
      bot.pairingMethod = input.pairingMethod;
    }

    // Clear old auth credentials so a fresh pairing code / QR is issued by WhatsApp
    this.closeSocketOnly(id);
    const sessionDir = this.getSessionDir(id);
    if (fs.existsSync(sessionDir)) {
      fs.rmSync(sessionDir, { recursive: true, force: true });
    }

    bot.status = 'connecting';
    bot.pairingCode = null;
    bot.qrDataUrl = null;
    bot.lastError = null;
    bot.connectedAt = null;
    bot.autoStart = true;
    this.emitBot(bot, true);
    this.pushLog(
      id,
      'info',
      `Meminta ${bot.pairingMethod === 'qr' ? 'QR Code' : 'Pairing Code'} baru untuk ${bot.phoneNumber}...`
    );
    void this.startSocket(id, true);
    return bot;
  }

  public updateBot(
    id: string,
    patch: { botName?: string; prefix?: string; autoStart?: boolean; commands?: BotCommand[] },
    ownerId?: string
  ): BotRecord {
    const bot = this.getBot(id, ownerId);
    if (!bot) throw new Error('Bot tidak ditemukan.');

    if (typeof patch.botName === 'string' && patch.botName.trim()) {
      bot.botName = patch.botName.trim().slice(0, 40);
    }
    if (typeof patch.prefix === 'string' && patch.prefix.trim().length >= 1 && patch.prefix.trim().length <= 3) {
      const nextPrefix = patch.prefix.trim();
      bot.prefix = nextPrefix;
      bot.commands = bot.commands.map((c) => ({ ...c, prefix: nextPrefix }));
    }
    if (typeof patch.autoStart === 'boolean') {
      bot.autoStart = patch.autoStart;
    }
    if (Array.isArray(patch.commands)) {
      bot.commands = patch.commands
        .slice(0, 120)
        .map((c): BotCommand => ({
          name: String(c.name || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32),
          prefix: bot.prefix,
          description: String(c.description || '').trim().slice(0, 120),
          response: String(c.response || '').trim().slice(0, 500),
          sourceFile: String(c.sourceFile || 'custom').slice(0, 120),
          enabled: c.enabled !== false,
          type: c.type === 'builtin' || c.type === 'zip' ? c.type : 'custom',
        }))
        .filter((c) => Boolean(c.name));
    }

    this.emitBot(bot, true);
    return bot;
  }

  public uploadProjectZip(id: string, buffer: Buffer, originalName: string, ownerId?: string): BotRecord {
    const bot = this.getBot(id, ownerId);
    if (!bot) throw new Error('Bot tidak ditemukan.');

    const projectDir = this.getProjectDir(id);
    const result = extractAndScanZip(buffer, originalName, projectDir, bot.prefix, bot.botName);

    bot.project = result.project;
    bot.commands = result.commands;
    if (result.detectedPrefix) {
      bot.prefix = result.detectedPrefix;
    }
    if (result.detectedBotName && bot.botName.startsWith('Sender ')) {
      bot.botName = result.detectedBotName;
    }

    this.emitBot(bot, true);
    this.pushLog(
      id,
      'success',
      `Project ${result.project.zipName} diimpor (${result.project.fileCount} file, ${result.commands.length} perintah siap).`
    );
    return bot;
  }

  public generateBot(id: string, input: { botName: string; prefix?: string }, ownerId?: string): BotRecord {
    const bot = this.getBot(id, ownerId);
    if (!bot) throw new Error('Bot tidak ditemukan.');

    const cleanName = (input.botName || '').trim().slice(0, 40);
    if (!cleanName) {
      throw new Error('Nama bot wajib diisi.');
    }

    bot.botName = cleanName;
    if (input.prefix && input.prefix.trim().length >= 1 && input.prefix.trim().length <= 3) {
      bot.prefix = input.prefix.trim();
      bot.commands = bot.commands.map((c) => ({ ...c, prefix: bot.prefix }));
    }
    bot.generated = true;
    bot.generatedAt = new Date().toISOString();
    bot.autoStart = true;

    this.emitBot(bot, true);
    this.pushLog(
      id,
      'success',
      `Bot "${bot.botName}" di-generate! ${bot.commands.filter((c) => c.enabled).length} perintah aktif 24 jam.`
    );

    const rt = this.getRuntime(id);
    if (!rt.socket && this.hasRegisteredCreds(id)) {
      void this.startSocket(id, false);
    }

    return bot;
  }

  public async restartBot(id: string, ownerId?: string): Promise<BotRecord> {
    const bot = this.getBot(id, ownerId);
    if (!bot) throw new Error('Bot tidak ditemukan.');

    this.closeSocketOnly(id);
    bot.status = 'reconnecting';
    bot.lastError = null;
    bot.pairingCode = null;
    bot.qrDataUrl = null;
    this.emitBot(bot, true);
    this.pushLog(id, 'warn', `Merestart bot ${bot.botName}...`);

    const isFreshPairing = !this.hasRegisteredCreds(id);
    await this.startSocket(id, isFreshPairing);
    return bot;
  }

  public async deleteBot(id: string, ownerId?: string): Promise<void> {
    const bot = this.getBot(id, ownerId);
    if (!bot) return;
    const botOwnerId = bot.ownerId;

    const rt = this.getRuntime(id);
    rt.closingIntentionally = true;
    if (rt.reconnectTimer) {
      clearTimeout(rt.reconnectTimer);
      rt.reconnectTimer = null;
    }
    if (rt.pairingTimer) {
      clearTimeout(rt.pairingTimer);
      rt.pairingTimer = null;
    }

    if (rt.socket) {
      try {
        await Promise.race([
          rt.socket.logout().catch(() => undefined),
          new Promise((resolve) => setTimeout(resolve, 1500)),
        ]);
      } catch {
        // Best-effort logout
      }
      try {
        rt.socket.end(undefined);
      } catch {
        // Ignore close error
      }
      rt.socket = null;
    }

    this.runtimes.delete(id);
    this.bots.delete(id);

    try {
      const sessionDir = this.getSessionDir(id);
      if (fs.existsSync(sessionDir)) fs.rmSync(sessionDir, { recursive: true, force: true });
      const projectDir = this.getProjectDir(id);
      if (fs.existsSync(projectDir)) fs.rmSync(projectDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }

    this.persistNow();
    this.broadcast({ type: 'bot:delete', id }, botOwnerId);
  }

  private closeSocketOnly(id: string) {
    const rt = this.getRuntime(id);
    rt.closingIntentionally = true;
    if (rt.reconnectTimer) {
      clearTimeout(rt.reconnectTimer);
      rt.reconnectTimer = null;
    }
    if (rt.pairingTimer) {
      clearTimeout(rt.pairingTimer);
      rt.pairingTimer = null;
    }
    if (rt.socket) {
      try {
        rt.socket.ev.removeAllListeners('connection.update');
        rt.socket.ev.removeAllListeners('creds.update');
        rt.socket.ev.removeAllListeners('messages.upsert');
        rt.socket.end(undefined);
      } catch {
        // Ignore close error
      }
      rt.socket = null;
    }
  }

  private async startSocket(id: string, allowPairing: boolean) {
    const bot = this.getBot(id);
    if (!bot) return;

    this.closeSocketOnly(id);
    const rt = this.getRuntime(id);
    rt.closingIntentionally = false;

    const sessionDir = this.getSessionDir(id);
    fs.mkdirSync(sessionDir, { recursive: true });

    try {
      const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
      const version = await this.getBaileysVersion();

      bot.status = 'connecting';
      bot.lastError = null;
      this.emitBot(bot, false);

      const sock = makeWASocket({
        version,
        logger,
        auth: state,
        browser: Browsers.ubuntu('Chrome'),
        printQRInTerminal: false,
        markOnlineOnConnect: true,
        syncFullHistory: false,
        generateHighQualityLinkPreview: false,
      });

      rt.socket = sock;
      let pairingRequested = false;

      const tryRequestPairingCode = async () => {
        if (
          pairingRequested ||
          !allowPairing ||
          bot.pairingMethod !== 'pairing' ||
          state.creds.registered ||
          rt.closingIntentionally ||
          rt.socket !== sock
        ) {
          return;
        }
        pairingRequested = true;
        try {
          const rawCode = await sock.requestPairingCode(bot.phoneNumber);
          if (rt.socket !== sock || rt.closingIntentionally) return;
          bot.pairingCode = formatPairingCode(rawCode);
          bot.qrDataUrl = null;
          bot.status = 'pairing';
          bot.lastError = null;
          this.emitBot(bot, false);
          this.pushLog(
            id,
            'info',
            `Kode pairing WhatsApp siap: ${bot.pairingCode}. Masukkan di Perangkat Tertaut.`
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Gagal meminta kode pairing.';
          pairingRequested = false;
          if (rt.socket === sock && !rt.closingIntentionally) {
            bot.lastError = message;
            this.emitBot(bot, false);
            this.pushLog(id, 'error', `Gagal membuat kode pairing: ${message}`);
          }
        }
      };

      sock.ev.on('creds.update', async () => {
        try {
          await saveCreds();
        } catch {
          // Ignore save failure
        }
      });

      sock.ev.on('connection.update', async (update) => {
        if (rt.socket !== sock || rt.closingIntentionally) return;

        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          if (bot.pairingMethod === 'qr' && allowPairing && !state.creds.registered) {
            try {
              const dataUrl = await QRCode.toDataURL(qr, {
                width: 320,
                margin: 2,
                color: { dark: '#020617', light: '#FFFFFF' },
              });
              if (rt.socket !== sock || rt.closingIntentionally) return;
              bot.qrDataUrl = dataUrl;
              bot.pairingCode = null;
              bot.status = 'qr';
              bot.lastError = null;
              this.emitBot(bot, false);
              this.pushLog(id, 'info', `QR Code baru siap discan untuk ${bot.phoneNumber}.`);
            } catch {
              bot.lastError = 'Gagal membuat gambar QR Code.';
              this.emitBot(bot, false);
            }
          } else if (bot.pairingMethod === 'pairing' && allowPairing && !state.creds.registered) {
            void tryRequestPairingCode();
          }
        }

        if (connection === 'open') {
          rt.reconnectAttempts = 0;
          if (rt.pairingTimer) {
            clearTimeout(rt.pairingTimer);
            rt.pairingTimer = null;
          }
          const linkedJid = sock.user?.id;
          if (linkedJid) {
            const digits = linkedJid.split(':')[0].split('@')[0].replace(/\D/g, '');
            if (digits.length >= 8) {
              bot.phoneNumber = digits;
            }
          }
          bot.status = 'connected';
          bot.pairingCode = null;
          bot.qrDataUrl = null;
          bot.lastError = null;
          bot.connectedAt = new Date().toISOString();
          bot.lastSeenAt = bot.connectedAt;
          this.emitBot(bot, true);
          this.pushLog(id, 'success', `Sender ${bot.phoneNumber} (${bot.botName}) terhubung real-time ke WhatsApp!`);
        }

        if (connection === 'close') {
          const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
          const isLoggedOut = statusCode === DisconnectReason.loggedOut;
          const isRestartRequired = statusCode === DisconnectReason.restartRequired;

          rt.socket = null;
          if (rt.pairingTimer) {
            clearTimeout(rt.pairingTimer);
            rt.pairingTimer = null;
          }

          if (isLoggedOut) {
            bot.status = 'logged_out';
            bot.pairingCode = null;
            bot.qrDataUrl = null;
            bot.connectedAt = null;
            bot.lastError = 'Sesi keluar dari WhatsApp. Silakan hubungkan ulang.';
            this.emitBot(bot, true);
            this.pushLog(id, 'error', `Sesi ${bot.botName} logout dari WhatsApp.`);
            return;
          }

          const shouldReconnect = bot.autoStart || isRestartRequired || allowPairing;
          if (!shouldReconnect) {
            bot.status = 'disconnected';
            this.emitBot(bot, true);
            this.pushLog(id, 'warn', `Koneksi ${bot.botName} terputus.`);
            return;
          }

          rt.reconnectAttempts = Math.min(rt.reconnectAttempts + 1, 8);
          const delayMs = isRestartRequired
            ? 800
            : Math.min(30000, 1500 * Math.pow(1.6, rt.reconnectAttempts - 1));

          bot.status = 'reconnecting';
          bot.lastError = isRestartRequired
            ? null
            : `Menghubungkan ulang dalam ${Math.round(delayMs / 1000)} detik...`;
          this.emitBot(bot, false);

          if (isRestartRequired) {
            this.pushLog(id, 'info', `Menyelesaikan pairing untuk ${bot.botName}...`);
          } else {
            this.pushLog(id, 'warn', `Koneksi terputus (kode ${statusCode ?? '-'}). Reconnect otomatis...`);
          }

          rt.reconnectTimer = setTimeout(() => {
            rt.reconnectTimer = null;
            if (!rt.closingIntentionally && this.bots.has(id)) {
              const keepPairing = !this.hasRegisteredCreds(id) && allowPairing && !isRestartRequired;
              void this.startSocket(id, keepPairing);
            }
          }, delayMs);
        }
      });

      // Fallback timer for pairing code in case qr event is delayed
      if (allowPairing && bot.pairingMethod === 'pairing' && !state.creds.registered) {
        rt.pairingTimer = setTimeout(() => {
          void tryRequestPairingCode();
        }, 2500);
      }

      // Real incoming WhatsApp message handler
      sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify' || !Array.isArray(messages)) return;
        for (const msg of messages) {
          if (!msg.message || !msg.key?.remoteJid) continue;
          const msgId = msg.key.id;
          if (msgId && rt.sentMessageIds.has(msgId)) continue;

          const jid = msg.key.remoteJid;
          if (jid === 'status@broadcast') continue;

          const rawText = getMessageText(msg.message).trim();
          if (!rawText) continue;

          bot.messagesIn += 1;
          bot.lastSeenAt = new Date().toISOString();

          const senderName = (msg.pushName || 'User').slice(0, 32);
          const prefix = bot.prefix || '.';
          const isCmd = rawText.startsWith(prefix);

          if (isCmd) {
            this.pushLog(id, 'message', `${senderName}: ${rawText.slice(0, 60)}`);
          }
          this.emitBot(bot, true);

          if (!bot.generated || !isCmd) continue;

          const withoutPrefix = rawText.slice(prefix.length).trim();
          const firstToken = withoutPrefix.split(/\s+/)[0]?.toLowerCase() || '';
          if (!firstToken) continue;

          const cmd = bot.commands.find((c) => c.enabled && c.name.toLowerCase() === firstToken);
          if (!cmd) continue;

          const t0 = Date.now();
          let replyText = '';

          if (cmd.response === '__DYNAMIC_MENU__') {
            const activeList = bot.commands.filter((c) => c.enabled);
            const lines = activeList.map((c) => `• *${prefix}${c.name}* — ${c.description || 'Aktif'}`);
            replyText = [
              `╭─「 *${bot.botName}* 」`,
              `│ Halo, *${senderName}*`,
              `│ Prefix: *${prefix}*`,
              `│ Total Perintah: *${activeList.length}*`,
              `│ Uptime: *${formatUptime(bot.connectedAt)}*`,
              `╰─────────────`,
              '',
              ...lines,
              '',
              '_Create your WhatsApp bot by:Bonzz_',
            ].join('\n');
          } else if (cmd.response === '__DYNAMIC_PING__') {
            const latency = Date.now() - t0;
            replyText = `*${bot.botName}* aktif!\nRespon: *${latency} ms*\nUptime: *${formatUptime(bot.connectedAt)}*`;
          } else if (cmd.response === '__DYNAMIC_STATUS__') {
            replyText = [
              `*Status ${bot.botName}*`,
              `• Nomor Sender: ${bot.phoneNumber}`,
              `• Status: Aktif 24 Jam`,
              `• Uptime: ${formatUptime(bot.connectedAt)}`,
              `• Perintah Aktif: ${bot.commands.filter((c) => c.enabled).length}`,
              `• Pesan Masuk/Keluar: ${bot.messagesIn} / ${bot.messagesOut}`,
            ].join('\n');
          } else {
            const nowWib = new Intl.DateTimeFormat('id-ID', {
              timeZone: 'Asia/Jakarta',
              dateStyle: 'short',
              timeStyle: 'medium',
            }).format(new Date());
            replyText = cmd.response
              .replaceAll('{botName}', bot.botName)
              .replaceAll('{prefix}', prefix)
              .replaceAll('{sender}', senderName)
              .replaceAll('{uptime}', formatUptime(bot.connectedAt))
              .replaceAll('{time}', `${nowWib} WIB`);
          }

          try {
            const sent = await sock.sendMessage(jid, { text: replyText }, { quoted: msg });
            if (sent?.key?.id) {
              rt.sentMessageIds.add(sent.key.id);
              if (rt.sentMessageIds.size > MAX_SENT_IDS) {
                const oldest = rt.sentMessageIds.values().next().value;
                if (oldest) rt.sentMessageIds.delete(oldest);
              }
            }
            bot.messagesOut += 1;
            bot.lastSeenAt = new Date().toISOString();
            this.emitBot(bot, true);
            this.pushLog(id, 'success', `Balas ${prefix}${cmd.name} ke ${senderName}`);
          } catch (sendErr) {
            const errMsg = sendErr instanceof Error ? sendErr.message : 'Gagal mengirim balasan';
            this.pushLog(id, 'error', `Gagal balas ${prefix}${cmd.name}: ${errMsg}`);
          }
        }
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal memulai koneksi WhatsApp.';
      bot.status = 'error';
      bot.lastError = message;
      this.emitBot(bot, true);
      this.pushLog(id, 'error', message);
    }
  }

  public shutdown() {
    for (const id of this.runtimes.keys()) {
      this.closeSocketOnly(id);
    }
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
      this.saveTimeout = null;
    }
    this.persistNow();
  }
}
