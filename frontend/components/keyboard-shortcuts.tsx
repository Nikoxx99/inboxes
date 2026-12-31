"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useDomains } from "@/contexts/domain-context";
import { KeyboardShortcutsDialog } from "@/components/keyboard-shortcuts-dialog";
import type { Label, Thread } from "@/lib/types";

export interface ThreadListShortcutController {
  threads: Thread[];
  selectedIds: Set<string>;
  toggleSelect: (id: string) => void;
  handleBulkAction: (action: string) => void;
  handleRefresh: () => void;
  focusedIndex: number;
  setFocusedIndex: (index: number) => void;
  handleStar: (id: string) => void;
  handleAction: (id: string, action: string) => void;
  label: Label;
  domainId: string;
  onThreadClick?: (id: string) => void;
}

// ThreadListPage mounts inside <main> as a sibling of KeyboardShortcuts, so
// React context alone does not reach KeyboardShortcuts. Keeping the active
// controller in a ref-like slot lets shortcuts work without re-rendering layout.
let activeThreadListController: ThreadListShortcutController | null = null;

export function setThreadListShortcutController(
  controller: ThreadListShortcutController | null
) {
  activeThreadListController = controller;
}

interface KeyboardShortcutsProps {
  onCompose: () => void;
}

function isEditableTarget(target: HTMLElement | null): boolean {
  if (!target) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

function isInteractiveTarget(target: HTMLElement | null): boolean {
  if (!target) return false;
  return Boolean(
    target.closest?.(
      'button, a[href], [role="button"], [role="option"], [role="tab"], input, select, textarea'
    )
  );
}

function hasOpenModal(): boolean {
  return Boolean(
    document.querySelector('[role="dialog"], [role="alertdialog"]')
  );
}

export function KeyboardShortcuts({ onCompose }: KeyboardShortcutsProps) {
  const router = useRouter();
  const { orgId, domains, activeDomain, workspaces, openInbox } = useDomains();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  useEffect(() => {
    function handleOpen() { setShortcutsOpen(true); }
    window.addEventListener("open-shortcuts-dialog", handleOpen);
    return () => window.removeEventListener("open-shortcuts-dialog", handleOpen);
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (isEditableTarget(target)) return;

      // Do not fire background mail shortcuts while a modal dialog is open.
      if (hasOpenModal()) return;

      const isMeta = e.metaKey || e.ctrlKey;

      // Cmd+K or / — focus inline search
      if ((isMeta && e.key === "k") || (e.key === "/" && !isMeta)) {
        e.preventDefault();
        window.dispatchEvent(new Event("focus-search"));
        return;
      }

      // Cmd+N — compose
      if (isMeta && e.key === "n") {
        e.preventDefault();
        onCompose();
        return;
      }

      // Cmd+1-9 — switch domains
      if (isMeta && e.key >= "1" && e.key <= "9") {
        e.preventDefault();
        const idx = parseInt(e.key, 10) - 1;
        if (idx < domains.length) {
          openInbox(orgId, domains[idx].id);
        }
        return;
      }

      // Alt+Up/Down — previous or next inbox, across workspaces
      if (e.altKey && !isMeta && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        const inboxes = workspaces.flatMap((w) =>
          w.inboxes.map((inbox) => ({ workspaceId: w.id, id: inbox.id }))
        );
        if (inboxes.length < 2) return;
        e.preventDefault();
        const current = inboxes.findIndex((inbox) => inbox.id === activeDomain?.id);
        const step = e.key === "ArrowDown" ? 1 : -1;
        const nextIndex =
          current === -1
            ? step > 0
              ? 0
              : inboxes.length - 1
            : (current + step + inboxes.length) % inboxes.length;
        const next = inboxes[nextIndex];
        openInbox(next.workspaceId, next.id);
        return;
      }

      // w — open the inbox switcher
      if (e.key === "w" && !isMeta && !e.altKey) {
        e.preventDefault();
        window.dispatchEvent(new Event("open-inbox-switcher"));
        return;
      }

      // ? — open keyboard shortcuts dialog
      if (e.key === "?" && !isMeta) {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }

      const threadList = activeThreadListController;

      // Thread-list shortcuts (no modifier, only when a list is active)
      if (!isMeta && !e.altKey && threadList && activeDomain) {
        const {
          threads,
          selectedIds,
          toggleSelect,
          handleBulkAction,
          handleRefresh,
          focusedIndex,
          setFocusedIndex,
          handleStar,
          handleAction,
          label,
          domainId,
        } = threadList;

        switch (e.key) {
          case "j": {
            if (threads.length === 0) return;
            e.preventDefault();
            const next = Math.min(focusedIndex + 1, threads.length - 1);
            setFocusedIndex(next);
            return;
          }
          case "k": {
            if (threads.length === 0) return;
            e.preventDefault();
            const prev = Math.max(focusedIndex - 1, 0);
            setFocusedIndex(prev);
            return;
          }
          case "x": {
            if (focusedIndex >= 0 && focusedIndex < threads.length) {
              e.preventDefault();
              toggleSelect(threads[focusedIndex].id);
            }
            return;
          }
          case "Enter": {
            // Let buttons, links, and other controls handle their own Enter.
            if (isInteractiveTarget(target)) return;
            if (focusedIndex >= 0 && focusedIndex < threads.length) {
              e.preventDefault();
              const tid = threads[focusedIndex].id;
              if (threadList.onThreadClick) {
                threadList.onThreadClick(tid);
              } else {
                router.push(`/d/${domainId}/${label}/${tid}`);
              }
            }
            return;
          }
          case "o": {
            if (focusedIndex >= 0 && focusedIndex < threads.length) {
              e.preventDefault();
              const tid = threads[focusedIndex].id;
              if (threadList.onThreadClick) {
                threadList.onThreadClick(tid);
              } else {
                router.push(`/d/${domainId}/${label}/${tid}`);
              }
            }
            return;
          }
          case "e": {
            e.preventDefault();
            if (selectedIds.size > 0) {
              handleBulkAction("archive");
            } else if (focusedIndex >= 0 && focusedIndex < threads.length) {
              handleAction(threads[focusedIndex].id, "archive");
            }
            return;
          }
          case "#": {
            e.preventDefault();
            if (selectedIds.size > 0) {
              handleBulkAction("trash");
            } else if (focusedIndex >= 0 && focusedIndex < threads.length) {
              handleAction(threads[focusedIndex].id, "trash");
            }
            return;
          }
          case "s": {
            e.preventDefault();
            if (focusedIndex >= 0 && focusedIndex < threads.length) {
              handleStar(threads[focusedIndex].id);
            }
            return;
          }
          case "m": {
            e.preventDefault();
            if (selectedIds.size > 0) {
              const selectedThreads = threads.filter((t) => selectedIds.has(t.id));
              const allMuted = selectedThreads.every((t) => t.labels?.includes("muted"));
              handleBulkAction(allMuted ? "unmute" : "mute");
            } else if (focusedIndex >= 0 && focusedIndex < threads.length) {
              handleAction(threads[focusedIndex].id, "mute");
            }
            return;
          }
          case "v": {
            e.preventDefault();
            window.dispatchEvent(new CustomEvent("open-move-dialog"));
            return;
          }
          case "r": {
            e.preventDefault();
            handleRefresh();
            return;
          }
          case "I": {
            if (e.shiftKey) {
              e.preventDefault();
              if (selectedIds.size > 0) {
                handleBulkAction("read");
              } else if (focusedIndex >= 0 && focusedIndex < threads.length) {
                handleAction(threads[focusedIndex].id, "read");
              }
            }
            return;
          }
          case "U": {
            if (e.shiftKey) {
              e.preventDefault();
              if (selectedIds.size > 0) {
                handleBulkAction("unread");
              } else if (focusedIndex >= 0 && focusedIndex < threads.length) {
                handleAction(threads[focusedIndex].id, "unread");
              }
            }
            return;
          }
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [router, orgId, domains, activeDomain, workspaces, openInbox, onCompose]);

  return shortcutsOpen ? (
    <KeyboardShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
  ) : null;
}
