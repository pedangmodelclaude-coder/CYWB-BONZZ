import type { BotStatus } from '../types.ts';

export function getStatusLabel(status: BotStatus): string {
  switch (status) {
    case 'connected':
      return 'Aktif';
    case 'connecting':
      return 'Menghubungkan';
    case 'pairing':
      return 'Menunggu Kode';
    case 'qr':
      return 'Scan QR';
    case 'reconnecting':
      return 'Reconnect';
    case 'logged_out':
      return 'Logout';
    case 'error':
      return 'Error';
    case 'disconnected':
    default:
      return 'Nonaktif';
  }
}

export function getStatusColorClass(status: BotStatus): string {
  switch (status) {
    case 'connected':
      return 'text-sky-300';
    case 'connecting':
    case 'pairing':
    case 'qr':
    case 'reconnecting':
      return 'text-amber-300';
    case 'logged_out':
    case 'error':
      return 'text-rose-300';
    case 'disconnected':
    default:
      return 'text-slate-400';
  }
}

export function formatPhoneDisplay(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '-';
  if (digits.startsWith('62')) {
    return `+62 ${digits.slice(2, 5)}-${digits.slice(5, 9)}-${digits.slice(9)}`.replace(/-+$/, '');
  }
  return `+${digits}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatElapsedSince(iso: string | null, nowMs: number): string {
  if (!iso) return '-';
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `${days}h ${hours}j ${mins}m`;
  if (hours > 0) return `${hours}j ${mins}m ${secs}d`;
  if (mins > 0) return `${mins}m ${secs}d`;
  return `${secs}d`;
}

export function formatTimeShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}
