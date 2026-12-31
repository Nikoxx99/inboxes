import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const push = vi.hoisted(() => vi.fn());
const reconnect = vi.hoisted(() => vi.fn());
const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ push, prefetch: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/contexts/notification-context", () => ({ useNotifications: () => ({ reconnect }) }));
vi.mock("@/lib/api", () => ({ api: { get, post } }));

import { DomainProvider, useDomains } from "../domain-context";
import { getWorkspaceId, setWorkspaceId } from "@/lib/workspace";
import { queryKeys } from "@/lib/query-keys";

const WORKSPACES = [
  {
    id: "org-1", user_id: "u1", name: "One", role: "admin", current: true, onboarding_completed: true,
    inboxes: [{ id: "a", domain: "a.com", status: "active", unread: 1 }],
  },
  {
    id: "org-2", user_id: "u2", name: "Two", role: "member", current: false, onboarding_completed: true,
    inboxes: [{ id: "b", domain: "b.com", status: "active", unread: 7 }],
  },
];

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>
      <DomainProvider>{children}</DomainProvider>
    </QueryClientProvider>
  );
  return { qc, ...renderHook(() => useDomains(), { wrapper }) };
}

describe("DomainProvider workspace switch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setWorkspaceId("");
    post.mockResolvedValue({});
    get.mockImplementation((path: string, opts?: { workspaceId?: string }) => {
      const org = opts?.workspaceId || getWorkspaceId() || "org-1";
      const ws = WORKSPACES.find((w) => w.id === org)!;
      if (path === "/api/users/me") return Promise.resolve({ id: ws.user_id, org_id: org, email: "me@x.com", role: ws.role });
      if (path === "/api/domains") return Promise.resolve(ws.inboxes.map((i) => ({ id: i.id, domain: i.domain, status: i.status })));
      if (path === "/api/domains/unread-counts") return Promise.resolve({ [ws.inboxes[0].id]: ws.inboxes[0].unread });
      if (path === "/api/orgs/memberships") return Promise.resolve({ organizations: WORKSPACES });
      return Promise.resolve({ threads: [], total: 0 });
    });
  });
  afterEach(cleanup);

  it("shows the target workspace in the same tick, without waiting for the network", async () => {
    const { result, qc } = setup();
    await waitFor(() => expect(result.current.workspaces).toHaveLength(2));
    await waitFor(() => expect(result.current.orgId).toBe("org-1"));
    qc.setQueryData(queryKeys.notifications.list(), { events: ["one"] });
    get.mockImplementation(() => new Promise(() => {}));
    post.mockImplementation(() => new Promise(() => {}));

    await act(async () => result.current.openInbox("org-2", "b"));

    expect(getWorkspaceId()).toBe("org-2");
    expect(result.current.orgId).toBe("org-2");
    expect(result.current.activeDomain?.domain).toBe("b.com");
    expect(result.current.unreadCounts).toEqual({ b: 7 });
    expect(result.current.loading).toBe(false);
    expect(push).toHaveBeenCalledWith("/d/b/inbox");
    expect(reconnect).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/api/orgs/switch", { org_id: "org-2" });
    // Role and data of the workspace left behind do not carry over.
    expect(qc.getQueryData<{ role: string }>(queryKeys.users.me())?.role).toBe("member");
    expect(qc.getQueryData(queryKeys.notifications.list())).toBeUndefined();
  });

  it("ignores a late answer that belongs to the previous workspace", async () => {
    const { result, qc } = setup();
    await waitFor(() => expect(result.current.workspaces).toHaveLength(2));
    await waitFor(() => expect(result.current.orgId).toBe("org-1"));

    let answerLate: (v: unknown) => void = () => {};
    get.mockImplementationOnce(() => new Promise((resolve) => { answerLate = resolve; }));
    void qc.refetchQueries({ queryKey: queryKeys.domains.unreadCounts(), exact: true });
    await act(async () => result.current.openInbox("org-2", "b"));
    await act(async () => answerLate({ a: 99 }));

    expect(result.current.unreadCounts).toEqual({ b: 7 });
  });

  it("keeps mail read in a workspace as read after leaving it", async () => {
    const { result, qc } = setup();
    await waitFor(() => expect(result.current.workspaces).toHaveLength(2));
    await waitFor(() => expect(result.current.unreadCounts).toEqual({ a: 1 }));

    // A list requested before the read answers after the switch.
    let answerLate: (v: unknown) => void = () => {};
    get.mockImplementationOnce(() => new Promise((resolve) => { answerLate = resolve; }));
    void qc.refetchQueries({ queryKey: queryKeys.workspaces.list() });
    const unreadOfOne = () => result.current.workspaces.find((w) => w.id === "org-1")!.inboxes[0].unread;

    await act(async () => {
      qc.setQueryData(queryKeys.domains.unreadCounts(), { a: 0 });
      result.current.openInbox("org-2", "b");
    });
    expect(unreadOfOne()).toBe(0);
    await act(async () => answerLate({ organizations: WORKSPACES }));
    expect(unreadOfOne()).toBe(0);
    expect(result.current.unreadCounts).toEqual({ b: 7 });
  });

  it("opening an inbox of the current workspace only navigates", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.orgId).toBe("org-1"));
    await act(async () => result.current.openInbox("org-1", "a"));
    expect(push).toHaveBeenCalledWith("/d/a/inbox");
    expect(reconnect).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });
});
