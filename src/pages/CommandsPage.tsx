import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  CheckCircle2,
  Download,
  FileArchive,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ApiFetchFn } from '../App.tsx';
import { StatusLabel } from '../components/StatusLabel.tsx';
import type { BotCommand, BotRecord } from '../types.ts';
import { formatBytes, formatPhoneDisplay } from '../utils/format.ts';

interface CommandsPageProps {
  bots: BotRecord[];
  selectedBotId: string | null;
  apiFetch: ApiFetchFn;
  onSelectBot: (id: string) => void;
  onBotUpdated: (bot: BotRecord) => void;
  onGoToSender: () => void;
}

export function CommandsPage({
  bots,
  selectedBotId,
  apiFetch,
  onSelectBot,
  onBotUpdated,
  onGoToSender,
}: CommandsPageProps) {
  const activeBot = bots.find((b) => b.id === selectedBotId) ?? bots[0] ?? null;

  const [botName, setBotName] = useState(activeBot?.botName || 'Bonzz');
  const [prefix, setPrefix] = useState(activeBot?.prefix || '.');
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newCmdName, setNewCmdName] = useState('');
  const [newCmdReply, setNewCmdReply] = useState('');
  const [savingCmds, setSavingCmds] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (activeBot) {
      setBotName(activeBot.botName);
      setPrefix(activeBot.prefix || '.');
      setFeedback(null);
    }
  }, [activeBot?.id]);

  if (bots.length === 0 || !activeBot) {
    return (
      <div className="space-y-6">
        <div className="border-b border-white/10 pb-6">
          <p className="font-mono text-xs text-sky-300">Langkah 02</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-white">
            Buat Perintah Bot
          </h1>
          <p className="mt-1 text-sm text-slate-300">
            Pilih bot sender, beri nama bot, drop file ZIP project, dan klik Generate Bot.
          </p>
        </div>

        <section className="bubble-surface rounded-3xl p-12 text-center">
          <FileArchive className="mx-auto h-10 w-10 text-sky-300/80" />
          <h2 className="mt-4 font-display text-xl font-semibold text-white">
            Belum ada Sender Bot
          </h2>
          <p className="mt-2 mx-auto max-w-md text-sm text-slate-400">
            Tambahkan sender bot terlebih dahulu di menu Buat Sender Bot, lalu kembali ke sini untuk mengatur perintah.
          </p>
          <button
            type="button"
            onClick={onGoToSender}
            className="bubble-cta mt-6 inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Buat Sender Bot
          </button>
        </section>
      </div>
    );
  }

  async function handleUploadFile(file: File) {
    if (!activeBot) return;
    if (!file.name.toLowerCase().endsWith('.zip')) {
      setFeedback({ type: 'err', text: 'File harus berformat .zip (project bot).' });
      return;
    }

    setFeedback(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('project', file);

      const res = await apiFetch(`/api/bots/${encodeURIComponent(activeBot.id)}/upload-zip`, {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as { bot?: BotRecord; error?: string };
      if (!res.ok || !data.bot) {
        throw new Error(data.error || 'Gagal memproses file ZIP.');
      }
      onBotUpdated(data.bot);
      setBotName(data.bot.botName);
      setPrefix(data.bot.prefix);
      setFeedback({
        type: 'ok',
        text: `Berhasil membaca ${data.bot.project?.fileCount ?? 0} file dari ${file.name}. Total ${data.bot.commands.length} perintah siap di-generate.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal upload ZIP.' });
    } finally {
      setUploading(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleUploadFile(file);
    }
  }

  async function handleGenerateBot() {
    if (!activeBot) return;
    const cleanName = botName.trim();
    if (!cleanName) {
      setFeedback({ type: 'err', text: 'Isi nama bot terlebih dahulu (contoh: Bonzz).' });
      return;
    }

    setFeedback(null);
    setGenerating(true);
    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(activeBot.id)}/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botName: cleanName,
          prefix: prefix.trim() || '.',
        }),
      });
      const data = (await res.json()) as { bot?: BotRecord; error?: string };
      if (!res.ok || !data.bot) {
        throw new Error(data.error || 'Gagal generate bot.');
      }
      onBotUpdated(data.bot);
      setFeedback({
        type: 'ok',
        text: `Bot "${data.bot.botName}" berhasil di-generate dan aktif 24 jam. Kirim "${data.bot.prefix}menu" ke nomor bot Anda untuk mencoba.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal generate bot.' });
    } finally {
      setGenerating(false);
    }
  }

  async function saveCommands(nextCommands: BotCommand[]) {
    if (!activeBot) return;
    setSavingCmds(true);
    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(activeBot.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commands: nextCommands }),
      });
      const data = (await res.json()) as { bot?: BotRecord; error?: string };
      if (!res.ok || !data.bot) throw new Error(data.error || 'Gagal menyimpan perintah.');
      onBotUpdated(data.bot);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan perintah.' });
    } finally {
      setSavingCmds(false);
    }
  }

  async function handleToggleCommand(cmdName: string) {
    if (!activeBot) return;
    const next = activeBot.commands.map((c) =>
      c.name === cmdName ? { ...c, enabled: !c.enabled } : c
    );
    await saveCommands(next);
  }

  async function handleRemoveCommand(cmdName: string) {
    if (!activeBot) return;
    const next = activeBot.commands.filter((c) => c.name !== cmdName);
    await saveCommands(next);
  }

  async function handleAddCustomCommand() {
    if (!activeBot) return;
    const clean = newCmdName.trim().toLowerCase().replace(/^[.!#/$]+/, '').replace(/[^a-z0-9_-]/g, '');
    const reply = newCmdReply.trim();
    if (!clean || !reply) {
      setFeedback({ type: 'err', text: 'Isi nama perintah dan teks balasan.' });
      return;
    }
    if (activeBot.commands.some((c) => c.name === clean)) {
      setFeedback({ type: 'err', text: `Perintah "${clean}" sudah ada.` });
      return;
    }
    const next: BotCommand[] = [
      ...activeBot.commands,
      {
        name: clean,
        prefix: prefix.trim() || '.',
        description: 'Perintah tambahan manual',
        response: reply,
        sourceFile: 'custom',
        enabled: true,
        type: 'custom',
      },
    ];
    await saveCommands(next);
    setNewCmdName('');
    setNewCmdReply('');
    setFeedback({ type: 'ok', text: `Perintah ${prefix || '.'}${clean} ditambahkan.` });
  }

  return (
    <div className="space-y-6">
      {/* Consistent Page Header */}
      <div className="flex flex-col gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs text-sky-300">Langkah 02</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-white">
            Buat Perintah Bot
          </h1>
          <p className="mt-1 text-sm text-slate-300">
            Pilih sender bot, atur nama bot, unggah project ZIP, lalu aktifkan 24 jam.
          </p>
        </div>
        <a
          href={`/api/template-zip?name=${encodeURIComponent(botName || 'Bonzz')}`}
          className="bubble-secondary inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-xs font-medium text-sky-200 whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          Download Template ZIP
        </a>
      </div>

      {/* 1. Sender Selector */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4 px-1">
          <h2 className="text-xs font-semibold text-slate-300">1. Pilih Sender Bot</h2>
          <button
            type="button"
            onClick={onGoToSender}
            className="text-xs font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            + Tambah Sender
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {bots.map((bot) => {
            const selected = bot.id === activeBot.id;
            return (
              <button
                key={bot.id}
                type="button"
                onClick={() => onSelectBot(bot.id)}
                className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition-colors cursor-pointer ${
                  selected
                    ? 'border-sky-300/75 bg-sky-500/12 text-white'
                    : 'border-white/10 bg-[#071024]/75 text-slate-200 hover:border-white/25'
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{bot.botName}</p>
                  <p className="mt-0.5 truncate font-mono text-xs text-slate-400 tabular-nums">
                    {formatPhoneDisplay(bot.phoneNumber)}
                  </p>
                </div>
                <StatusLabel status={bot.status} />
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Side-by-side Config + Drop ZIP */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Left: Identity & Generate */}
        <div className="bubble-surface rounded-3xl p-6 sm:p-7 lg:col-span-5 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            <div className="border-b border-white/10 pb-4">
              <h2 className="font-display text-lg font-semibold text-white">2. Identitas Bot</h2>
              <p className="mt-1 text-xs text-slate-400">
                Sender: <span className="font-mono text-slate-200 tabular-nums">{formatPhoneDisplay(activeBot.phoneNumber)}</span>
                {activeBot.generated ? ' · Aktif 24 Jam' : ' · Belum di-generate'}
              </p>
            </div>

            <div>
              <label htmlFor="bot-name-input" className="block text-sm font-medium text-slate-200">
                Nama Bot
              </label>
              <input
                id="bot-name-input"
                type="text"
                maxLength={40}
                value={botName}
                onChange={(e) => setBotName(e.target.value)}
                placeholder="Contoh: Bonzz"
                className="bubble-input mt-2 w-full rounded-2xl px-4 py-3 text-sm font-medium"
              />
            </div>

            <div>
              <label htmlFor="bot-prefix-input" className="block text-sm font-medium text-slate-200">
                Prefix Perintah
              </label>
              <input
                id="bot-prefix-input"
                type="text"
                maxLength={3}
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                placeholder="."
                className="bubble-input mt-2 w-28 rounded-2xl px-4 py-3 font-mono text-sm"
              />
              <p className="mt-1.5 text-xs text-slate-400">
                Contoh penggunaan: <span className="font-mono text-slate-200">{prefix || '.'}menu</span>
              </p>
            </div>
          </div>

          <div className="space-y-3 border-t border-white/10 pt-5">
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerateBot()}
              className="bubble-cta inline-flex w-full items-center justify-center gap-2 rounded-full px-6 py-3.5 text-sm font-bold cursor-pointer disabled:opacity-60"
            >
              {generating ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  Generating...
                </>
              ) : (
                'Generate Bot'
              )}
            </button>
            <p className="text-center text-xs text-slate-400">
              Bot aktif 24 jam penuh di server meski Anda offline.
            </p>
          </div>
        </div>

        {/* Right: Drop ZIP Zone */}
        <div className="bubble-surface rounded-3xl p-6 sm:p-7 lg:col-span-7 flex flex-col justify-between gap-5">
          <div className="border-b border-white/10 pb-4">
            <h2 className="font-display text-lg font-semibold text-white">3. Drop File ZIP Project Bot</h2>
            <p className="mt-1 text-xs text-slate-400">
              Mendukung commands.json, config.json, case handler, dan folder plugins/*.js (maks. 25 MB).
            </p>
          </div>

          <div
            role="button"
            tabIndex={0}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-1 min-h-[190px] flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-8 text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-sky-300 bg-sky-500/15'
                : 'border-white/20 bg-[#040a18]/65 hover:border-sky-300/60 hover:bg-sky-500/5'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadFile(file);
                e.target.value = '';
              }}
            />
            {uploading ? (
              <>
                <RefreshCw className="h-7 w-7 animate-spin text-sky-300" />
                <p className="mt-3 text-sm font-semibold text-white">
                  Memindai perintah di dalam ZIP...
                </p>
              </>
            ) : (
              <>
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-200 border border-sky-300/20">
                  <Upload className="h-5 w-5" />
                </span>
                <p className="mt-4 text-sm font-semibold text-white">
                  Seret & jatuhkan file .zip di sini
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  atau klik area ini untuk memilih file dari perangkat
                </p>
              </>
            )}
          </div>

          {activeBot.project ? (
            <div className="bubble-inset flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs">
              <span className="flex items-center gap-2 font-medium text-sky-200 truncate">
                <FileArchive className="h-4 w-4 shrink-0" />
                {activeBot.project.zipName}
              </span>
              <span className="text-slate-400 tabular-nums shrink-0">
                {activeBot.project.fileCount} file · {formatBytes(activeBot.project.totalSizeBytes)}
                {activeBot.project.entryFile ? ` · ${activeBot.project.entryFile}` : ''}
              </span>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Belum ada file ZIP diunggah. Perintah bawaan tetap aktif saat Generate Bot.
            </p>
          )}
        </div>
      </section>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs ${
            feedback.type === 'ok'
              ? 'border-sky-400/35 bg-sky-500/10 text-sky-100'
              : 'border-rose-400/35 bg-rose-500/10 text-rose-200'
          }`}
        >
          {feedback.type === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-sky-300" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 4. Organized Commands Table */}
      <section className="bubble-surface rounded-3xl p-6 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <h2 className="font-display text-lg font-semibold text-white">
            Daftar Perintah ({activeBot.commands.length})
          </h2>
          <span className="text-xs text-slate-400 tabular-nums">
            {activeBot.commands.filter((c) => c.enabled).length} aktif · prefix{' '}
            <span className="font-mono text-white">{activeBot.prefix}</span>
          </span>
        </div>

        {/* Add Custom Command */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <input
            type="text"
            placeholder="Nama perintah (misal: halo)"
            value={newCmdName}
            onChange={(e) => setNewCmdName(e.target.value)}
            className="bubble-input rounded-2xl px-4 py-2.5 text-xs md:col-span-3"
          />
          <input
            type="text"
            placeholder="Balasan bot (variabel: {botName}, {sender}, {time}, {uptime})"
            value={newCmdReply}
            onChange={(e) => setNewCmdReply(e.target.value)}
            className="bubble-input rounded-2xl px-4 py-2.5 text-xs md:col-span-7"
          />
          <button
            type="button"
            disabled={savingCmds}
            onClick={() => void handleAddCustomCommand()}
            className="bubble-secondary rounded-2xl px-4 py-2.5 text-xs font-semibold text-sky-200 whitespace-nowrap cursor-pointer md:col-span-2 disabled:opacity-60"
          >
            + Tambah
          </button>
        </div>

        {/* Clean High-Scannability Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="py-3 pr-4 font-medium w-36">Perintah</th>
                <th className="py-3 pr-4 font-medium">Balasan / Fungsi</th>
                <th className="py-3 pr-4 font-medium w-36">Sumber</th>
                <th className="py-3 text-right font-medium w-28">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {activeBot.commands.map((cmd) => (
                <tr key={cmd.name} className="hover:bg-white/[0.025]">
                  <td className="py-3.5 pr-4 font-mono font-semibold text-sky-200 whitespace-nowrap">
                    {activeBot.prefix}
                    {cmd.name}
                  </td>
                  <td className="py-3.5 pr-4 text-slate-300 max-w-md truncate">
                    {cmd.response.startsWith('__DYNAMIC_') ? cmd.description : cmd.response}
                  </td>
                  <td className="py-3.5 pr-4 text-slate-400 whitespace-nowrap">
                    {cmd.type === 'builtin' ? 'Bawaan' : cmd.sourceFile}
                  </td>
                  <td className="py-3.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-3">
                      <button
                        type="button"
                        disabled={savingCmds}
                        onClick={() => void handleToggleCommand(cmd.name)}
                        className={`font-medium cursor-pointer ${
                          cmd.enabled ? 'text-sky-300 hover:text-sky-200' : 'text-slate-500 hover:text-slate-300'
                        }`}
                      >
                        {cmd.enabled ? 'Aktif' : 'Nonaktif'}
                      </button>
                      {cmd.type !== 'builtin' && (
                        <button
                          type="button"
                          disabled={savingCmds}
                          onClick={() => void handleRemoveCommand(cmd.name)}
                          aria-label={`Hapus perintah ${cmd.name}`}
                          className="text-slate-500 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
