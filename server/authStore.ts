import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AuthUser } from '../src/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const USERS_DB_FILE = path.join(DATA_DIR, 'users.json');
const TOKENS_DB_FILE = path.join(DATA_DIR, 'auth_tokens.json');
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface StoredUser {
  id: string;
  name: string;
  email: string; // normalized lowercase
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
}

interface StoredToken {
  tokenHash: string;
  userId: string;
  expiresAt: number;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function hashPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, saltHex, 64).toString('hex');
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function toPublicUser(u: StoredUser): AuthUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    createdAt: u.createdAt,
  };
}

export class AuthStore {
  private users = new Map<string, StoredUser>();
  private emailToId = new Map<string, string>();
  private tokens = new Map<string, StoredToken>();

  constructor() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(USERS_DB_FILE)) {
        const list = JSON.parse(fs.readFileSync(USERS_DB_FILE, 'utf8')) as StoredUser[];
        if (Array.isArray(list)) {
          for (const u of list) {
            if (u?.id && u?.email && u?.passwordHash && u?.passwordSalt) {
              const norm = u.email.toLowerCase();
              this.users.set(u.id, { ...u, email: norm });
              this.emailToId.set(norm, u.id);
            }
          }
        }
      }
    } catch {
      // Ignore corrupt users file
    }

    try {
      if (fs.existsSync(TOKENS_DB_FILE)) {
        const list = JSON.parse(fs.readFileSync(TOKENS_DB_FILE, 'utf8')) as StoredToken[];
        const now = Date.now();
        if (Array.isArray(list)) {
          for (const t of list) {
            if (t?.tokenHash && t?.userId && t.expiresAt > now && this.users.has(t.userId)) {
              this.tokens.set(t.tokenHash, t);
            }
          }
        }
      }
    } catch {
      // Ignore corrupt tokens file
    }
  }

  private saveUsers() {
    const tmp = `${USERS_DB_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Array.from(this.users.values()), null, 2), 'utf8');
    fs.renameSync(tmp, USERS_DB_FILE);
  }

  private saveTokens() {
    const now = Date.now();
    const active = Array.from(this.tokens.values()).filter((t) => t.expiresAt > now);
    const tmp = `${TOKENS_DB_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(active, null, 2), 'utf8');
    fs.renameSync(tmp, TOKENS_DB_FILE);
  }

  private issueToken(userId: string): string {
    const raw = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(raw);
    this.tokens.set(tokenHash, {
      tokenHash,
      userId,
      expiresAt: Date.now() + SESSION_TTL_MS,
    });
    this.saveTokens();
    return raw;
  }

  public getUserCount(): number {
    return this.users.size;
  }

  public register(input: { name: string; email: string; password: string }): {
    user: AuthUser;
    token: string;
    isFirstUser: boolean;
  } {
    const name = String(input.name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    const email = String(input.email || '').trim().toLowerCase().slice(0, 120);
    const password = String(input.password || '');

    if (name.length < 2) {
      throw new Error('Nama minimal 2 karakter.');
    }
    if (!EMAIL_REGEX.test(email)) {
      throw new Error('Format email tidak valid.');
    }
    if (password.length < 6 || password.length > 128) {
      throw new Error('Password minimal 6 karakter.');
    }
    if (this.emailToId.has(email)) {
      throw new Error('Email sudah terdaftar. Silakan masuk menggunakan akun Anda.');
    }

    const isFirstUser = this.users.size === 0;
    const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
    const salt = crypto.randomBytes(16).toString('hex');
    const stored: StoredUser = {
      id,
      name,
      email,
      passwordSalt: salt,
      passwordHash: hashPassword(password, salt),
      createdAt: new Date().toISOString(),
    };

    this.users.set(id, stored);
    this.emailToId.set(email, id);
    this.saveUsers();

    const token = this.issueToken(id);
    return { user: toPublicUser(stored), token, isFirstUser };
  }

  public login(input: { email: string; password: string }): {
    user: AuthUser;
    token: string;
  } {
    const email = String(input.email || '').trim().toLowerCase().slice(0, 120);
    const password = String(input.password || '');

    if (!EMAIL_REGEX.test(email) || !password) {
      throw new Error('Masukkan email dan password yang valid.');
    }

    const userId = this.emailToId.get(email);
    const user = userId ? this.users.get(userId) : undefined;
    if (!user) {
      // Dummy scrypt computation to keep timing uniform
      crypto.scryptSync(password, 'bonzz_dummy_salt_v1', 64);
      throw new Error('Email atau password salah.');
    }

    const candidateHex = hashPassword(password, user.passwordSalt);
    const candidateBuf = Buffer.from(candidateHex, 'hex');
    const storedBuf = Buffer.from(user.passwordHash, 'hex');
    const matches =
      candidateBuf.length === storedBuf.length &&
      crypto.timingSafeEqual(candidateBuf, storedBuf);

    if (!matches) {
      throw new Error('Email atau password salah.');
    }

    const token = this.issueToken(user.id);
    return { user: toPublicUser(user), token };
  }

  public verifyToken(rawToken: string | null | undefined): AuthUser | null {
    if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 32) {
      return null;
    }
    const tokenHash = hashToken(rawToken);
    const session = this.tokens.get(tokenHash);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      this.tokens.delete(tokenHash);
      this.saveTokens();
      return null;
    }
    const user = this.users.get(session.userId);
    return user ? toPublicUser(user) : null;
  }

  public revokeToken(rawToken: string | null | undefined) {
    if (!rawToken) return;
    const tokenHash = hashToken(rawToken);
    if (this.tokens.delete(tokenHash)) {
      this.saveTokens();
    }
  }
}
