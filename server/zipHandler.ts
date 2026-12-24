import AdmZip from 'adm-zip';
import fs from 'node:fs';
import path from 'node:path';
import type { BotCommand, BotProjectInfo } from '../src/types.ts';

const MAX_FILES = 500;
const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB zip bomb guard
const MAX_SCAN_FILE_BYTES = 180 * 1024; // 180 KB per script scan
const CODE_EXTENSIONS = new Set(['.js', '.cjs', '.mjs', '.ts', '.json', '.txt']);

const IGNORED_DIRS = new Set(['node_modules', '.git', '__MACOSX', 'dist', 'build', 'session', 'auth_info']);

export function safeResolveChild(baseDir: string, childName: string): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, childName);
  if (resolvedTarget === resolvedBase || !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

function cleanEntryName(rawName: string): string | null {
  const normalized = rawName.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('\0')) return null;
  const parts = normalized.split('/').filter(Boolean);
  if (parts.some((p) => p === '..' || p === '.')) return null;
  return parts.join('/');
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\r/g, '').trim().slice(0, maxLen);
}

function normalizeCmdName(raw: string, prefix: string): string {
  let clean = raw.trim().toLowerCase();
  if (prefix && clean.startsWith(prefix)) {
    clean = clean.slice(prefix.length);
  }
  clean = clean.replace(/^[.!#/$]+/, '').replace(/[^a-z0-9_-]/g, '');
  return clean.slice(0, 32);
}

function stripTopRootFolder(paths: string[]): string {
  if (paths.length === 0) return '';
  const firstParts = paths.map((p) => p.split('/')[0]);
  const allHaveSlash = paths.every((p) => p.includes('/'));
  if (allHaveSlash && firstParts.every((fp) => fp === firstParts[0])) {
    return firstParts[0] + '/';
  }
  return '';
}

function extractReplyNearIndex(content: string, startIdx: number, fallbackCmd: string): string {
  const slice = content.slice(startIdx, startIdx + 550);

  const replyPatterns = [
    /(?:m\.reply|reply|sendReply)\(\s*(['"`])((?:\\.|(?!\1)[\s\S]){1,360})\1\s*\)/,
    /text\s*:\s*(['"`])((?:\\.|(?!\1)[\s\S]){1,360})\1/,
    /sendText\([^,]+,\s*(['"`])((?:\\.|(?!\1)[\s\S]){1,360})\1/,
  ];

  for (const regex of replyPatterns) {
    const match = slice.match(regex);
    if (match && match[2]) {
      const cleaned = match[2]
        .replace(/\\n/g, '\n')
        .replace(/\\t/g, '\t')
        .replace(/\\(['"`])/g, '$1')
        .replace(/\$\{[^}]+\}/g, (expr) => {
          const lower = expr.toLowerCase();
          if (lower.includes('name') || lower.includes('bot')) return '{botName}';
          if (lower.includes('prefix')) return '{prefix}';
          if (lower.includes('uptime')) return '{uptime}';
          if (lower.includes('push') || lower.includes('sender')) return '{sender}';
          if (lower.includes('time') || lower.includes('jam')) return '{time}';
          return '';
        })
        .trim();
      if (cleaned.length > 0 && cleaned.length <= 500) {
        return cleaned;
      }
    }
  }

  return `Perintah *${fallbackCmd}* berhasil dijalankan oleh {botName}.`;
}

export function extractAndScanZip(
  zipBuffer: Buffer,
  zipName: string,
  targetDir: string,
  currentPrefix: string,
  currentBotName: string
): {
  project: BotProjectInfo;
  commands: BotCommand[];
  detectedBotName?: string;
  detectedPrefix?: string;
} {
  let zip: AdmZip;
  try {
    zip = new AdmZip(zipBuffer);
  } catch {
    throw new Error('File ZIP tidak valid atau rusak.');
  }

  const entries = zip.getEntries();
  if (entries.length === 0) {
    throw new Error('File ZIP kosong.');
  }
  if (entries.length > MAX_FILES) {
    throw new Error(`Terlalu banyak file di dalam ZIP (maksimal ${MAX_FILES} file).`);
  }

  const validFileEntries: Array<{ entry: AdmZip.IZipEntry; relPath: string; size: number }> = [];
  let totalSize = 0;

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    // Skip symbolic links (externalAttr check)
    const isSymlink = ((entry.header.attr >>> 16) & 0o170000) === 0o120000;
    if (isSymlink) continue;

    const cleaned = cleanEntryName(entry.entryName);
    if (!cleaned) continue;

    const parts = cleaned.split('/');
    if (parts.some((p) => IGNORED_DIRS.has(p))) continue;

    const size = Math.max(0, entry.header.size || 0);
    totalSize += size;
    if (totalSize > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('Ukuran isi ZIP melebihi batas maksimal 50 MB.');
    }
    validFileEntries.push({ entry, relPath: cleaned, size });
  }

  if (validFileEntries.length === 0) {
    throw new Error('Tidak ditemukan file project yang valid di dalam ZIP.');
  }

  const commonRoot = stripTopRootFolder(validFileEntries.map((item) => item.relPath));

  // Reset target directory safely
  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  fs.mkdirSync(targetDir, { recursive: true });

  const extractedFiles: string[] = [];
  let detectedBotName: string | undefined;
  let detectedPrefix = currentPrefix || '.';
  const discovered = new Map<string, BotCommand>();

  const registerCommand = (cmd: BotCommand) => {
    const cleanName = normalizeCmdName(cmd.name, detectedPrefix);
    if (!cleanName || cleanName === 'default' || cleanName === 'constructor') return;
    if (discovered.has(cleanName)) {
      const prev = discovered.get(cleanName)!;
      if (prev.response.includes('berhasil dijalankan oleh') && !cmd.response.includes('berhasil dijalankan oleh')) {
        discovered.set(cleanName, { ...cmd, name: cleanName });
      }
      return;
    }
    discovered.set(cleanName, { ...cmd, name: cleanName });
  };

  for (const item of validFileEntries) {
    const displayPath = commonRoot && item.relPath.startsWith(commonRoot)
      ? item.relPath.slice(commonRoot.length)
      : item.relPath;
    if (!displayPath) continue;

    const dest = safeResolveChild(targetDir, displayPath);
    if (!dest) {
      throw new Error('Ditemukan path file yang tidak aman di dalam ZIP.');
    }

    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const data = item.entry.getData();
    fs.writeFileSync(dest, data);
    extractedFiles.push(displayPath);

    const ext = path.extname(displayPath).toLowerCase();
    if (!CODE_EXTENSIONS.has(ext) || data.length > MAX_SCAN_FILE_BYTES) {
      continue;
    }

    const content = data.toString('utf8');
    const baseName = path.basename(displayPath).toLowerCase();

    // 1. Parse JSON configs / commands.json
    if (ext === '.json') {
      try {
        const parsed = JSON.parse(content) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const obj = parsed as Record<string, unknown>;
          if (typeof obj.botName === 'string' && obj.botName.trim()) {
            detectedBotName = sanitizeText(obj.botName, 40);
          } else if (typeof obj.name === 'string' && baseName.includes('config') && obj.name.trim()) {
            detectedBotName = sanitizeText(obj.name, 40);
          }
          if (typeof obj.prefix === 'string' && obj.prefix.trim().length >= 1 && obj.prefix.trim().length <= 3) {
            detectedPrefix = obj.prefix.trim();
          }
          const list = Array.isArray(obj.commands) ? obj.commands : null;
          if (list) {
            for (const c of list) {
              if (c && typeof c === 'object') {
                const entryObj = c as Record<string, unknown>;
                const name = sanitizeText(entryObj.name ?? entryObj.command ?? entryObj.cmd, 32);
                const response = sanitizeText(entryObj.response ?? entryObj.reply ?? entryObj.text, 500);
                const description = sanitizeText(entryObj.description ?? entryObj.desc, 120);
                if (name) {
                  registerCommand({
                    name,
                    prefix: detectedPrefix,
                    description: description || `Perintah dari ${displayPath}`,
                    response: response || `Perintah *${name}* aktif di {botName}.`,
                    sourceFile: displayPath,
                    enabled: entryObj.enabled !== false,
                    type: 'zip',
                  });
                }
              }
            }
          }
        } else if (Array.isArray(parsed)) {
          for (const c of parsed) {
            if (c && typeof c === 'object') {
              const entryObj = c as Record<string, unknown>;
              const name = sanitizeText(entryObj.name ?? entryObj.command ?? entryObj.cmd, 32);
              const response = sanitizeText(entryObj.response ?? entryObj.reply ?? entryObj.text, 500);
              const description = sanitizeText(entryObj.description ?? entryObj.desc, 120);
              if (name) {
                registerCommand({
                  name,
                  prefix: detectedPrefix,
                  description: description || `Perintah dari ${displayPath}`,
                  response: response || `Perintah *${name}* aktif di {botName}.`,
                  sourceFile: displayPath,
                  enabled: entryObj.enabled !== false,
                  type: 'zip',
                });
              }
            }
          }
        }
      } catch {
        // Ignore malformed JSON silently
      }
      continue;
    }

    // 2. Scan JS/TS/TXT command handlers (case 'xxx':, handler.command = [...], command: [...])
    const caseRegex = /\bcase\s+['"`]([a-zA-Z0-9._-]{1,28})['"`]\s*:/g;
    let m: RegExpExecArray | null;
    while ((m = caseRegex.exec(content)) !== null) {
      const cmdName = m[1];
      registerCommand({
        name: cmdName,
        prefix: detectedPrefix,
        description: `Case command dari ${displayPath}`,
        response: extractReplyNearIndex(content, m.index, cmdName),
        sourceFile: displayPath,
        enabled: true,
        type: 'zip',
      });
    }

    const arrayCmdRegex = /(?:handler\.)?commands?\s*[:=]\s*\[([^\]]{1,240})\]/gi;
    while ((m = arrayCmdRegex.exec(content)) !== null) {
      const inner = m[1];
      const strRegex = /['"`]([a-zA-Z0-9._-]{1,28})['"`]/g;
      let sm: RegExpExecArray | null;
      while ((sm = strRegex.exec(inner)) !== null) {
        const cmdName = sm[1];
        registerCommand({
          name: cmdName,
          prefix: detectedPrefix,
          description: `Plugin command dari ${displayPath}`,
          response: extractReplyNearIndex(content, Math.max(0, m.index - 200), cmdName),
          sourceFile: displayPath,
          enabled: true,
          type: 'zip',
        });
      }
    }

    // 3. Detect prefix / bot name in JS configs
    const prefixMatch = content.match(/\bprefix\s*[:=]\s*['"`]([.!#/$?]{1,2})['"`]/i);
    if (prefixMatch && prefixMatch[1]) {
      detectedPrefix = prefixMatch[1];
    }

    // 4. If file sits inside plugins/ or commands/ and has no explicit command tag, use filename
    const lowerPath = displayPath.toLowerCase();
    if (
      (lowerPath.startsWith('plugins/') || lowerPath.startsWith('commands/') || lowerPath.startsWith('fitur/')) &&
      (ext === '.js' || ext === '.cjs' || ext === '.mjs' || ext === '.ts')
    ) {
      const slug = path.basename(displayPath, ext);
      if (slug && !slug.startsWith('index') && discovered.size < 100) {
        const hasFromFile = Array.from(discovered.values()).some((c) => c.sourceFile === displayPath);
        if (!hasFromFile) {
          registerCommand({
            name: slug,
            prefix: detectedPrefix,
            description: `Modul fitur ${displayPath}`,
            response: extractReplyNearIndex(content, 0, slug),
            sourceFile: displayPath,
            enabled: true,
            type: 'zip',
          });
        }
      }
    }
  }

  // Detect entry file
  const entryCandidates = ['index.js', 'main.js', 'bot.js', 'app.js', 'server.js', 'commands.json'];
  const entryFile =
    extractedFiles.find((f) => entryCandidates.includes(path.basename(f).toLowerCase())) ??
    extractedFiles.find((f) => f.endsWith('.js') || f.endsWith('.json')) ??
    extractedFiles[0] ??
    null;

  // Ensure built-in live commands exist alongside ZIP commands
  const builtinCommands = getBuiltinCommands(detectedPrefix, currentBotName);
  const mergedCommands: BotCommand[] = [];
  const used = new Set<string>();

  for (const b of builtinCommands) {
    mergedCommands.push(b);
    used.add(b.name);
  }
  for (const cmd of discovered.values()) {
    if (!used.has(cmd.name)) {
      mergedCommands.push({ ...cmd, prefix: detectedPrefix });
      used.add(cmd.name);
    }
  }

  return {
    project: {
      zipName: sanitizeText(path.basename(zipName), 120) || 'project.zip',
      uploadedAt: new Date().toISOString(),
      fileCount: extractedFiles.length,
      totalSizeBytes: totalSize,
      entryFile,
      files: extractedFiles.slice(0, 80),
    },
    commands: mergedCommands.slice(0, 120),
    detectedBotName,
    detectedPrefix,
  };
}

export function getBuiltinCommands(prefix: string, botName: string): BotCommand[] {
  const safePrefix = prefix || '.';
  return [
    {
      name: 'menu',
      prefix: safePrefix,
      description: 'Menampilkan daftar semua perintah bot yang aktif',
      response: '__DYNAMIC_MENU__',
      sourceFile: 'builtin',
      enabled: true,
      type: 'builtin',
    },
    {
      name: 'ping',
      prefix: safePrefix,
      description: 'Cek kecepatan respon dan uptime bot real-time',
      response: '__DYNAMIC_PING__',
      sourceFile: 'builtin',
      enabled: true,
      type: 'builtin',
    },
    {
      name: 'status',
      prefix: safePrefix,
      description: 'Menampilkan status aktif 24 jam dan statistik pesan',
      response: '__DYNAMIC_STATUS__',
      sourceFile: 'builtin',
      enabled: true,
      type: 'builtin',
    },
    {
      name: 'info',
      prefix: safePrefix,
      description: 'Informasi identitas bot',
      response: `Halo! Saya *{botName}*, dijalankan real-time 24 jam melalui *Create your WhatsApp bot* by:Bonzz.\n\nKetik *{prefix}menu* untuk melihat daftar perintah.`,
      sourceFile: 'builtin',
      enabled: true,
      type: 'builtin',
    },
  ];
}

export function createTemplateZipBuffer(botName = 'Bonzz'): Buffer {
  const zip = new AdmZip();
  const safeName = sanitizeText(botName, 40) || 'Bonzz';

  const config = {
    botName: safeName,
    prefix: '.',
    author: 'Bonzz',
    mode: '24h',
  };

  const commands = [
    {
      name: 'halo',
      description: 'Sapaan ramah dari bot',
      response: 'Halo {sender}! Ada yang bisa {botName} bantu hari ini?',
    },
    {
      name: 'owner',
      description: 'Info pemilik bot',
      response: 'Bot {botName} ini dibuat oleh Bonzz melalui Create your WhatsApp bot.',
    },
    {
      name: 'waktu',
      description: 'Menampilkan jam server real-time',
      response: 'Waktu saat ini: *{time}*\nUptime bot: *{uptime}*',
    },
    {
      name: 'rules',
      description: 'Aturan penggunaan bot',
      response: 'Aturan {botName}:\n1. Jangan spam perintah.\n2. Gunakan bahasa sopan.\n3. Ketik {prefix}menu untuk fitur lengkap.',
    },
  ];

  const handlerExample = `// Contoh case handler WhatsApp bot (${safeName})
module.exports = async function handleCommand(sock, m, command, reply) {
  switch (command) {
    case 'sapa':
      return reply('Hai! {botName} aktif 24 jam real-time.');
    case 'bantuan':
      return reply('Kirim {prefix}menu untuk melihat semua fitur dari {botName}.');
    case 'credit':
      return reply('Powered by Create your WhatsApp bot — by:Bonzz');
    default:
      break;
  }
};
`;

  const readme = `Template Project WhatsApp Bot — ${safeName}
========================================
1. Edit file commands.json atau index.js untuk menambah perintah baru.
2. Kompres folder ini menjadi file .zip.
3. Drop file .zip tersebut ke halaman "Buat Perintah Bot" di website Create your WhatsApp bot by:Bonzz.
4. Klik "Generate Bot" — bot langsung aktif 24 jam!

Placeholder dinamis yang tersedia:
- {botName} : Nama bot
- {prefix}  : Prefix perintah (misal .)
- {sender}  : Nama pengirim pesan
- {uptime}  : Lama waktu bot aktif
- {time}    : Waktu saat ini (WIB)
`;

  zip.addFile('config.json', Buffer.from(JSON.stringify(config, null, 2), 'utf8'));
  zip.addFile('commands.json', Buffer.from(JSON.stringify({ commands }, null, 2), 'utf8'));
  zip.addFile('index.js', Buffer.from(handlerExample, 'utf8'));
  zip.addFile('README.txt', Buffer.from(readme, 'utf8'));

  return zip.toBuffer();
}
