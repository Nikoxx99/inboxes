import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { queryKeys } from "./query-keys";
import { getWorkspaceId } from "./workspace";
import { threadBelongsInView, type Thread, type ThreadListResponse, type UnreadCounts } from "./types";

export const THREAD_LIMIT = 100;

export interface ThreadChange {
  threadIds: string[];
  action: string;
  label?: string;
  thread?: Thread;
}

function patchThread(old: Thread, { action, label, thread }: ThreadChange): Thread {
  const labels = old.labels ?? [];
  const add = (name: string) => labels.includes(name) ? labels : [...labels, name];
  const remove = (...names: string[]) => labels.filter(l => !names.includes(l));
  switch (action) {
    case "read":
    case "unread": {
      const read = action === "read";
      const emails = old.emails?.map((email, i, all) =>
        read || i === all.length - 1 ? { ...email, is_read: read } : email);
      return { ...old, unread_count: read ? 0 : 1, ...(emails && { emails }) };
    }
    case "star": return { ...old, labels: add("starred") };
    case "unstar": return { ...old, labels: remove("starred") };
    case "toggleMute": return { ...old, labels: toggleLabel(labels, "muted") };
    case "mute": return { ...old, labels: add("muted") };
    case "unmute": return { ...old, labels: remove("muted") };
    case "archive": return { ...old, labels: remove("inbox") };
    case "trash":
    case "spam": return { ...old, labels: add(action) };
    case "move":
      if (label === "inbox" || label === "archive") {
        const kept = remove("trash", "spam", "inbox");
        return { ...old, trash_expires_at: undefined, labels: label === "inbox" ? [...kept, label] : kept };
      }
      if (label === "spam") return { ...old, trash_expires_at: undefined, labels: [...remove("trash", "spam"), "spam"] };
      return label ? { ...old, labels: add(label) } : old;
    case "label": return label ? { ...old, labels: add(label) } : old;
    case "unlabel": return label ? { ...old, labels: remove(label) } : old;
    case "moved": return thread ? { ...old, labels: thread.labels } : old;
    case "mail": return { ...old, ...thread };
    default: return old;
  }
}

export function toggleLabel(labels: string[], label: string) {
  return labels.includes(label) ? labels.filter(l => l !== label) : [...labels, label];
}

function unread(thread?: Thread) {
  return thread && threadBelongsInView(thread, "inbox") ? thread.unread_count : 0;
}

function restoreThread(current: Thread, before: Thread, after: Thread): Thread {
  const result = { ...current };
  if (before.unread_count !== after.unread_count && current.unread_count === after.unread_count) {
    result.unread_count = before.unread_count;
    if (before.emails) result.emails = current.emails?.map((email, i) =>
      email.id === before.emails?.[i]?.id ? {...email, is_read: before.emails[i].is_read} : email);
  }
  if (before.labels !== after.labels) {
    const added = after.labels.filter(l => !before.labels.includes(l));
    const removed = before.labels.filter(l => !after.labels.includes(l));
    result.labels = [...new Set([...current.labels.filter(l => !added.includes(l)), ...removed])];
    result.trash_expires_at = before.trash_expires_at;
  }
  return result;
}

function newestFirst(a: Thread, b: Thread) {
  return Date.parse(b.last_message_at) - Date.parse(a.last_message_at);
}

// The same change may arrive optimistically and again through the socket.
// Count each thread once, irrespective of the number of cached views.
export function updateThreads(qc: QueryClient, change: ThreadChange, optimistic = false) {
  const { action, threadIds, thread } = change;
  const ids = new Set(threadIds);
  const workspace = getWorkspaceId();
  const before = new Map<string, Thread>();
  const pages = [
    ...qc.getQueriesData<ThreadListResponse>({ queryKey: queryKeys.threads.lists() }),
    ...qc.getQueriesData<ThreadListResponse>({ queryKey: queryKeys.search.all }),
  ];
  for (const [, page] of pages) {
    for (const row of page?.threads ?? []) {
      if (ids.has(row.id) && !before.has(row.id)) before.set(row.id, row);
    }
  }

  const rollback: (() => void)[] = [];
  const stale = new Set<QueryKey>();
  const cancel = (queryKey: QueryKey) => {
    if (qc.getQueryState(queryKey)?.fetchStatus === "fetching") {
      void qc.cancelQueries({ queryKey, exact: true });
    }
  };

  for (const id of ids) {
    const key = queryKeys.threads.detail(id);
    const detail = qc.getQueryData<Thread>(key);
    if (!detail) continue;
    if (!before.has(id)) before.set(id, detail);
    if (action === "delete") {
      if (!optimistic) qc.removeQueries({ queryKey: key });
      continue;
    }
    if (action === "mail" || action === "dismiss") continue;
    cancel(key);
    const next = patchThread(detail, change);
    qc.setQueryData(key, next);
    if (optimistic) rollback.push(() => {
      qc.setQueryData<Thread>(key, current => current && restoreThread(current, detail, next));
    });
  }

  const after = new Map<string, Thread>();
  for (const [id, row] of before) after.set(id, patchThread(row, change));
  if (thread && !before.has(thread.id)) after.set(thread.id, thread);
  const domains = new Set([...after.values()].map(row => row.domain_id));
  const deltas = new Map<string, number>();
  for (const [id, next] of after) {
    const old = before.get(id);
    if (!old && (action !== "mail" || next.message_count > 1)) continue;
    const delta = (action === "delete" ? 0 : unread(next)) - unread(old);
    if (delta) deltas.set(next.domain_id, (deltas.get(next.domain_id) ?? 0) + delta);
  }
  const countKey = queryKeys.domains.unreadCounts();
  if (deltas.size) {
    cancel(countKey);
    const adjust = (sign: number) => qc.setQueryData<UnreadCounts>(countKey, old => {
      if (!old) return;
      const counts = { ...old };
      for (const [domain, delta] of deltas) counts[domain] = Math.max(0, (counts[domain] ?? 0) + sign * delta);
      return counts;
    });
    adjust(1);
    if (optimistic) rollback.push(() => {
      if (workspace === getWorkspaceId()) adjust(-1);
      else void qc.invalidateQueries({queryKey: queryKeys.workspaces.list()});
    });
  }

  for (const [key, page] of pages) {
    const search = key[0] === "search";
    const domain = key[search ? 1 : 2] as string;
    const label = key[search ? 4 : 3] as string;
    if (!domains.has(domain)) continue;
    if (!page) {
      if (qc.getQueryState(key)?.fetchStatus === "fetching") stale.add(key);
      continue;
    }
    const belongs = (row: Thread) => !label || label === "failed" || threadBelongsInView(row, label);
    if (!search && key[4] !== 1 && action === "mail" && thread && belongs(thread)) {
      stale.add(key);
      continue;
    }
    const removed: Thread[] = [];
    const inserted = new Set<string>();
    const present = new Set<string>();
    let changed = false;
    const rows: Thread[] = [];
    for (const row of page.threads) {
      if (!ids.has(row.id)) {
        rows.push(row);
        continue;
      }
      present.add(row.id);
      const next = patchThread(row, change);
      if (action === "delete" || (action === "dismiss" && label === "failed") || !belongs(next)) {
        removed.push(row);
      } else {
        rows.push(next);
        changed ||= next !== row;
      }
    }
    if (!search && label !== "failed" && !["delete", "dismiss", "read", "unread", "mute", "unmute", "toggleMute"].includes(action)) {
      for (const [id, row] of after) {
        if (domain !== row.domain_id || present.has(id) || !belongs(row)) continue;
        const old = before.get(id);
        if (action !== "mail" && old && belongs(old)) continue;
        if (key[4] !== 1) {
          stale.add(key);
          break;
        }
        rows.push(row);
        inserted.add(id);
      }
    }
    if (!changed && !removed.length && !inserted.size) continue;
    if (inserted.size || action === "mail") rows.sort(newestFirst);
    const bumped = action === "mail" && thread && inserted.has(thread.id) && before.has(thread.id) && belongs(before.get(thread.id)!);
    const total = Math.max(0, page.total + inserted.size - Number(!!bumped) - removed.length);
    if (!search && rows.length > THREAD_LIMIT) rows.length = THREAD_LIMIT;
    if (removed.length && page.total > page.threads.length) {
      for (const [related] of pages) {
        if (related[0] === key[0] && related[1] === key[1] && related[2] === key[2]
          && related[search ? 4 : 3] === label) stale.add(related);
      }
    }
    cancel(key);
    const written = qc.setQueryData(key, { ...page, threads: rows, total });
    if (optimistic) rollback.push(() => {
      qc.setQueryData<ThreadListResponse>(key, current => {
        if (!current || current === written) return current ? page : undefined;
        const restored = current.threads.filter(row => !inserted.has(row.id)).map(row => {
          const old = before.get(row.id);
          return old ? restoreThread(row, old, after.get(row.id)!) : row;
        });
        for (const row of removed) {
          if (!restored.some(t => t.id === row.id)) restored.push(row);
        }
        if (removed.length) restored.sort(newestFirst);
        return { ...current, threads: restored, total: Math.max(0, current.total + page.total - total) };
      });
    });
  }

  const complete = () => {
    if (action === "delete" && optimistic) {
      for (const id of ids) qc.removeQueries({ queryKey: queryKeys.threads.detail(id) });
    }
    for (const queryKey of stale) void qc.invalidateQueries({queryKey, exact: true});
    const system = ["inbox", "sent", "archive", "starred", "trash", "muted"];
    const hasCounter = [...after.values()].some(row =>
      row.labels?.some(label => !system.includes(label) && !label.startsWith("alias:")));
    if (["dismiss", "spam", "move", "moved", "label", "unlabel", "trash", "delete"].includes(action)
      || (hasCounter && ["read", "unread", "mail"].includes(action))) {
      for (const domain of domains) void qc.invalidateQueries({queryKey: queryKeys.domains.labelCounts(domain)});
    }
    if (ids.size !== before.size && (action === "mail"
      ? (thread?.message_count ?? 0) > 1
      : !["star", "unstar", "mute", "unmute", "toggleMute", "dismiss"].includes(action))) {
      void qc.invalidateQueries({queryKey: countKey});
    }
  };
  if (!optimistic) complete();
  return {
    undoTarget: ids.size === 0 || [...ids].some(id => !before.has(id) || threadBelongsInView(before.get(id)!, "inbox")) ? "inbox" : "archive",
    rollback: () => rollback.forEach(restore => restore()),
    complete,
  };
}
