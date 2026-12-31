import React from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { PreferencesProvider, usePreferences } from "../preferences-context";

let orgId = "first";
vi.mock("../domain-context", () => ({ useDomains: () => ({orgId}) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  orgId = "first";
});

it("keeps another workspace's privacy defaults while loading and after a late save fails", async () => {
  const client = new QueryClient();
  const pending = Promise.withResolvers<unknown>();
  vi.spyOn(api,"patch").mockReturnValue(pending.promise);
  const get = vi.spyOn(api,"get").mockResolvedValueOnce({strip_tracking_params: false, warn_no_subject: false})
    .mockReturnValue(new Promise(() => {}));
  const {result, rerender} = renderHook(usePreferences, {
    wrapper: ({children}) => (
      <QueryClientProvider client={client}>
        <PreferencesProvider>{children}</PreferencesProvider>
      </QueryClientProvider>
    ),
  });
  await waitFor(() => expect(result.current.stripTrackingParams).toBe(false));
  act(() => result.current.updatePreference("warnNoSubject", true));
  orgId = "second";
  rerender();
  expect(result.current.stripTrackingParams).toBe(true);
  await act(async () => pending.reject(new Error("offline")));
  expect(result.current.warnNoSubject).toBe(true);
  expect(get.mock.calls[1][1]?.workspaceId).toBe("second");
});
