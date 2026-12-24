import { Activity, ArrowRight, Bot, FileArchive, Plus } from 'lucide-react';
import { StatusLabel } from '../components/StatusLabel.tsx';
import type { AppPage, BotLogEntry, BotRecord } from '../types.ts';
import { formatPhoneDisplay, formatTimeShort } from '../utils/format.ts';

interface DashboardPageProps {
  bots: BotRecord[];
  logs: BotLogEntry[];
  loading: boolean;
  userName?: string;
  onNavigate: (page: AppPage, botId?: string) => void;
}

export function DashboardPage({ bots, logs, loading, userName, onNavigate }: DashboardPageProps) {
  const connectedCount = bots.filter((b) => b.status === 'connected').length;
  const active24hCount = bots.filter((b) => b.generated && b.autoStart).length;
  const totalCommands = bots.reduce((sum, b) => sum + b.commands.filter((c) => c.enabled).length, 0);
  const totalMessages = bots.reduce((sum, b) => sum + b.messagesIn + b.messagesOut, 0);

  const steps = [
    {
      step: '01',
      id: 'sender' as const,
      title: 'Buat Sender Bot',
      summary: 'Pasang nomor WhatsApp dengan Kode Pairing atau QR Code.',
      detail: `${bots.length} sender · ${connectedCount} aktif`,
      cta: 'Buka Sender',
      icon: Plus,
    },
    {
      step: '02',
      id: 'commands' as const,
      title: 'Buat Perintah Bot',
      summary: 'Beri nama bot, drop file ZIP project, lalu Generate 24 jam.',
      detail: `${active24hCount} bot 24 jam · ${totalCommands} perintah`,
      cta: 'Atur Perintah',
      icon: FileArchive,
    },
    {
      step: '03',
      id: 'status' as const,
      title: 'Check Status Bot',
      summary: 'Cek sender aktif, restart koneksi, atau hapus bot kapan saja.',
      detail: `${totalMessages} pesan diproses`,
      cta: 'Lihat Status',
      icon: Activity,
    },
  ];

  const stats = [
    { label: 'Sender Terhubung', value: connectedCount, accent: 'text-white' },
    { label: 'Bot Aktif 24 Jam', value: active24hCount, accent: 'text-sky-300' },
    { label: 'Perintah Aktif', value: totalCommands, accent: 'text-white' },
    { label: 'Total Pesan', value: totalMessages, accent: 'text-white' },
  ];

  return (
    <div className="space-y-8">
      {/* Hero Summary Bubble */}
      <section className="bubble-surface rounded-3xl p-6 sm:p-8 lg:p-10">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-2.5">
            <p className="text-sm font-medium text-sky-300">
              {userName ? `Halo, ${userName} · by:Bonzz` : 'by:Bonzz'}
            </p>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-5xl [text-wrap:balance]">
              Create your WhatsApp bot
            </h1>
            <p className="text-sm sm:text-base leading-relaxed text-slate-300 max-w-xl">
              Hubungkan nomor WhatsApp secara real-time, unggah project ZIP perintah bot, dan jalankan bot 24 jam penuh tanpa perlu tetap online.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('sender')}
              className="bubble-cta inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Buat Sender Bot
            </button>
            <button
              type="button"
              onClick={() => onNavigate('status')}
              className="bubble-secondary inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              Check Status
            </button>
          </div>
        </div>

        {/* Aligned 4-column stat strip with clean vertical dividers */}
        <div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-white/10 pt-6 md:grid-cols-4 md:divide-x md:divide-white/10">
          {stats.map((stat, idx) => (
            <div key={stat.label} className={idx > 0 ? 'md:pl-6' : ''}>
              <p className="text-xs text-slate-400">{stat.label}</p>
              <p className={`mt-1.5 font-mono text-2xl sm:text-3xl font-semibold tabular-nums ${stat.accent}`}>
                {loading ? '—' : stat.value}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Numbered 1-2-3 Menu Section */}
      <section aria-label="Menu Utama" className="space-y-4">
        <div className="flex items-end justify-between gap-4 px-1">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Menu Utama</h2>
            <p className="text-xs text-slate-400">Ikuti urutan 01 sampai 03 untuk menjalankan bot Anda.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3 items-stretch">
          {steps.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className="bubble-surface-interactive group flex h-full flex-col justify-between rounded-3xl p-6 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-500/12 text-sky-200 border border-sky-300/20">
                        <Icon className="h-4.5 w-4.5" />
                      </span>
                      <span className="font-mono text-xs font-medium text-slate-400 tabular-nums">
                        {item.step}
                      </span>
                    </div>
                    <ArrowRight className="h-4 w-4 text-slate-500 transition-transform duration-150 group-hover:translate-x-1 group-hover:text-sky-200" />
                  </div>

                  <h3 className="mt-5 font-display text-lg font-semibold text-white">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                    {item.summary}
                  </p>
                </div>

                <div className="mt-6 flex items-center justify-between gap-2 border-t border-white/10 pt-4 text-xs">
                  <span className="text-slate-400 tabular-nums truncate">{item.detail}</span>
                  <span className="font-semibold text-sky-300 whitespace-nowrap shrink-0">
                    {item.cta}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Bottom 2-Column Overview */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <div className="bubble-surface rounded-3xl p-6 lg:col-span-7 flex flex-col">
          <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-4">
            <h2 className="font-display text-base font-semibold text-white">Daftar Sender Bot</h2>
            <button
              type="button"
              onClick={() => onNavigate('status')}
              className="text-xs font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Kelola semua
            </button>
          </div>

          {loading ? (
            <div className="space-y-3 py-5">
              <div className="h-14 rounded-2xl bg-white/5 animate-pulse" />
              <div className="h-14 rounded-2xl bg-white/5 animate-pulse" />
            </div>
          ) : bots.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
              <Bot className="h-8 w-8 text-slate-500" />
              <p className="mt-3 text-sm font-semibold text-slate-100">Belum ada sender bot</p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
                Tambahkan nomor WhatsApp pertama Anda untuk mulai membuat bot aktif 24 jam.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('sender')}
                className="bubble-cta mt-5 inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Bot Pertama
              </button>
            </div>
          ) : (
            <div className="mt-1 divide-y divide-white/8">
              {bots.slice(0, 5).map((bot) => (
                <div
                  key={bot.id}
                  className="grid grid-cols-1 gap-3 py-4 sm:grid-cols-[1fr_auto_auto] sm:items-center sm:gap-5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">{bot.botName}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-mono tabular-nums">{formatPhoneDisplay(bot.phoneNumber)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{bot.commands.filter((c) => c.enabled).length} perintah</span>
                      {bot.generated && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-sky-300">24 Jam</span>
                        </>
                      )}
                    </p>
                  </div>
                  <StatusLabel status={bot.status} />
                  <button
                    type="button"
                    onClick={() => onNavigate(bot.status === 'connected' ? 'commands' : 'sender', bot.id)}
                    className="bubble-secondary rounded-full px-4 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer justify-self-start sm:justify-self-end"
                  >
                    {bot.status === 'connected' ? 'Atur' : 'Pairing'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bubble-surface rounded-3xl p-6 lg:col-span-5 flex flex-col">
          <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-4">
            <h2 className="font-display text-base font-semibold text-white">Aktivitas Real-Time</h2>
            <span className="font-mono text-xs text-slate-400 tabular-nums">{logs.length}</span>
          </div>

          {logs.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-12 text-center text-xs leading-relaxed text-slate-400 max-w-xs mx-auto">
              Log koneksi, kode pairing, dan pesan bot akan langsung muncul secara berurutan di sini.
            </div>
          ) : (
            <div className="mt-2 max-h-72 space-y-1 overflow-y-auto pr-1">
              {logs.slice(0, 12).map((entry) => (
                <div
                  key={entry.id}
                  className="grid grid-cols-[62px_1fr] gap-3 rounded-xl px-2 py-2 hover:bg-white/[0.03]"
                >
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums pt-0.5">
                    {formatTimeShort(entry.timestamp)}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-slate-400 truncate">{entry.botName}</p>
                    <p
                      className={`text-xs leading-snug ${
                        entry.level === 'error'
                          ? 'text-rose-300'
                          : entry.level === 'success'
                          ? 'text-sky-200'
                          : entry.level === 'warn'
                          ? 'text-amber-200'
                          : 'text-slate-200'
                      }`}
                    >
                      {entry.text}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
