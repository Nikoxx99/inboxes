import React from "react";
import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { queryKeys as keys } from "@/lib/query-keys";
import { api } from "@/lib/api";
import type { Thread, ThreadListResponse, WSMessage } from "@/lib/types";
import { useBulkAction, useStarThread, useThreadAction, useThreadList } from "../use-threads";
import { WSSync } from "../use-ws-sync";

let emit: (message: WSMessage) => void;
vi.mock("@/contexts/notification-context", () => ({
  useNotifications: () => ({
    subscribe: (_: string, handler: typeof emit) => { emit = handler; },
    setLastEventId: vi.fn(),
  }),
}));

let qc: QueryClient;
const inbox = keys.threads.list("d1", "inbox", 1);
const other = keys.threads.list("d2", "starred", 1);
const detail = keys.threads.detail("t1");
const search = keys.search.results("d1", "hello");
const unread = keys.domains.unreadCounts();
const thread = {
  id: "t1", domain_id: "d1", labels: ["inbox"], unread_count: 2,
  last_message_at: "2026-01-01T00:00:00Z", message_count: 2,
} as Thread;
const page = { threads: [thread], total: 1, page: 1 };
const empty = { threads: [], total: 0, page: 1 };
function wrapper({children}: React.PropsWithChildren) {
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(inbox, page);
  qc.setQueryData(other, empty);
  qc.setQueryData(search, page);
  qc.setQueryData(detail, { ...thread, emails: [{id: "m1"}] });
  qc.setQueryData(unread, {d1: 2});
  render(<WSSync />, { wrapper });
});

afterEach(() => {
  cleanup();
  qc.clear();
  vi.restoreAllMocks();
});

it.each(["thread.starred", "thread.moved"])("%s never inserts into another inbox", (event) => {
  emit({event, thread_id: "t1", payload: {thread: {...thread, labels: ["starred"]}}});
  expect(qc.getQueryData(other)).toEqual(empty);
});

it("updates detail and search results when another tab reads a thread", () => {
  emit({event: "thread.read", thread_id: "t1"});
  expect(qc.getQueryData(detail)).toMatchObject({unread_count: 0, emails: [{id: "m1"}]});
  expect(qc.getQueryData(search)).toMatchObject({threads: [{unread_count: 0}]});
  expect(qc.getQueryData(unread)).toEqual({d1: 0});
});

it("does not count snoozed mail until it returns to the inbox", () => {
  const snoozed = {...thread, id: "t2", snoozed_until: "2100-01-01T00:00:00Z"};
  emit({event: "email.received", thread_id: "t2", payload: {thread: snoozed}});
  expect(qc.getQueryData(inbox)).toEqual(page);
  expect(qc.getQueryData(unread)).toEqual({d1: 2});
});

it("new mail keeps the first page bounded and never duplicates it on page two", () => {
  const second = keys.threads.list("d1", "inbox", 2);
  qc.setQueryData(inbox, { ...page, total: 101, threads: Array.from({length: 100}, (_, i) => ({...thread, id: String(i)})) });
  qc.setQueryData(second, { ...page, page: 2, total: 101 });
  emit({event: "email.received", thread_id: "new", payload: {thread: {...thread, id: "new", last_message_at: "2026-02-01"}}});
  const first = qc.getQueryData<ThreadListResponse>(inbox)!;
  expect(first.threads).toHaveLength(100);
  expect(first.threads[0].id).toBe("new");
  expect(first.total).toBe(102);
  expect(qc.getQueryData<ThreadListResponse>(second)?.threads.map(t => t.id)).not.toContain("new");
  expect(qc.getQueryState(second)?.isInvalidated).toBe(true);
});

it("bulk restore from trash to archive follows server label rules", () => {
  const trash = keys.threads.list("d1", "trash", 1);
  qc.setQueryData(inbox, empty);
  qc.setQueryData(trash, {...page, threads: [{...thread, labels: ["trash"]}]});
  emit({event: "thread.bulk_action", payload: { thread_ids: ["t1"], action: "move", label: "archive" }});
  expect(qc.getQueryData(trash)).toEqual(empty);
});

it("archiving keeps totals in unrelated domains and refreshes no unrelated data", async () => {
  vi.spyOn(api, "patch").mockResolvedValue({});
  const { result } = renderHook(useThreadAction, { wrapper });
  await act(() => result.current.mutateAsync({threadId: "t1", action: "archive"}));
  expect(qc.getQueryData(inbox)).toEqual(empty);
  expect(qc.getQueryData(other)).toEqual(empty);
  expect(qc.getQueryState(other)?.isInvalidated).toBe(false);
});

it("rolls back a failed read across inactive views without losing a later star", async () => {
  const pending = Promise.withResolvers<unknown>();
  vi.spyOn(api, "patch").mockReturnValue(pending.promise);
  const { result } = renderHook(useThreadAction, { wrapper });
  act(() => result.current.mutate({threadId: "t1", action: "read"}));
  await waitFor(() => expect(qc.getQueryData(unread)).toEqual({ d1: 0 }));
  emit({event: "thread.starred", thread_id: "t1", payload: {thread: {...thread, labels: ["inbox","starred"]}}});
  await act(async () => pending.reject(new Error("offline")));
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(qc.getQueryData(unread)).toEqual({d1: 2});
  for (const key of [inbox, search]) {
    expect(qc.getQueryData(key)).toMatchObject({threads: [{ unread_count: 2, labels: ["inbox", "starred"] }]});
  }
  expect(qc.getQueryData(detail)).toMatchObject({unread_count: 2, labels: ["inbox", "starred"]});
});

it("restores a failed unstar even when the starred folder is inactive", async () => {
  const starred = keys.threads.list("d1", "starred", 1);
  const original = {...page, threads: [{...thread, labels: ["inbox","starred"]}]};
  qc.setQueryData(starred, original);
  vi.spyOn(api, "patch").mockRejectedValue(new Error("offline"));
  const { result } = renderHook(useStarThread, { wrapper });
  await act(async () => { await expect(result.current.mutateAsync({threadId: "t1", starred: false})).rejects.toThrow(); });
  expect(qc.getQueryData(starred)).toEqual(original);
});

it("bulk read of known mail needs no follow-up GETs", async () => {
  const fetch = vi.fn(async () => page);
  const stop = [inbox, search, unread].map(queryKey =>
    new QueryObserver(qc, {queryKey, queryFn: fetch}).subscribe(() => {}));
  vi.spyOn(api, "patch").mockResolvedValue({});
  const { result } = renderHook(useBulkAction, { wrapper });
  await act(() => result.current.mutateAsync({ threadIds: ["t1"], action: "read" }));
  stop.forEach(unsubscribe => unsubscribe());
  expect(fetch).toHaveBeenCalledTimes(0);
  expect(qc.getQueryData(unread)).toEqual({d1: 0});
});

it("aborts the obsolete list fetch when switching domains", () => {
  const get = vi.spyOn(api, "get").mockReturnValue(new Promise(() => {}));
  const { rerender } = renderHook((id) => useThreadList(id, "inbox", 1), {wrapper, initialProps: "a"});
  rerender("b");
  expect(get.mock.calls[0][1]?.signal?.aborted).toBe(true);
});

it("a reply from a later page does not inflate the folder total", () => {
  const second = keys.threads.list("d1", "inbox", 2);
  qc.setQueryData(inbox, {...page, total: 101, threads: Array.from({length: 100}, (_, i) => ({...thread, id: String(i)}))});
  qc.setQueryData(second, {...page, page: 2, total: 101});
  emit({event: "email.received", thread_id: "t1", payload: {thread: {...thread, last_message_at: "2026-02-01", unread_count: 3}}});
  const first = qc.getQueryData<ThreadListResponse>(inbox)!;
  expect(first.total).toBe(101);
  expect(first.threads[0].id).toBe("t1");
  expect(qc.getQueryState(second)?.isInvalidated).toBe(true);
});

it("refreshes a custom label count after a remote read", () => {
  const counts = keys.domains.labelCounts("d1");
  qc.setQueryData(counts, {labels: {orders: 2}});
  qc.setQueryData(inbox, {...page, threads: [{...thread, labels: ["inbox", "orders"]}]});
  emit({event: "thread.read", thread_id: "t1"});
  expect(qc.getQueryState(counts)?.isInvalidated).toBe(true);
});

it("a stale background list response cannot undo a socket read", async () => {
  const request = Promise.withResolvers<typeof page>();
  const refresh = qc.fetchQuery({queryKey: inbox, queryFn: () => request.promise, staleTime: 0}).catch(() => {});
  emit({event: "thread.read", thread_id: "t1"});
  request.resolve(page);
  await refresh;
  expect(qc.getQueryData(inbox)).toMatchObject({threads: [{unread_count: 0}]});
});

it("a missing mail summary still refreshes the right folder after reconnect", () => {
  emit({event: "thread.moved", thread_id: "t1", domain_id: "d1"});
  expect(qc.getQueryState(inbox)?.isInvalidated).toBe(true);
  expect(qc.getQueryState(other)?.isInvalidated).toBe(false);
});

it("receiving a failed message refreshes the failed folder and its badge", () => {
  const failed = keys.threads.list("d1", "failed", 1);
  const counts = keys.domains.labelCounts("d1");
  qc.setQueryData(failed, empty);
  qc.setQueryData(counts, {failed: 0});
  emit({event: "email.status_updated", thread_id: "t1", domain_id: "d1", payload: {email_id: "m1", status: "failed"}});
  expect(qc.getQueryState(failed)?.isInvalidated).toBe(true);
  expect(qc.getQueryState(counts)?.isInvalidated).toBe(true);
});
