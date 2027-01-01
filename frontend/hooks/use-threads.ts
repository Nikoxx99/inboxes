import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import { workspaceOfInbox, getWorkspaceId } from "@/lib/workspace";
import { THREAD_LIMIT, toggleLabel, updateThreads, type ThreadChange } from "@/lib/thread-cache";
import type { Thread, ThreadListResponse, Label } from "@/lib/types";

export function threadListQuery(domainId: string, label: Label, page = 1) {
  return {
    queryKey: queryKeys.threads.list(domainId, label, page),
    queryFn: ({ signal }: { signal?: AbortSignal } = {}) =>
      api.get<ThreadListResponse>(
        `/api/threads?domain_id=${domainId}&label=${encodeURIComponent(label)}&page=${page}&limit=${THREAD_LIMIT}`,
        { workspaceId: workspaceOfInbox(domainId), signal }
      ),
  };
}

export function useThreadList(domainId: string, label: Label, page: number) {
  return useQuery(threadListQuery(domainId, label, page));
}

export function useThread(threadId: string) {
  return useQuery({
    queryKey: queryKeys.threads.detail(threadId),
    queryFn: ({ signal }) =>
      api.get<{ thread: Thread }>(`/api/threads/${threadId}`, { signal }).then(d => d.thread),
  });
}

export function toggleStarredLabel(labels: string[]) {
  return toggleLabel(labels, "starred");
}

export function toggleMutedLabel(labels: string[]) {
  return toggleLabel(labels, "muted");
}

interface BulkAction extends ThreadChange {
  selectAll?: boolean;
  filterLabel?: string;
  filterDomainId?: string;
}

function reconcile(qc: QueryClient, domain?: string) {
  void qc.invalidateQueries({
    queryKey: queryKeys.threads.lists(),
    predicate: q => !domain || q.queryKey[2] === domain,
  });
  void qc.invalidateQueries({queryKey: queryKeys.domains.unreadCounts()});
  void qc.invalidateQueries({
    queryKey: queryKeys.search.all,
    predicate: q => !domain || q.queryKey[1] === domain,
  });
}

function showUndo(qc: QueryClient, { threadIds, action, label }: ThreadChange, undoTarget: string, bulk: boolean) {
  const count = threadIds.length;
  const plural = `${count} conversation${count > 1 ? "s" : ""}`;
  const verb = action === "archive" ? "Archived" : action === "trash" ? "Moved to trash" : "Marked as spam";
  const move = action === "move" && label && label !== "deleted_forever";
  if (!count || (!move && !["archive", "trash", "spam"].includes(action))) return;

  const text = move
    ? `Moved${bulk ? " " + plural : ""} to ${label}`
    : verb + (bulk ? " " + plural : "");
  const custom = move && !["inbox", "archive", "trash", "spam"].includes(label!);
  const workspaceId = getWorkspaceId();
  toast(text, {
    action: {
      label: "Undo",
      onClick: () => {
        const request = bulk || custom
          ? api.patch("/api/threads/bulk", {
              thread_ids: threadIds,
              action: custom ? "unlabel" : "move",
              label: custom ? label : undoTarget,
            }, { workspaceId })
          : api.patch(`/api/threads/${threadIds[0]}/move`, { label: undoTarget }, { workspaceId });
        request.then(() => reconcile(qc)).catch(() => toast.error("Failed to undo"));
      },
    },
  });
}

function useThreadMutation<T>(
  request: (variables: T, workspaceId: string) => Promise<unknown>,
  describe: (variables: T) => BulkAction,
  error: (variables: T) => string,
  bulk = false
) {
  const qc = useQueryClient();
  const workspaceId = getWorkspaceId();
  return useMutation({
    mutationFn: (variables: T) => request(variables, workspaceId),
    onMutate: (variables: T) => updateThreads(qc, describe(variables), true),
    onError: (_, variables, context) => {
      context?.rollback();
      toast.error(error(variables));
    },
    onSuccess: (_, variables, context) => {
      const change = describe(variables);
      context?.complete();
      if (change.selectAll) {
        // The server expands the filter beyond the ids on the visible page.
        reconcile(qc, change.filterDomainId);
      } else if (workspaceId === getWorkspaceId() || !workspaceId) {
        showUndo(qc, change, context?.undoTarget ?? "inbox", bulk);
      }
    },
  });
}

export function useStarThread() {
  return useThreadMutation<{ threadId: string; starred: boolean }>(
    ({threadId, starred}, workspaceId) => api.patch(`/api/threads/${threadId}/star`, {starred}, {workspaceId}),
    ({threadId, starred}) => ({threadIds: [threadId], action: starred ? "star" : "unstar"}),
    () => "Failed to update star"
  );
}

export function useMuteThread() {
  return useThreadMutation<string>(
    (id, workspaceId) => api.patch(`/api/threads/${id}/mute`, undefined, {workspaceId}),
    id => ({threadIds: [id], action: "toggleMute"}),
    () => "Failed to update mute"
  );
}

export function useThreadAction() {
  return useThreadMutation<{ threadId: string; action: string }>(
    ({threadId, action}, workspaceId) => {
      const path = `/api/threads/${threadId}`;
      if (action.startsWith("move:")) return api.patch(`${path}/move`, {label: action.slice(5)}, {workspaceId});
      if (action === "delete") return api.delete(path, {workspaceId});
      if (action === "dismiss") return api.patch("/api/threads/bulk", {thread_ids: [threadId], action}, {workspaceId});
      return api.patch(`${path}/${action}`, undefined, {workspaceId});
    },
    ({threadId, action}) => action.startsWith("move:")
      ? { threadIds: [threadId], action: "move", label: action.slice(5) }
      : { threadIds: [threadId], action: action === "mute" ? "toggleMute" : action },
    ({action}) => `Failed to ${action} thread`
  );
}

export function useBulkAction() {
  return useThreadMutation<BulkAction>(
    ({ threadIds, action, label, selectAll, filterLabel, filterDomainId }, workspaceId) =>
      api.patch("/api/threads/bulk", {
        thread_ids: threadIds,
        action,
        label,
        select_all: selectAll,
        filter_label: filterLabel,
        filter_domain_id: filterDomainId,
      }, {workspaceId}),
    change => change,
    ({action}) => `Failed to ${action} threads`,
    true
  );
}
