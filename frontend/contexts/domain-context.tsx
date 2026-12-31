"use client";

import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import { useNotifications } from "@/contexts/notification-context";
import { threadListQuery } from "@/hooks/use-threads";
import {
  WORKSPACE_WILL_CHANGE,
  getWorkspaceId,
  registerInboxes,
  setWorkspaceId,
} from "@/lib/workspace";
import type { Domain, UnreadCounts, User, Workspace } from "@/lib/types";

// Lists fetched this recently are shown as they are after a workspace switch.
const FRESH_MS = 15_000;
// Inboxes loaded ahead of time, so opening them for the first time is instant.
const MAX_WARM_INBOXES = 12;

interface DomainContextType {
  orgId: string;
  domains: Domain[];
  activeDomain: Domain | null;
  setActiveDomainId: (id: string) => void;
  unreadCounts: UnreadCounts;
  /** Every workspace of the account, with live unread counts. */
  workspaces: Workspace[];
  workspacesLoading: boolean;
  /** Opens an inbox of any workspace. Without an inbox, sets up the workspace. */
  openInbox: (workspaceId: string, inboxId?: string) => void;
  /** Moves this tab to a workspace without navigating. */
  activateWorkspace: (workspaceId: string) => void;
  /** Loads an inbox ahead of the click. */
  prefetchInbox: (workspaceId: string, inboxId: string) => void;
  refreshDomains: () => Promise<void>;
  refreshUnreadCounts: () => Promise<void>;
  loading: boolean;
}

const DomainContext = createContext<DomainContextType | null>(null);

export function DomainProvider({ children }: { children: ReactNode }) {
  const [activeDomainId, setActiveDomainId] = useState<string | null>(null);
  const qc = useQueryClient();
  const router = useRouter();
  const { reconnect } = useNotifications();

  const userQuery = useQuery({
    queryKey: queryKeys.users.me(),
    queryFn: ({signal}) => api.get<User>("/api/users/me", {signal}),
  });
  const orgId = userQuery.data?.org_id;

  // The first profile response tells which workspace the session is in.
  useEffect(() => {
    if (orgId && !getWorkspaceId()) setWorkspaceId(orgId);
  }, [orgId]);

  const domainsQuery = useQuery({
    queryKey: queryKeys.domains.list(orgId),
    queryFn: ({signal}) => api.get<Domain[]>("/api/domains", { workspaceId: orgId, signal }),
    enabled: !!orgId,
  });

  const unreadCountsQuery = useQuery({
    queryKey: queryKeys.domains.unreadCounts(),
    queryFn: ({signal}) => api.get<UnreadCounts>("/api/domains/unread-counts", {signal}),
  });

  // The live socket follows one workspace; the others refresh on this interval.
  const workspacesQuery = useQuery({
    queryKey: queryKeys.workspaces.list(),
    queryFn: async ({signal}) => {
      const { organizations } = await api.get<{ organizations: Workspace[] }>("/api/orgs/memberships", {signal});
      if (!signal.aborted) registerInboxes(organizations);
      return organizations;
    },
    staleTime: 60 * 1000,
    refetchInterval: 60 * 1000,
  });

  const domains = useMemo(() => domainsQuery.data ?? [], [domainsQuery.data]);
  const unreadCounts = useMemo(() => unreadCountsQuery.data ?? {}, [unreadCountsQuery.data]);
  const loading =
    userQuery.isLoading || domainsQuery.isLoading || unreadCountsQuery.isLoading;

  // The current workspace shows the order and counts the app keeps live.
  const workspaces = useMemo(
    () =>
      (workspacesQuery.data ?? []).map((workspace) =>
        workspace.id !== orgId || domains.length === 0
          ? workspace
          : {
              ...workspace,
              inboxes: domains.map((d) => ({
                id: d.id,
                domain: d.domain,
                status: d.status,
                unread: unreadCounts[d.id] || 0,
              })),
            }
      ),
    [workspacesQuery.data, orgId, domains, unreadCounts]
  );
  const workspacesRef = useRef(workspaces);
  workspacesRef.current = workspaces;

  const activateWorkspace = useCallback(
    (workspaceId: string) => {
      const target = workspacesRef.current.find((w) => w.id === workspaceId);
      const me = qc.getQueryData<User>(queryKeys.users.me());
      if (!target || !me || me.org_id === workspaceId) return;

      window.dispatchEvent(new Event(WORKSPACE_WILL_CHANGE));

      // The workspace left behind keeps its live order and counts. Its entry in
      // the shared list can be a minute old and still count mail already read.
      const liveCounts = qc.getQueryData<UnreadCounts>(queryKeys.domains.unreadCounts());
      void qc.cancelQueries({ queryKey: queryKeys.workspaces.list() });
      if (liveCounts) {
        qc.setQueryData<Workspace[]>(
          queryKeys.workspaces.list(),
          workspacesRef.current.map((workspace) =>
            workspace.id !== me.org_id
              ? workspace
              : {
                  ...workspace,
                  inboxes: workspace.inboxes.map((inbox) => ({
                    ...inbox,
                    unread: liveCounts[inbox.id] || 0,
                  })),
                }
          )
        );
      }

      // These entries hold one workspace at a time. Drop requests in flight so
      // an answer for the previous workspace cannot land in the next one.
      const shared = [
        queryKeys.users.me(),
        queryKeys.domains.unreadCounts(),
        queryKeys.notifications.all,
        queryKeys.billing.all,
      ];
      for (const queryKey of shared) void qc.cancelQueries({ queryKey });
      setWorkspaceId(workspaceId);

      const cachedDomains = qc.getQueryData(queryKeys.domains.list(workspaceId));
      if (!cachedDomains) {
        qc.setQueryData<Partial<Domain>[]>(
          queryKeys.domains.list(workspaceId),
          target.inboxes.map((inbox) => ({
            id: inbox.id,
            org_id: workspaceId,
            domain: inbox.domain,
            status: inbox.status as Domain["status"],
          })),
          { updatedAt: 0 }
        );
      }
      qc.setQueryData<UnreadCounts>(
        queryKeys.domains.unreadCounts(),
        Object.fromEntries(target.inboxes.map((inbox) => [inbox.id, inbox.unread]))
      );
      qc.setQueryData<User>(queryKeys.users.me(), {
        id: target.user_id,
        org_id: workspaceId,
        email: me.email,
        name: me.name,
        role: target.role as User["role"],
        status: me.status,
        created_at: me.created_at,
      });

      // No live events arrived for this workspace while the tab was away.
      // Cached mail shows at once and refreshes when its view mounts.
      void qc.invalidateQueries({
        predicate: (query) =>
          ["threads", "drafts", "search"].includes(query.queryKey[0] as string) &&
          Date.now() - query.state.dataUpdatedAt > FRESH_MS,
        refetchType: "none",
      });
      void qc.resetQueries({ queryKey: queryKeys.notifications.all });
      void qc.resetQueries({ queryKey: queryKeys.billing.all });
      void qc.invalidateQueries({ queryKey: queryKeys.users.me() });
      void qc.invalidateQueries({ queryKey: queryKeys.domains.unreadCounts() });
      void qc.invalidateQueries({ queryKey: queryKeys.domains.list(workspaceId) });

      reconnect();
      // The cookie decides where new tabs open. This tab does not wait for it.
      api.post("/api/orgs/switch", { org_id: workspaceId }).catch(() => {});
    },
    [qc, reconnect]
  );

  const openInbox = useCallback(
    (workspaceId: string, inboxId?: string) => {
      if (!inboxId) {
        api
          .post("/api/orgs/switch", { org_id: workspaceId })
          .then(() => {
            window.location.href = "/d";
          })
          .catch(() => toast.error("Failed to switch workspace"));
        return;
      }
      activateWorkspace(workspaceId);
      setActiveDomainId(inboxId);
      router.push(`/d/${inboxId}/inbox`);
    },
    [activateWorkspace, router]
  );

  const prefetchInbox = useCallback(
    (workspaceId: string, inboxId: string) => {
      router.prefetch(`/d/${inboxId}/inbox`);
      // Within the live workspace the socket keeps lists current.
      const staleTime = workspaceId === getWorkspaceId() ? 5 * 60 * 1000 : 30 * 1000;
      void qc.prefetchQuery({ ...threadListQuery(inboxId, "inbox"), staleTime });
    },
    [qc, router]
  );

  // Once the app is idle, load the other inboxes one by one.
  const warmKey = workspaces.flatMap((w) => w.inboxes.map((i) => i.id)).sort().join();
  useEffect(() => {
    if (loading || !warmKey) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;
    let active = true;
    const timer = setTimeout(async () => {
      const current = getWorkspaceId();
      const inboxes = [...workspacesRef.current]
        .sort((a, b) => Number(b.id === current) - Number(a.id === current))
        .flatMap((w) => w.inboxes)
        .slice(0, MAX_WARM_INBOXES);
      for (const inbox of inboxes) {
        if (!active) return;
        router.prefetch(`/d/${inbox.id}/inbox`);
        await qc.prefetchQuery({ ...threadListQuery(inbox.id, "inbox"), staleTime: 5 * 60 * 1000 });
      }
    }, 1000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loading, warmKey, qc, router]);

  const refreshDomains = useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.domains.list() }),
      qc.invalidateQueries({ queryKey: queryKeys.workspaces.list() }),
    ]);
  }, [qc]);

  const refreshUnreadCounts = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: queryKeys.domains.unreadCounts() });
  }, [qc]);

  const activeDomain =
    domains.find((d) => d.id === activeDomainId) || domains[0] || null;

  const value = useMemo(() => ({
    orgId: orgId ?? "",
    domains,
    activeDomain,
    setActiveDomainId,
    unreadCounts,
    workspaces,
    workspacesLoading: workspacesQuery.isLoading,
    openInbox,
    activateWorkspace,
    prefetchInbox,
    refreshDomains,
    refreshUnreadCounts,
    loading,
  }), [
    orgId, domains, activeDomain, unreadCounts, workspaces, workspacesQuery.isLoading,
    openInbox, activateWorkspace, prefetchInbox, refreshDomains, refreshUnreadCounts, loading,
  ]);

  return <DomainContext.Provider value={value}>{children}</DomainContext.Provider>;
}

export function useDomains() {
  const ctx = useContext(DomainContext);
  if (!ctx) throw new Error("useDomains must be used within DomainProvider");
  return ctx;
}
