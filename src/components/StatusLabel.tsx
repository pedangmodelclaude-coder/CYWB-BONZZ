import type { BotStatus } from '../types.ts';
import { getStatusColorClass, getStatusLabel } from '../utils/format.ts';

function getDotColorClass(status: BotStatus): string {
  switch (status) {
    case 'connected':
      return 'bg-sky-400';
    case 'connecting':
    case 'pairing':
    case 'qr':
    case 'reconnecting':
      return 'bg-amber-300';
    case 'logged_out':
    case 'error':
      return 'bg-rose-400';
    case 'disconnected':
    default:
      return 'bg-slate-500';
  }
}

export function StatusLabel({ status }: { status: BotStatus }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${getStatusColorClass(status)}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${getDotColorClass(status)}`} aria-hidden="true" />
      {getStatusLabel(status)}
    </span>
  );
}
