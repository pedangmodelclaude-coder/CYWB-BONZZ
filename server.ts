import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import path from 'node:path';
import multer from 'multer';
import { WebSocket, WebSocketServer } from 'ws';
import type { AuthUser, BotCommand, PairingMethod, WsServerEvent } from './src/types.ts';
import { AuthStore } from './server/authStore.ts';
import { BotManager } from './server/botManager.ts';
import { createTemplateZipBuffer } from './server/zipHandler.ts';

interface AuthedRequest extends Request {
  user?: AuthUser;
  authToken?: string;
}

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

const authStore = new AuthStore();
const wsUserMap = new Map<WebSocket, string>();

// Broadcast helper strictly scoped to the owner userId when specified
function broadcast(event: WsServerEvent, ownerId?: string) {
  const payload = JSON.stringify(event);
  for (const client of wss.clients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    const wsOwnerId = wsUserMap.get(client);
    if (!wsOwnerId) continue; // Never broadcast to unauthenticated sockets
    if (ownerId && wsOwnerId !== ownerId) continue;
    client.send(payload);
  }
}

const botManager = new BotManager(broadcast);

wss.on('connection', (ws) => {
  // Require explicit auth handshake message within 10 seconds
  const authTimer = setTimeout(() => {
    if (!wsUserMap.has(ws) && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'auth_error', message: 'Sesi belum terverifikasi.' } satisfies WsServerEvent));
      ws.close(4001, 'Unauthorized');
    }
  }, 10000);

  ws.on('message', (raw) => {
    if (wsUserMap.has(ws)) return;
    try {
      const msg = JSON.parse(String(raw)) as { type?: string; token?: string };
      if (msg.type === 'auth' && typeof msg.token === 'string') {
        const user = authStore.verifyToken(msg.token);
        if (!user) {
          ws.send(JSON.stringify({ type: 'auth_error', message: 'Sesi tidak valid atau berakhir.' } satisfies WsServerEvent));
          ws.close(4001, 'Unauthorized');
          return;
        }
        clearTimeout(authTimer);
        wsUserMap.set(ws, user.id);
        ws.send(JSON.stringify({ type: 'init', ...botManager.getSnapshot(user.id) } satisfies WsServerEvent));
      }
    } catch {
      ws.close(4000, 'Bad payload');
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimer);
    wsUserMap.delete(ws);
  });
});

// Keep-alive WebSocket heartbeat
const serverStartedAt = Date.now();
const heartbeat = setInterval(() => {
  if (wsUserMap.size === 0) return;
  broadcast({
    type: 'ping',
    serverTime: new Date().toISOString(),
    uptimeSec: Math.floor((Date.now() - serverStartedAt) / 1000),
  });
}, 25000);
heartbeat.unref();

// Lightweight in-memory rate limiter for auth endpoints (per IP)
const authAttempts = new Map<string, { count: number; resetAt: number }>();
function rateLimitAuth(req: Request, res: Response, next: NextFunction) {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const entry = authAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    authAttempts.set(key, { count: 1, resetAt: now + 60_000 });
    next();
    return;
  }
  if (entry.count >= 20) {
    res.status(429).json({ error: 'Terlalu banyak percobaan. Tunggu 1 menit lalu coba lagi.' });
    return;
  }
  entry.count += 1;
  next();
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  const user = authStore.verifyToken(token);
  if (!user || !token) {
    res.status(401).json({ error: 'Silakan masuk terlebih dahulu.' });
    return;
  }
  req.user = user;
  req.authToken = token;
  next();
}

// Multer memory storage for ZIP uploads (max 25 MB)
const uploadZip = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const okMime =
      file.mimetype === 'application/zip' ||
      file.mimetype === 'application/x-zip-compressed' ||
      file.mimetype === 'application/octet-stream';
    if (ext === '.zip' && okMime) {
      cb(null, true);
    } else {
      cb(new Error('Hanya file .zip yang diizinkan.'));
    }
  },
});

function hasZipMagic(buffer: Buffer): boolean {
  if (buffer.length < 4) return false;
  return buffer[0] === 0x50 && buffer[1] === 0x4b && (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07);
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    uptimeSec: Math.floor((Date.now() - serverStartedAt) / 1000),
    botsCount: botManager.listBots().length,
  });
});

// Public Auth Routes
app.post('/api/auth/register', rateLimitAuth, (req, res) => {
  try {
    const body = req.body as { name?: unknown; email?: unknown; password?: unknown };
    const result = authStore.register({
      name: typeof body.name === 'string' ? body.name : '',
      email: typeof body.email === 'string' ? body.email : '',
      password: typeof body.password === 'string' ? body.password : '',
    });
    if (result.isFirstUser) {
      botManager.claimOrphanedBots(result.user.id);
    }
    res.status(201).json({ user: result.user, token: result.token });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mendaftar.' });
  }
});

app.post('/api/auth/login', rateLimitAuth, (req, res) => {
  try {
    const body = req.body as { email?: unknown; password?: unknown };
    const result = authStore.login({
      email: typeof body.email === 'string' ? body.email : '',
      password: typeof body.password === 'string' ? body.password : '',
    });
    res.json({ user: result.user, token: result.token });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Gagal masuk.' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearerToken(req);
  authStore.revokeToken(token);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

// Protected Bot Routes (scoped strictly to req.user.id)
app.get('/api/bots', requireAuth, (req: AuthedRequest, res) => {
  res.json(botManager.getSnapshot(req.user!.id));
});

app.post('/api/bots', requireAuth, (req: AuthedRequest, res) => {
  try {
    const body = req.body as { phoneNumber?: unknown; pairingMethod?: unknown; botName?: unknown };
    const phoneNumber = typeof body.phoneNumber === 'string' ? body.phoneNumber : '';
    const pairingMethod: PairingMethod = body.pairingMethod === 'qr' ? 'qr' : 'pairing';
    const botName = typeof body.botName === 'string' ? body.botName : undefined;
    const bot = botManager.createBot({
      ownerId: req.user!.id,
      phoneNumber,
      pairingMethod,
      botName,
    });
    res.status(201).json({ bot });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuat sender bot.' });
  }
});

app.post('/api/bots/:id/repair', requireAuth, (req: AuthedRequest, res) => {
  try {
    const body = req.body as { pairingMethod?: unknown; phoneNumber?: unknown };
    const pairingMethod: PairingMethod | undefined =
      body.pairingMethod === 'qr' || body.pairingMethod === 'pairing' ? body.pairingMethod : undefined;
    const phoneNumber = typeof body.phoneNumber === 'string' ? body.phoneNumber : undefined;
    const bot = botManager.repairBot(req.params.id, { pairingMethod, phoneNumber }, req.user!.id);
    res.json({ bot });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal meminta pairing baru.' });
  }
});

app.patch('/api/bots/:id', requireAuth, (req: AuthedRequest, res) => {
  try {
    const body = req.body as {
      botName?: unknown;
      prefix?: unknown;
      autoStart?: unknown;
      commands?: unknown;
    };
    const bot = botManager.updateBot(
      req.params.id,
      {
        botName: typeof body.botName === 'string' ? body.botName : undefined,
        prefix: typeof body.prefix === 'string' ? body.prefix : undefined,
        autoStart: typeof body.autoStart === 'boolean' ? body.autoStart : undefined,
        commands: Array.isArray(body.commands) ? (body.commands as BotCommand[]) : undefined,
      },
      req.user!.id
    );
    res.json({ bot });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui bot.' });
  }
});

app.post('/api/bots/:id/upload-zip', requireAuth, (req: AuthedRequest, res) => {
  uploadZip.single('project')(req, res, (uploadErr) => {
    if (uploadErr) {
      res.status(400).json({ error: uploadErr instanceof Error ? uploadErr.message : 'Upload gagal.' });
      return;
    }
    const file = req.file;
    if (!file || !file.buffer) {
      res.status(400).json({ error: 'Pilih file .zip terlebih dahulu.' });
      return;
    }
    if (!hasZipMagic(file.buffer)) {
      res.status(400).json({ error: 'Format file bukan arsip ZIP yang valid.' });
      return;
    }
    try {
      const bot = botManager.uploadProjectZip(req.params.id, file.buffer, file.originalname, req.user!.id);
      res.json({ bot });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membaca file ZIP.' });
    }
  });
});

app.post('/api/bots/:id/generate', requireAuth, (req: AuthedRequest, res) => {
  try {
    const body = req.body as { botName?: unknown; prefix?: unknown };
    const botName = typeof body.botName === 'string' ? body.botName : '';
    const prefix = typeof body.prefix === 'string' ? body.prefix : undefined;
    const bot = botManager.generateBot(req.params.id, { botName, prefix }, req.user!.id);
    res.json({ bot });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal generate bot.' });
  }
});

app.post('/api/bots/:id/restart', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const bot = await botManager.restartBot(req.params.id, req.user!.id);
    res.json({ bot });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal merestart bot.' });
  }
});

app.delete('/api/bots/:id', requireAuth, async (req: AuthedRequest, res) => {
  try {
    await botManager.deleteBot(req.params.id, req.user!.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus bot.' });
  }
});

app.get('/api/template-zip', (req, res) => {
  const nameParam = typeof req.query.name === 'string' ? req.query.name : 'Bonzz';
  const buf = createTemplateZipBuffer(nameParam);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="bonzz-bot-template.zip"');
  res.send(buf);
});

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Create your WhatsApp bot by:Bonzz] listening on http://0.0.0.0:${PORT}`);
    botManager.resumeAutoStartBots();
  });
}

process.on('SIGINT', () => {
  botManager.shutdown();
  process.exit(0);
});
process.on('SIGTERM', () => {
  botManager.shutdown();
  process.exit(0);
});

void startServer();
