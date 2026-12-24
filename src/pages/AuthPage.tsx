import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, Mail, RefreshCw, User } from 'lucide-react';
import { AnimatedBubblesBg } from '../components/AnimatedBubblesBg.tsx';
import type { AuthUser } from '../types.ts';

interface AuthPageProps {
  onAuthenticated: (user: AuthUser, token: string) => void;
  sessionMessage?: string | null;
}

type AuthMode = 'login' | 'register';

export function AuthPage({ onAuthenticated, sessionMessage }: AuthPageProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(sessionMessage || null);

  function switchMode(next: AuthMode) {
    setMode(next);
    setErrorMsg(null);
    setConfirmPassword('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg('Masukkan alamat email Anda.');
      return;
    }

    if (mode === 'register') {
      if (name.trim().length < 2) {
        setErrorMsg('Nama minimal 2 karakter.');
        return;
      }
      if (password.length < 6) {
        setErrorMsg('Password minimal 6 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Konfirmasi password tidak cocok.');
        return;
      }
    } else if (!password) {
      setErrorMsg('Masukkan password Anda.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        mode === 'register'
          ? { name: name.trim(), email: cleanEmail, password }
          : { email: cleanEmail, password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as {
        user?: AuthUser;
        token?: string;
        error?: string;
      };

      if (!res.ok || !data.user || !data.token) {
        throw new Error(data.error || (mode === 'register' ? 'Gagal mendaftar.' : 'Gagal masuk.'));
      }

      onAuthenticated(data.user, data.token);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Terjadi kesalahan. Coba lagi.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="bonzz-canvas relative min-h-screen flex flex-col items-center justify-center px-5 py-12 text-slate-50">
      <AnimatedBubblesBg />

      <div className="page-enter relative z-10 w-full max-w-md space-y-6">
        {/* Clean Brand Heading */}
        <div className="text-center space-y-1.5">
          <p className="text-xs font-medium text-sky-300">by:Bonzz</p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
            Create your WhatsApp bot
          </h1>
          <p className="text-sm text-slate-300">
            {mode === 'login'
              ? 'Masuk ke akun Anda untuk mengelola sender bot dan perintah.'
              : 'Daftar akun baru untuk mulai membuat WhatsApp bot aktif 24 jam.'}
          </p>
        </div>

        {/* Auth Bubble Card */}
        <section className="bubble-surface rounded-3xl p-6 sm:p-8 space-y-6">
          {/* Segmented Tabs: Masuk / Daftar */}
          <div className="grid grid-cols-2 gap-1 rounded-full border border-white/10 bg-[#040a18]/75 p-1">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`rounded-full py-2 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-sky-400/20 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`rounded-full py-2 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-sky-400/20 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Daftar
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-slate-200">
                  Nama Lengkap
                </label>
                <div className="relative mt-1.5">
                  <User className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    maxLength={40}
                    placeholder="Contoh: Bonzz"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="bubble-input w-full rounded-2xl py-3 pl-11 pr-4 text-sm"
                    required
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-200">
                Email
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  placeholder="nama@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="bubble-input w-full rounded-2xl py-3 pl-11 pr-4 text-sm"
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-slate-200">
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  placeholder={mode === 'register' ? 'Minimal 6 karakter' : 'Masukkan password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="bubble-input w-full rounded-2xl py-3 pl-11 pr-11 text-sm"
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-slate-400 hover:text-white cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {mode === 'register' && (
              <div>
                <label htmlFor="auth-confirm" className="block text-xs font-medium text-slate-200">
                  Konfirmasi Password
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Ulangi password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="bubble-input w-full rounded-2xl py-3 pl-11 pr-4 text-sm"
                    required
                  />
                </div>
              </div>
            )}

            {errorMsg && (
              <p className="rounded-2xl border border-rose-400/35 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="bubble-cta mt-2 inline-flex w-full items-center justify-center gap-2 rounded-full px-6 py-3.5 text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  {mode === 'register' ? 'Mendaftarkan...' : 'Memeriksa...'}
                </>
              ) : (
                <>
                  {mode === 'register' ? 'Buat Akun' : 'Masuk ke Dashboard'}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          <p className="border-t border-white/10 pt-4 text-center text-xs text-slate-400">
            {mode === 'login' ? (
              <>
                Belum punya akun?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  Daftar sekarang
                </button>
              </>
            ) : (
              <>
                Sudah punya akun?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  Masuk di sini
                </button>
              </>
            )}
          </p>
        </section>
      </div>
    </div>
  );
}
