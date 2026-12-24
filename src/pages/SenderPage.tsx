import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  KeyRound,
  Plus,
  QrCode,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import type { ApiFetchFn } from '../App.tsx';
import { StatusLabel } from '../components/StatusLabel.tsx';
import type { BotRecord, PairingMethod } from '../types.ts';
import { formatPhoneDisplay } from '../utils/format.ts';

interface SenderPageProps {
  bots: BotRecord[];
  selectedBotId: string | null;
  apiFetch: ApiFetchFn;
  onSelectBot: (id: string) => void;
  onBotCreated: (bot: BotRecord) => void;
  onGoToCommands: (botId: string) => void;
}

export function SenderPage({
  bots,
  selectedBotId,
  apiFetch,
  onSelectBot,
  onBotCreated,
  onGoToCommands,
}: SenderPageProps) {
  const [showAddForm, setShowAddForm] = useState(bots.length === 0);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [botName, setBotName] = useState('');
  const [pairingMethod, setPairingMethod] = useState<PairingMethod>('pairing');
  const [submitting, setSubmitting] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const selectedBot = bots.find((b) => b.id === selectedBotId) ?? bots[0] ?? null;
  const isAdding = showAddForm || !selectedBot;

  async function handleCreateSender(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const cleaned = phoneNumber.replace(/\D/g, '');
    if (cleaned.length < 8) {
      setErrorMsg('Masukkan nomor WhatsApp yang valid (contoh: 6281234567890 atau 081234567890).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/bots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: cleaned,
          pairingMethod,
          botName: botName.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { bot?: BotRecord; error?: string };
      if (!res.ok || !data.bot) {
        throw new Error(data.error || 'Gagal membuat sender bot.');
      }
      onBotCreated(data.bot);
      onSelectBot(data.bot.id);
      setPhoneNumber('');
      setBotName('');
      setShowAddForm(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat sender bot.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRepair(bot: BotRecord, method: PairingMethod) {
    setErrorMsg(null);
    setRepairing(true);
    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(bot.id)}/repair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pairingMethod: method }),
      });
      const data = (await res.json()) as { bot?: BotRecord; error?: string };
      if (!res.ok || !data.bot) {
        throw new Error(data.error || 'Gagal meminta pairing baru.');
      }
      onBotCreated(data.bot);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal meminta pairing baru.');
    } finally {
      setRepairing(false);
    }
  }

  async function handleCopyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code.replace(/-/g, ''));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  }

  return (
    <div className="space-y-6">
      {/* Consistent Page Header */}
      <div className="flex flex-col gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs text-sky-300">Langkah 01</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-white">
            Buat Sender Bot
          </h1>
          <p className="mt-1 text-sm text-slate-300">
            Pasang nomor WhatsApp Anda lalu hubungkan dengan Kode Pairing atau QR Code.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setShowAddForm(true);
          }}
          className="bubble-cta inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Bot Lagi
        </button>
      </div>

      {/* Sender List Strip (always right below "+ Bot Lagi") */}
      {bots.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-4 px-1">
            <h2 className="text-xs font-semibold text-slate-300">
              Sender Tersimpan ({bots.length})
            </h2>
            {isAdding && (
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="text-xs font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Lihat detail sender
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {bots.map((bot) => {
              const active = !isAdding && selectedBot?.id === bot.id;
              return (
                <button
                  key={bot.id}
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setShowAddForm(false);
                    onSelectBot(bot.id);
                  }}
                  className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-sky-300/70 bg-sky-500/12 text-white'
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
      )}

      {/* Main Workspace Panel */}
      {isAdding ? (
        <section className="bubble-surface rounded-3xl p-6 sm:p-8 max-w-2xl">
          <div className="border-b border-white/10 pb-5">
            <h2 className="font-display text-xl font-semibold text-white">
              Tambah Nomor WhatsApp Baru
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Isi nomor WhatsApp Anda dan pilih cara menautkan perangkat.
            </p>
          </div>

          <form onSubmit={handleCreateSender} className="mt-6 space-y-6">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="wa-phone" className="block text-sm font-medium text-slate-200">
                  1. Nomor WhatsApp
                </label>
                <div className="relative mt-2">
                  <Smartphone className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="wa-phone"
                    type="tel"
                    inputMode="numeric"
                    placeholder="6281234567890"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    className="bubble-input w-full rounded-2xl py-3 pl-11 pr-4 font-mono text-sm tabular-nums"
                    required
                  />
                </div>
                <p className="mt-1.5 text-xs text-slate-400">
                  Awalan 08 otomatis menjadi 628.
                </p>
              </div>

              <div>
                <label htmlFor="wa-name" className="block text-sm font-medium text-slate-200">
                  2. Nama Bot (opsional)
                </label>
                <input
                  id="wa-name"
                  type="text"
                  maxLength={40}
                  placeholder="Contoh: Bonzz"
                  value={botName}
                  onChange={(e) => setBotName(e.target.value)}
                  className="bubble-input mt-2 w-full rounded-2xl px-4 py-3 text-sm"
                />
                <p className="mt-1.5 text-xs text-slate-400">
                  Bisa diubah lagi di menu Perintah Bot.
                </p>
              </div>
            </div>

            <div>
              <span className="block text-sm font-medium text-slate-200">
                3. Pilih Metode Pairing
              </span>
              <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setPairingMethod('pairing')}
                  className={`flex items-start gap-3.5 rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
                    pairingMethod === 'pairing'
                      ? 'border-sky-300/75 bg-sky-500/14'
                      : 'border-white/10 bg-[#040a18]/65 hover:border-white/25'
                  }`}
                >
                  <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
                    <KeyRound className="h-4.5 w-4.5" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-white">Kode Pairing</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                      Masukkan 8 digit kode di menu Perangkat Tertaut.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPairingMethod('qr')}
                  className={`flex items-start gap-3.5 rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
                    pairingMethod === 'qr'
                      ? 'border-sky-300/75 bg-sky-500/14'
                      : 'border-white/10 bg-[#040a18]/65 hover:border-white/25'
                  }`}
                >
                  <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
                    <QrCode className="h-4.5 w-4.5" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-white">QR Code</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                      Scan QR langsung menggunakan kamera WhatsApp.
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {errorMsg && (
              <p className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
                {errorMsg}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 border-t border-white/10 pt-5">
              <button
                type="submit"
                disabled={submitting}
                className="bubble-cta inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold disabled:opacity-60 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    Menghubungkan...
                  </>
                ) : (
                  <>
                    Hubungkan Sender
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
              {bots.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="bubble-secondary rounded-full px-5 py-3 text-sm font-medium cursor-pointer"
                >
                  Batal
                </button>
              )}
            </div>
          </form>
        </section>
      ) : selectedBot ? (
        <section className="bubble-surface rounded-3xl p-6 sm:p-8">
          <div className="flex flex-col gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400">
                <StatusLabel status={selectedBot.status} />
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatPhoneDisplay(selectedBot.phoneNumber)}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedBot.pairingMethod === 'qr' ? 'QR Code' : 'Kode Pairing'}</span>
              </div>
              <h2 className="mt-1.5 truncate font-display text-2xl font-bold text-white">
                {selectedBot.botName}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => onGoToCommands(selectedBot.id)}
              className="bubble-cta inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Lanjut ke Perintah Bot
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {errorMsg && (
            <p className="mt-5 rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
              {errorMsg}
            </p>
          )}

          {selectedBot.status === 'connected' ? (
            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12 items-center">
              <div className="lg:col-span-6 space-y-2">
                <p className="text-sm font-semibold text-sky-300">Sender Terhubung Real-Time</p>
                <p className="text-sm leading-relaxed text-slate-300">
                  Nomor <span className="font-mono text-white tabular-nums">{formatPhoneDisplay(selectedBot.phoneNumber)}</span> sudah aktif. Klik tombol <strong>Lanjut ke Perintah Bot</strong> untuk mengunggah file ZIP dan mengaktifkan bot 24 jam.
                </p>
                <div className="pt-3">
                  <button
                    type="button"
                    disabled={repairing}
                    onClick={() => void handleRepair(selectedBot, selectedBot.pairingMethod)}
                    className="bubble-secondary rounded-full px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-60"
                  >
                    Tautkan Ulang Perangkat
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6 grid grid-cols-2 gap-4 rounded-2xl bubble-inset p-5 text-sm">
                <div>
                  <p className="text-xs text-slate-400">Mode 24 Jam</p>
                  <p className="mt-1 font-semibold text-white">{selectedBot.autoStart ? 'Aktif' : 'Standby'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Project ZIP</p>
                  <p className="mt-1 truncate font-medium text-white">
                    {selectedBot.project ? selectedBot.project.zipName : 'Belum diunggah'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Pesan Masuk</p>
                  <p className="mt-1 font-mono font-semibold text-white tabular-nums">{selectedBot.messagesIn}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Pesan Keluar</p>
                  <p className="mt-1 font-mono font-semibold text-white tabular-nums">{selectedBot.messagesOut}</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-2 items-center">
              <div className="bubble-inset flex flex-col items-center justify-center rounded-3xl p-7 min-h-[260px]">
                {selectedBot.pairingMethod === 'pairing' ? (
                  selectedBot.pairingCode ? (
                    <div className="text-center">
                      <p className="text-xs text-slate-400">Kode Pairing WhatsApp</p>
                      <p className="mt-3 font-mono text-3xl sm:text-4xl font-bold tracking-[0.18em] text-white tabular-nums">
                        {selectedBot.pairingCode}
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleCopyCode(selectedBot.pairingCode || '')}
                        className="bubble-secondary mt-5 inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold cursor-pointer"
                      >
                        {copied ? <Check className="h-3.5 w-3.5 text-sky-300" /> : <Copy className="h-3.5 w-3.5" />}
                        {copied ? 'Kode Disalin' : 'Salin Kode'}
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center text-center">
                      <RefreshCw className="h-6 w-6 animate-spin text-sky-300" />
                      <p className="mt-3 text-sm font-medium text-white">
                        Meminta kode pairing dari WhatsApp...
                      </p>
                      <p className="mt-1 text-xs text-slate-400 max-w-xs">
                        {selectedBot.lastError || 'Tunggu beberapa detik hingga 8 digit kode muncul.'}
                      </p>
                    </div>
                  )
                ) : selectedBot.qrDataUrl ? (
                  <div className="text-center">
                    <div className="inline-block rounded-2xl bg-white p-3">
                      <img
                        src={selectedBot.qrDataUrl}
                        alt="QR Code Pairing WhatsApp"
                        className="h-52 w-52 object-contain"
                      />
                    </div>
                    <p className="mt-3 text-xs text-slate-400">
                      Scan QR Code ini melalui aplikasi WhatsApp Anda
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center text-center">
                    <RefreshCw className="h-6 w-6 animate-spin text-sky-300" />
                    <p className="mt-3 text-sm font-medium text-white">
                      Menyiapkan QR Code dari WhatsApp...
                    </p>
                    <p className="mt-1 text-xs text-slate-400 max-w-xs">
                      {selectedBot.lastError || 'Koneksi real-time sedang memuat QR Code terbaru.'}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-6">
                <div>
                  <h3 className="font-display text-lg font-semibold text-white">
                    Cara Menautkan Perangkat
                  </h3>
                  <ol className="mt-4 space-y-3 text-sm text-slate-300">
                    <li className="flex gap-3">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/8 font-mono text-xs text-sky-200">1</span>
                      <span>Buka WhatsApp di HP Anda lalu masuk ke menu <strong>Perangkat Tertaut</strong>.</span>
                    </li>
                    <li className="flex gap-3">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/8 font-mono text-xs text-sky-200">2</span>
                      <span>Ketuk <strong>Tautkan Perangkat</strong>.</span>
                    </li>
                    <li className="flex gap-3">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/8 font-mono text-xs text-sky-200">3</span>
                      <span>
                        {selectedBot.pairingMethod === 'pairing'
                          ? 'Pilih Tautkan dengan nomor telepon saja, lalu masukkan 8 digit kode di samping.'
                          : 'Arahkan kamera ke QR Code di samping hingga status berubah menjadi Aktif.'}
                      </span>
                    </li>
                  </ol>
                </div>

                <div className="flex flex-wrap gap-2.5 border-t border-white/10 pt-5">
                  <button
                    type="button"
                    disabled={repairing}
                    onClick={() => void handleRepair(selectedBot, selectedBot.pairingMethod)}
                    className="bubble-secondary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${repairing ? 'animate-spin' : ''}`} />
                    Refresh {selectedBot.pairingMethod === 'qr' ? 'QR Code' : 'Kode'}
                  </button>
                  <button
                    type="button"
                    disabled={repairing}
                    onClick={() =>
                      void handleRepair(
                        selectedBot,
                        selectedBot.pairingMethod === 'qr' ? 'pairing' : 'qr'
                      )
                    }
                    className="bubble-secondary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium text-sky-200 cursor-pointer disabled:opacity-60"
                  >
                    Ganti ke {selectedBot.pairingMethod === 'qr' ? 'Kode Pairing' : 'QR Code'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
