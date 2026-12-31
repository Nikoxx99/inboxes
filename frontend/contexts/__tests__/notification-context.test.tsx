import React from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NotificationProvider, useNotifications } from "../notification-context";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/query-client";
import type { WSMessage } from "@/lib/types";

class Socket {
  static OPEN = 1;
  static sockets: Socket[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((evt: { data: string }) => void) | null = null;
  constructor() { Socket.sockets.push(this); }
  close() { this.onclose?.(); }
  emit(id: number) { this.onmessage?.({data: JSON.stringify({ id, event: "thread.read" })}); }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Socket);
  Socket.sockets = [];
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup(cursor = 1) {
  const { result, unmount } = renderHook(useNotifications, { wrapper: NotificationProvider });
  const ids: number[] = [];
  result.current.subscribe("*", ({ id }) => {
    if (id) {
      ids.push(id);
      result.current.setLastEventId(id);
    }
  });
  const [first] = Socket.sockets;
  act(() => {
    first.onopen?.();
    if (cursor) first.emit(cursor);
    first.close();
    vi.advanceTimersByTime(1000);
  });
  const second = Socket.sockets[1];
  act(() => { second.onopen?.(); });
  return { ids, result, second, unmount };
}

it("drains all missed pages before live delivery and skips overlapping events", async () => {
  const page = Promise.withResolvers<{ events: WSMessage[] }>();
  const get = vi.spyOn(api, "get").mockReturnValueOnce(page.promise)
    .mockResolvedValueOnce({ events: [{id: 202, event: "thread.read"}] });
  const { second, ids } = setup();
  second.emit(202);
  second.emit(203);
  await act(async () => page.resolve({ events: Array.from({length: 200}, (_, i) => ({id: i+2, event: "thread.read"})) }));
  expect(get).toHaveBeenCalledTimes(2);
  expect(get.mock.calls[1][0]).toContain("since=201");
  expect(ids).toEqual(Array.from({length: 203}, (_, i) => i + 1));
});

it("drops an old workspace's catchup even if the transport ignores abort", async () => {
  const page = Promise.withResolvers<{ events: WSMessage[] }>();
  const get = vi.spyOn(api, "get").mockReturnValueOnce(page.promise);
  const { result, ids } = setup();
  act(() => result.current.reconnect());
  await act(async () => page.resolve({ events: [{id: 42, event: "thread.read"}] }));
  expect(ids).toEqual([1]);
  expect(get.mock.calls[0][1]?.signal?.aborted).toBe(true);
});

it("refreshes when the socket dropped before receiving a cursor", () => {
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  setup(0);
  expect(invalidate).toHaveBeenCalledOnce();
});

it("does not open a new socket after unmount", () => {
  vi.spyOn(api, "get").mockResolvedValue({events: []});
  setup().unmount();
  vi.advanceTimersByTime(31000);
  expect(Socket.sockets).toHaveLength(2);
});

it("replaces a half-open socket on network recovery without losing its cursor", async () => {
  const get = vi.spyOn(api, "get").mockResolvedValue({events: []});
  const { result } = renderHook(useNotifications, {wrapper: NotificationProvider});
  const [first] = Socket.sockets;
  act(() => {
    first.onopen?.();
    result.current.setLastEventId(20);
    window.dispatchEvent(new Event("offline"));
    vi.advanceTimersByTime(30000);
  });
  expect(result.current.connected).toBe(false);
  expect(Socket.sockets).toHaveLength(1);
  await act(async () => {
    window.dispatchEvent(new Event("online"));
    Socket.sockets[1].onopen?.();
  });
  expect(get.mock.calls[0][0]).toContain("since=20");
  expect(result.current.connected).toBe(true);
});

it("delivers live events that arrive out of order, once each", () => {
  const { result } = renderHook(useNotifications, { wrapper: NotificationProvider });
  const ids: number[] = [];
  result.current.subscribe("*", ({ id }) => { if (id) ids.push(id); });
  const [socket] = Socket.sockets;
  act(() => {
    socket.onopen?.();
    [11, 10, 11].forEach(id => socket.emit(id));
  });
  expect(ids).toEqual([11, 10]);
});
