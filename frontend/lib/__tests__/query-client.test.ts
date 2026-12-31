import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => { vi.resetModules(); });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("starts when the browser denies access to storage", async () => {
  const denied = () => { throw new Error("denied"); };
  vi.stubGlobal("localStorage", { getItem: denied, removeItem: denied });
  await expect(import("../query-client")).resolves.toHaveProperty("queryClient");
});

it("never restores unread counts or arbitrary account data from a stale snapshot", async () => {
  const { QueryClient, dehydrate } = await import("@tanstack/react-query");
  const cache = new QueryClient();
  cache.setQueryData(["domains","unreadCounts"], {old: 3});
  cache.setQueryData(["users","me"], {org_id:"old"});
  vi.stubGlobal("localStorage", {getItem: () => JSON.stringify(dehydrate(cache))});
  const { queryClient } = await import("../query-client");
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  cache.clear();
});

it("observing unrelated queries does not schedule a mail snapshot", async () => {
  vi.useFakeTimers();
  const setItem = vi.fn();
  vi.stubGlobal("localStorage", {getItem: () => null, setItem});
  const { queryClient } = await import("../query-client");
  queryClient.setQueryData(["users","me"], {org_id: "current"});
  vi.advanceTimersByTime(2500);
  expect(setItem).not.toHaveBeenCalled();
  queryClient.clear();
});
