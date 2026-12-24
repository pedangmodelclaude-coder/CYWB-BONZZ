export type PairingMethod = 'pairing' | 'qr';

export type BotStatus =
  | 'idle'
  | 'connecting'
  | 'qr'
  | 'pairing'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'logged_out'
  | 'error';

export interface BotCommand {
  name: string;
  prefix: string;
  description: string;
  response: string;
  sourceFile: string;
  enabled: boolean;
  type: 'builtin' | 'zip' | 'custom';
}

export interface BotProjectInfo {
  zipName: string;
  uploadedAt: string;
  fileCount: number;
  totalSizeBytes: number;
  entryFile: string | null;
  files: string[];
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface BotRecord {
  id: string;
  ownerId?: string;
  phoneNumber: string;
  botName: string;
  prefix: string;
  pairingMethod: PairingMethod;
  status: BotStatus;
  pairingCode: string | null;
  qrDataUrl: string | null;
  autoStart: boolean;
  generated: boolean;
  generatedAt: string | null;
  connectedAt: string | null;
  lastSeenAt: string | null;
  lastError: string | null;
  messagesIn: number;
  messagesOut: number;
  project: BotProjectInfo | null;
  commands: BotCommand[];
  createdAt: string;
}

export interface BotLogEntry {
  id: string;
  botId: string;
  botName: string;
  timestamp: string;
  level: 'info' | 'success' | 'warn' | 'error' | 'message';
  text: string;
}

export type WsServerEvent =
  | {
      type: 'init';
      bots: BotRecord[];
      logs: BotLogEntry[];
      serverTime: string;
      uptimeSec: number;
    }
  | { type: 'bot:update'; bot: BotRecord }
  | { type: 'bot:delete'; id: string }
  | { type: 'log:add'; log: BotLogEntry }
  | { type: 'ping'; serverTime: string; uptimeSec: number }
  | { type: 'auth_error'; message: string };

export type AppPage = 'dashboard' | 'sender' | 'commands' | 'status';
