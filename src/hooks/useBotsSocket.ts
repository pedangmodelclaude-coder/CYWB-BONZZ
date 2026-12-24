import { useEffect, useRef, useState } from 'react';
import type { BotLogEntry, BotRecord, WsServerEvent } from '../types.ts';

export interface BotsSocketState {
  bots: BotRecord[];
  logs: BotLogEntry[];
  wsConnected: boolean;
  loading: boolean;
  serverUptimeSec: number;
  upsertBot: (bot: BotRecord) => void;
  removeBotLocal: (id: string) => void;
}

export function useBotsSocket(
  token: string | null,
  onUnauthorized?: () => void
): BotsSocketState {
  const [bots, setBots] = useState<BotRecord[]>([]);
  const [logs, setLogs] = useState<BotLogEntry[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [loading, setLoading] = useState(Boolean(token));
  const [serverUptimeSec, setServerUptimeSec] = useState(0);
  const reconnectRef = useRef<number | null>(null);
  const unmountedRef = useRef(false);
  const onUnauthorizedRef = useRef(onUnauthorized);
  onUnauthorizedRef.current = onUnauthorized;

  const upsertBot = (nextBot: BotRecord) => {
    setBots((prev) => {
      const exists = prev.some((b) => b.id === nextBot.id);
      if (!exists) {
        return [nextBot, ...prev];
      }
      return prev.map((b) => (b.id === nextBot.id ? nextBot : b));
    });
  };

  const removeBotLocal = (id: string) => {
    setBots((prev) => prev.filter((b) => b.id !== id));
  };

  useEffect(() => {
    if (!token) {
      setBots([]);
      setLogs([]);
      setWsConnected(false);
      setLoading(false);
      return;
    }

    unmountedRef.current = false;
    setLoading(true);
    let activeSocket: WebSocket | undefined;

    const connect = () => {
      if (unmountedRef.current) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const socket = new WebSocket(url);
      activeSocket = socket;

      socket.onopen = () => {
        if (!unmountedRef.current) {
          socket.send(JSON.stringify({ type: 'auth', token }));
        }
      };

      socket.onmessage = (evt) => {
        if (unmountedRef.current) return;
        try {
          const data = JSON.parse(evt.data as string) as WsServerEvent;
          if (data.type === 'auth_error') {
            setWsConnected(false);
            onUnauthorizedRef.current?.();
            return;
          }
          if (data.type === 'init') {
            setWsConnected(true);
            setBots(data.bots);
            setLogs(data.logs);
            setServerUptimeSec(data.uptimeSec);
            setLoading(false);
          } else if (data.type === 'bot:update') {
            upsertBot(data.bot);
          } else if (data.type === 'bot:delete') {
            removeBotLocal(data.id);
          } else if (data.type === 'log:add') {
            setLogs((prev) => {
              if (prev.some((l) => l.id === data.log.id)) return prev;
              return [data.log, ...prev].slice(0, 80);
            });
          } else if (data.type === 'ping') {
            setServerUptimeSec(data.uptimeSec);
          }
        } catch {
          // Ignore malformed event
        }
      };

      socket.onclose = (ev) => {
        if (unmountedRef.current) return;
        setWsConnected(false);
        if (ev.code === 4001) {
          onUnauthorizedRef.current?.();
          return;
        }
        reconnectRef.current = window.setTimeout(() => {
          connect();
        }, 1800);
      };

      socket.onerror = () => {
        socket.close();
      };
    };

    // Immediate authenticated REST fetch
    fetch('/api/bots', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (res.status === 401) {
          onUnauthorizedRef.current?.();
          return null;
        }
        return (await res.json()) as {
          bots?: BotRecord[];
          logs?: BotLogEntry[];
          uptimeSec?: number;
        };
      })
      .then((data) => {
        if (!data || unmountedRef.current) return;
        if (Array.isArray(data.bots)) setBots(data.bots);
        if (Array.isArray(data.logs)) setLogs(data.logs);
        if (typeof data.uptimeSec === 'number') setServerUptimeSec(data.uptimeSec);
        setLoading(false);
      })
      .catch(() => {
        if (!unmountedRef.current) setLoading(false);
      });

    connect();

    return () => {
      unmountedRef.current = true;
      if (reconnectRef.current) window.clearTimeout(reconnectRef.current);
      activeSocket?.close();
    };
  }, [token]);

  return {
    bots,
    logs,
    wsConnected,
    loading,
    serverUptimeSec,
    upsertBot,
    removeBotLocal,
  };
}
