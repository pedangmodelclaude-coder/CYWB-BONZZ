import { useEffect, useState } from 'react';
import {
  FileArchive,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { ApiFetchFn } from '../App.tsx';
import { StatusLabel } from '../components/StatusLabel.tsx';
import type { BotLogEntry, BotRecord } from '../types.ts';
import {
  formatElapsedSince,
  formatPhoneDisplay,
  formatTimeShort,
} from '../utils/format.ts';

interface StatusPageProps {
  bots: BotRecord[];
  logs: BotLogEntry[];
  apiFetch: ApiFetchFn;
  onRestartDone: (bot: BotRecord) => void;
  onDeleted: (id: string) => void;
  onOpenSender: (id: string) => void;
  onOpenCommands: (id: string) => void;
  onCreateNew: () => void;
}

type StatusFilter = 'all' | 'active' | 'pending' | 'offline';

export function StatusPage({
  bots,
  logs,
  apiFetch,
  onRestartDone,
  onDeleted,
  onOpenSender,
  onOpenCommands,
  onCreateNew,
}: StatusPageProps) {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');
  const [restartingId, setRestartingId] = useState<string | null>(null);
  const [deletingTarget, setDeletingTarget] = useState<BotRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const filteredBots = bots.filter((bot) => {
    if (filter === 'active' && bot.status !== 'connected') return false;
    if (
      filter === 'pending' &&
      !['connecting', 'pairing', 'qr', 'reconnecting'].includes(bot.status)
    ) {
      return false;
    }
    if (
      filter === 'offline' &&
      !['disconnected', 'logged_out', 'error', 'idle'].includes(bot.status)
    ) {
      return false;
    }
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      return (
        bot.botName.toLowerCase().includes(q) ||
        bot.phoneNumber.toLowerCase().includes(q)
      );
    }
    return true;
  });

  async function handleRestart(bot: BotRecord) {
    setErrorMsg(null);
    setRestartingId(bot.id);
    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/restart`, {
        method: 'POST',
      });
      const data = (await res.json()) as { bot?: BotRecord; error?: string };
      if (!res.ok || !data.bot) {
        throw new Error(data.error || 'Gagal merestart bot.');
      }
      onRestartDone(data.bot);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal merestart bot.');
    } finally {
      setRestartingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingTarget) return;
    setErrorMsg(null);
    setDeletingBusy(true);
    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(deletingTarget.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Gagal menghapus bot.');
      }
      onDeleted(deletingTarget.id);
      setDeletingTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus bot.');
    } finally {
      setDeletingBusy(false);
    }
  }

  const filterTabs: Array<{ id: StatusFilter; label: string }> = [
    { id: 'all', label: `Semua (${bots.length})` },
    { id: 'active', label: `Aktif (${bots.filter((b) => b.status === 'connected').length})` },
    {
      id: 'pending',
      label: `Proses (${
        bots.filter((b) => ['connecting', 'pairing', 'qr', 'reconnecting'].includes(b.status)).length
      })`,
    },
    {
      id: 'offline',
      label: `Nonaktif (${
        bots.filter((b) => ['disconnected', 'logged_out', 'error', 'idle'].includes(b.status)).length
      })`,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Consistent Page Header */}
      <div className="flex flex-col gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs text-sky-300">Langkah 03</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-white">
            Check Status Bot
          </h1>
          <p className="mt-1 text-sm text-slate-300">
            Cek koneksi aktif setiap sender bot, restart koneksi, atau hapus bot jika diperlukan.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateNew}
          className="bubble-cta inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Bot Baru
        </button>
      </div>

      {/* Filter & Search Row */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-full border border-white/10 bg-[#040a18]/75 p-1">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                filter === tab.id
                  ? 'bg-sky-400/20 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Cari nama atau nomor..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="bubble-input w-full rounded-full py-2 pl-10 pr-4 text-xs"
          />
        </div>
      </div>

      {errorMsg && (
        <p className="rounded-2xl border border-rose-400/35 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {errorMsg}
        </p>
      )}

      {/* Bot Status Grid */}
      {filteredBots.length === 0 ? (
        <section className="bubble-surface rounded-3xl p-12 text-center">
          <p className="text-sm font-semibold text-slate-100">
            {bots.length === 0 ? 'Belum ada sender bot yang terdaftar' : 'Tidak ada bot sesuai filter'}
          </p>
          <p className="mt-1.5 text-xs text-slate-400">
            {bots.length === 0
              ? 'Tambahkan nomor WhatsApp di menu Buat Sender Bot untuk mulai memantau status di sini.'
              : 'Coba ubah pilihan filter atau kata kunci pencarian.'}
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {filteredBots.map((bot) => (
            <article key={bot.id} className="bubble-surface rounded-3xl p-6 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-xl font-semibold text-white">
                      {bot.botName}
                    </h2>
                    <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                      {formatPhoneDisplay(bot.phoneNumber)}
                    </p>
                  </div>
                  <StatusLabel status={bot.status} />
                </div>

                {bot.lastError && bot.status !== 'connected' && (
                  <p className="mt-3 rounded-xl bg-amber-500/8 border border-amber-400/20 px-3 py-2 text-xs text-amber-200">
                    {bot.lastError}
                  </p>
                )}

                <div className="mt-5 grid grid-cols-2 gap-4 rounded-2xl bubble-inset p-4 text-xs sm:grid-cols-4">
                  <div>
                    <p className="text-slate-400">Uptime</p>
                    <p className="mt-1 font-mono font-medium text-slate-100 tabular-nums">
                      {bot.status === 'connected' ? formatElapsedSince(bot.connectedAt, nowMs) : '-'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Perintah</p>
                    <p className="mt-1 font-mono font-medium text-slate-100 tabular-nums">
                      {bot.commands.filter((c) => c.enabled).length} aktif
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Pesan</p>
                    <p className="mt-1 font-mono font-medium text-slate-100 tabular-nums">
                      {bot.messagesIn} / {bot.messagesOut}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">24 Jam</p>
                    <p className="mt-1 font-medium text-sky-200">
                      {bot.generated && bot.autoStart ? 'Aktif' : 'Standby'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/10 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={restartingId === bot.id}
                    onClick={() => void handleRestart(bot)}
                    className="bubble-secondary inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${restartingId === bot.id ? 'animate-spin' : ''}`} />
                    {restartingId === bot.id ? 'Merestart...' : 'Restart'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenSender(bot.id)}
                    className="bubble-secondary inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium whitespace-nowrap cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Pairing
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenCommands(bot.id)}
                    className="bubble-secondary inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium whitespace-nowrap cursor-pointer"
                  >
                    <FileArchive className="h-3.5 w-3.5" />
                    Perintah
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setDeletingTarget(bot)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/25 px-3.5 py-2 text-xs font-medium text-rose-300 hover:border-rose-300/60 hover:bg-rose-500/10 whitespace-nowrap cursor-pointer transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Clean Column-Aligned Live Log Viewer */}
      <section className="bubble-surface rounded-3xl p-6 sm:p-7">
        <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-3.5">
          <h2 className="font-display text-base font-semibold text-white">Log Real-Time</h2>
          <span className="font-mono text-xs text-slate-400 tabular-nums">{logs.length} baris</span>
        </div>
        {logs.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">
            Belum ada aktivitas log. Hubungkan sender bot untuk melihat log secara langsung.
          </p>
        ) : (
          <div className="mt-2 max-h-72 overflow-y-auto divide-y divide-white/6 pr-1 text-xs">
            {logs.slice(0, 40).map((log) => (
              <div
                key={log.id}
                className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[74px_140px_1fr] sm:items-center sm:gap-4"
              >
                <span className="font-mono text-slate-500 tabular-nums">
                  {formatTimeShort(log.timestamp)}
                </span>
                <span className="text-sky-200/90 font-medium truncate">
                  {log.botName}
                </span>
                <span
                  className={
                    log.level === 'error'
                      ? 'text-rose-300'
                      : log.level === 'success'
                      ? 'text-sky-200'
                      : log.level === 'warn'
                      ? 'text-amber-200'
                      : 'text-slate-300'
                  }
                >
                  {log.text}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Delete Confirmation Modal */}
      {deletingTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="bubble-surface w-full max-w-md rounded-3xl p-6 sm:p-7">
            <h3 id="delete-modal-title" className="font-display text-lg font-semibold text-white">
              Hapus bot &quot;{deletingTarget.botName}&quot;?
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Sesi WhatsApp <span className="font-mono text-white tabular-nums">{formatPhoneDisplay(deletingTarget.phoneNumber)}</span> dan file project ZIP untuk bot ini akan dihapus permanen.
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setDeletingTarget(null)}
                className="bubble-secondary rounded-full px-4 py-2 text-xs font-medium cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => void handleConfirmDelete()}
                className="rounded-full bg-rose-500 px-5 py-2 text-xs font-semibold text-white hover:bg-rose-400 cursor-pointer disabled:opacity-60"
              >
                {deletingBusy ? 'Menghapus...' : 'Ya, Hapus Bot'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
