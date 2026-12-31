"use client";

import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from "react";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/query-client";
import { getWorkspaceId } from "@/lib/workspace";
import type { WSMessage } from "@/lib/types";

type EventHandler = (msg: WSMessage) => void;

interface NotificationContextType {
  connected: boolean;
  subscribe: (event: string, handler: EventHandler) => () => void;
  setLastEventId: (id: number) => void;
  reconnect: () => void;
}

const NotificationContext = createContext<NotificationContextType | null>(null);
const PAGE_SIZE = 200;
const SEEN_LIMIT = 1000;

export function NotificationProvider({ children }: { children: ReactNode }) {
  const handlers = useRef(new Map<string, Set<EventHandler>>());
  const [connected, setConnected] = useState(false);
  const cursor = useRef(0);
  const seen = useRef(new Set<number>());
  const restart = useRef(() => {});

  const setLastEventId = useCallback((id: number) => {
    cursor.current = Math.max(cursor.current, id);
  }, []);

  const subscribe = useCallback((event: string, handler: EventHandler) => {
    const listeners = handlers.current.get(event) ?? new Set<EventHandler>();
    handlers.current.set(event, listeners);
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
      if (!listeners.size) handlers.current.delete(event);
    };
  }, []);

  useEffect(() => {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = process.env.NEXT_PUBLIC_WS_URL || `${protocol}//${window.location.host}`;
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let opened = false;
    let request: AbortController | undefined;

    function dispatch(msg: WSMessage) {
      if (msg.id) {
        // Concurrent publishers can deliver ids out of order, so a lower id is
        // not a repeat: only an id already handled is.
        if (seen.current.has(msg.id)) return;
        seen.current.add(msg.id);
        if (seen.current.size > SEEN_LIMIT) seen.current.delete(seen.current.values().next().value!);
        setLastEventId(msg.id);
      }
      handlers.current.get(msg.event)?.forEach(handler => handler(msg));
      handlers.current.get("*")?.forEach(handler => handler(msg));
    }

    function disconnect() {
      clearTimeout(retry);
      request?.abort();
      if (socket) {
        socket.onopen = socket.onclose = socket.onmessage = socket.onerror = null;
        socket.close();
        socket = undefined;
      }
    }

    function connect() {
      if (socket) return;
      clearTimeout(retry);
      const workspaceId = getWorkspaceId();
      const ws = new WebSocket(`${url}/api/ws${workspaceId ? `?workspace_id=${workspaceId}` : ""}`);
      socket = ws;
      const pending: WSMessage[] = [];
      let recovering = false;

      ws.onopen = async () => {
        setConnected(true);
        attempt = 0;
        if (!opened) {
          opened = true;
          return;
        }
        if (!cursor.current) {
          void queryClient.invalidateQueries();
          return;
        }

        // Live messages can overlap the durable log. Drain it first so a later
        // live id never advances the cursor past an unprocessed page.
        recovering = true;
        request = new AbortController();
        const { signal } = request;
        try {
          while (!signal.aborted) {
            const since = cursor.current;
            const { events } = await api.get<{ events: WSMessage[] }>(
              `/api/events?since=${since}&limit=${PAGE_SIZE}`, { signal, workspaceId }
            );
            if (signal.aborted) return;
            events.forEach(dispatch);
            if (events.length < PAGE_SIZE || cursor.current === since) break;
          }
        } catch {
          if (signal.aborted) return;
          cursor.current = 0;
          void queryClient.invalidateQueries();
        } finally {
          recovering = false;
          if (!signal.aborted) pending.splice(0).forEach(dispatch);
        }
      };

      ws.onmessage = ({ data }) => {
        let msg: WSMessage;
        try {
          msg = JSON.parse(data);
        } catch {
          return;
        }
        if (!msg || typeof msg.event !== "string") return;
        if (recovering) pending.push(msg);
        else dispatch(msg);
      };
      ws.onclose = () => {
        request?.abort();
        socket = undefined;
        setConnected(false);
        const cap = Math.min(1000 * 2 ** attempt++, 30_000);
        retry = setTimeout(connect, Math.max(1000, Math.random() * cap));
      };
      ws.onerror = () => ws.close();
    }

    restart.current = () => {
      disconnect();
      opened = false;
      attempt = cursor.current = 0;
      seen.current.clear();
      setConnected(false);
      connect();
    };
    const offline = () => {
      disconnect();
      setConnected(false);
    };
    const resume = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      offline();
      connect();
    };
    connect();
    window.addEventListener("pageshow", resume);
    window.addEventListener("offline", offline);
    window.addEventListener("online", connect);
    return () => {
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", connect);
      disconnect();
    };
  }, [setLastEventId]);

  const value = useMemo(() => ({
    connected, subscribe, setLastEventId, reconnect: () => restart.current(),
  }), [connected, subscribe, setLastEventId]);

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error("useNotifications must be used within NotificationProvider");
  return ctx;
}
