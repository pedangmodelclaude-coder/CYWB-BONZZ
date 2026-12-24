import { useCallback, useEffect, useState } from 'react';
import { LogOut, Menu, Plus, X } from 'lucide-react';
import { AnimatedBubblesBg } from './components/AnimatedBubblesBg.tsx';
import { useBotsSocket } from './hooks/useBotsSocket.ts';
import { AuthPage } from './pages/AuthPage.tsx';
import { CommandsPage } from './pages/CommandsPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { SenderPage } from './pages/SenderPage.tsx';
import { StatusPage } from './pages/StatusPage.tsx';
import type { AppPage, AuthUser } from './types.ts';

const NAV_ITEMS: Array<{ id: AppPage; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'sender', label: 'Sender Bot' },
  { id: 'commands', label: 'Perintah Bot' },
  { id: 'status', label: 'Status Bot' },
];

export type ApiFetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export default function App() {
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);

  const [activePage, setActivePage] = useState<AppPage>('dashboard');
  const [selectedBotId, setSelectedBotId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleUnauthorized = useCallback(() => {
    setAuthToken(null);
    setAuthUser(null);
    setSessionMessage('Sesi berakhir. Silakan masuk kembali.');
    setActivePage('dashboard');
    setSelectedBotId(null);
  }, []);

  const { bots, logs, loading, wsConnected, upsertBot, removeBotLocal } = useBotsSocket(
    authToken,
    handleUnauthorized
  );

  const apiFetch = useCallback<ApiFetchFn>(
    async (url, init = {}) => {
      const headers = new Headers(init.headers);
      if (authToken) {
        headers.set('Authorization', `Bearer ${authToken}`);
      }
      const res = await fetch(url, { ...init, headers });
      if (res.status === 401) {
        handleUnauthorized();
      }
      return res;
    },
    [authToken, handleUnauthorized]
  );

  useEffect(() => {
    if (selectedBotId && !bots.some((b) => b.id === selectedBotId)) {
      setSelectedBotId(bots[0]?.id ?? null);
    } else if (!selectedBotId && bots.length > 0) {
      setSelectedBotId(bots[0].id);
    }
  }, [bots, selectedBotId]);

  function handleAuthenticated(user: AuthUser, token: string) {
    setSessionMessage(null);
    setAuthUser(user);
    setAuthToken(token);
    setActivePage('dashboard');
    window.scrollTo({ top: 0 });
  }

  async function handleLogout() {
    const tokenToRevoke = authToken;
    setAuthToken(null);
    setAuthUser(null);
    setSessionMessage(null);
    setActivePage('dashboard');
    setSelectedBotId(null);
    setMobileMenuOpen(false);
    if (tokenToRevoke) {
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenToRevoke}` },
      }).catch(() => undefined);
    }
  }

  function handleNavigate(page: AppPage, botId?: string) {
    if (botId) {
      setSelectedBotId(botId);
    }
    setActivePage(page);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (!authToken || !authUser) {
    return (
      <AuthPage
        onAuthenticated={handleAuthenticated}
        sessionMessage={sessionMessage}
      />
    );
  }

  return (
    <div className="bonzz-canvas relative min-h-screen flex flex-col text-slate-50">
      <AnimatedBubblesBg />

      {/* Top Navigation Bar — clean 3-zone contract */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#020611]/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-5 sm:px-8">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => handleNavigate('dashboard')}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Create your WhatsApp bot
          </button>

          {/* Zone 2: 4 single-line text nav links flush-aligned to header height */}
          <nav aria-label="Navigasi Utama" className="hidden md:flex h-full items-center gap-7 text-sm font-medium">
            {NAV_ITEMS.map((item) => {
              const isActive = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`relative flex h-full items-center whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-gradient-to-r from-white via-sky-300 to-blue-500" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleNavigate('sender')}
              className="bubble-cta hidden sm:inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Buat Bot
            </button>
            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Tutup menu' : 'Buka menu'}
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="bubble-secondary inline-flex md:hidden h-10 w-10 items-center justify-center rounded-full cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-white/10 bg-[#020611]/95 px-5 py-3 space-y-1">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`block w-full rounded-2xl px-4 py-2.5 text-left text-sm font-medium cursor-pointer transition-colors ${
                  activePage === item.id
                    ? 'bg-sky-500/15 text-white'
                    : 'text-slate-300 hover:bg-white/5'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="mt-2 flex w-full items-center gap-2 rounded-2xl border-t border-white/10 px-4 py-2.5 text-left text-sm font-medium text-rose-300 hover:bg-white/5 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              Keluar ({authUser.name})
            </button>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main
        key={activePage}
        className="page-enter relative z-10 mx-auto w-full max-w-6xl flex-1 px-5 py-8 sm:px-8 sm:py-10"
      >
        {activePage === 'dashboard' && (
          <DashboardPage
            bots={bots}
            logs={logs}
            loading={loading}
            userName={authUser.name}
            onNavigate={handleNavigate}
          />
        )}

        {activePage === 'sender' && (
          <SenderPage
            bots={bots}
            selectedBotId={selectedBotId}
            apiFetch={apiFetch}
            onSelectBot={(id) => setSelectedBotId(id)}
            onBotCreated={(bot) => upsertBot(bot)}
            onGoToCommands={(botId) => handleNavigate('commands', botId)}
          />
        )}

        {activePage === 'commands' && (
          <CommandsPage
            bots={bots}
            selectedBotId={selectedBotId}
            apiFetch={apiFetch}
            onSelectBot={(id) => setSelectedBotId(id)}
            onBotUpdated={(bot) => upsertBot(bot)}
            onGoToSender={() => handleNavigate('sender')}
          />
        )}

        {activePage === 'status' && (
          <StatusPage
            bots={bots}
            logs={logs}
            apiFetch={apiFetch}
            onRestartDone={(bot) => upsertBot(bot)}
            onDeleted={(id) => removeBotLocal(id)}
            onOpenSender={(id) => handleNavigate('sender', id)}
            onOpenCommands={(id) => handleNavigate('commands', id)}
            onCreateNew={() => handleNavigate('sender')}
          />
        )}
      </main>

      {/* Quiet minimal footer with account logout */}
      <footer className="relative z-10 border-t border-white/10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5 text-xs text-slate-400 sm:px-8">
          <span>
            Create your WhatsApp bot · by:Bonzz · Masuk sebagai{' '}
            <strong className="font-medium text-slate-200">{authUser.name}</strong>
          </span>
          <div className="flex items-center gap-5">
            <span className="inline-flex items-center gap-2">
              <span
                className={`h-1.5 w-1.5 rounded-full ${wsConnected ? 'bg-sky-400' : 'bg-slate-500'}`}
                aria-hidden="true"
              />
              {wsConnected ? 'Real-time aktif' : 'Menghubungkan ulang...'}
            </span>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
