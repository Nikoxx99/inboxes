"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useEmailWindow } from "@/contexts/email-window-context";
import { EmptyState } from "@/components/empty-state";
import { Spinner } from "@/components/ui/spinner";
import { CalendarClock, FileText, Trash2 } from "lucide-react";
import { formatRelativeTime } from "@/lib/utils";
import { cn } from "@/lib/utils";
import type { Draft } from "@/lib/types";

export default function DraftsPage() {
  const params = useParams();
  const domainId = params.domainId as string;
  const { openDraft, currentDraftId, closeCompose } = useEmailWindow();
  const qc = useQueryClient();
  const [focusedIndex, setFocusedIndex] = useState(-1);

  const { data, isLoading } = useQuery({
    queryKey: ["drafts", domainId],
    queryFn: () =>
      api.get<{ drafts: Draft[] }>(`/api/drafts?domain_id=${domainId}`),
  });

  const drafts = data?.drafts ?? [];

  // Reset focus when drafts change
  useEffect(() => {
    setFocusedIndex(-1);
  }, [domainId]);

  const handleDelete = useCallback(
    async (draftId: string, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      if (currentDraftId === draftId) {
        closeCompose();
      }
      // Optimistically remove from list immediately
      qc.setQueryData<{ drafts: Draft[] }>(["drafts", domainId], (old) =>
        old ? { drafts: old.drafts.filter((d) => d.id !== draftId) } : old
      );
      try {
        await api.delete(`/api/drafts/${draftId}`);
      } catch {
        // 404 = already deleted (e.g. discarded from compose window) — ignore
      }
      // The sidebar Drafts badge comes from the label counts — refresh it.
      qc.invalidateQueries({ queryKey: ["domains", "unreadCounts"] });
    },
    [currentDraftId, closeCompose, qc, domainId]
  );

  const handleCancelSchedule = useCallback(
    async (draftId: string, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      try {
        await api.post(`/api/drafts/${draftId}/cancel-schedule`);
        toast.success("Schedule cancelled — the draft stays editable");
        qc.invalidateQueries({ queryKey: ["drafts", domainId] });
      } catch {
        toast.error("Too late to cancel — the email already left");
        qc.invalidateQueries({ queryKey: ["drafts", domainId] });
      }
    },
    [qc, domainId]
  );

  // Keyboard navigation for drafts
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) return;
      if (e.metaKey || e.ctrlKey) return;

      switch (e.key) {
        case "j":
          e.preventDefault();
          setFocusedIndex((prev) => Math.min(prev + 1, drafts.length - 1));
          break;
        case "k":
          e.preventDefault();
          setFocusedIndex((prev) => Math.max(prev - 1, 0));
          break;
        case "Enter":
          e.preventDefault();
          if (focusedIndex >= 0 && focusedIndex < drafts.length) {
            openDraft(drafts[focusedIndex]);
          }
          break;
        case "#":
          e.preventDefault();
          if (focusedIndex >= 0 && focusedIndex < drafts.length) {
            handleDelete(drafts[focusedIndex].id);
          }
          break;
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [drafts, focusedIndex, openDraft, handleDelete]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="flex h-14 shrink-0 items-center border-b pl-14 pr-4 md:pl-4">
        <h1 className="title text-xl">Drafts</h1>
      </div>
      <div className="flex-1 overflow-y-auto">
        {drafts.length === 0 ? (
          <EmptyState>No drafts</EmptyState>
        ) : (
          <div className="divide-y divide-line border-b">
            {drafts.map((draft, i) => (
              <div
                key={draft.id}
                role="button"
                tabIndex={0}
                onClick={() => openDraft(draft)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') openDraft(draft); }}
                data-focused={i === focusedIndex || undefined}
                className="mail-row flex min-h-16 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left hover:bg-plate focus-visible:-outline-offset-2"
              >
                <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="max-w-full truncate text-sm font-bold">
                      {draft.subject || "(no subject)"}
                    </span>
                    {draft.scheduled_send_at && (
                      <span className="inline-flex items-center gap-1 bg-plate-2 px-2 py-0.5 text-[11px] lowercase shrink-0">
                        <CalendarClock className="h-3 w-3" />
                        {new Date(draft.scheduled_send_at).toLocaleString(undefined, {
                          weekday: "short",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    To: {(draft.to_addresses || []).join(", ") || "(no recipients)"}
                  </p>
                </div>
                <span className={cn("shrink-0 text-xs text-muted-foreground", draft.scheduled_send_at && "hidden sm:inline")}>
                  {formatRelativeTime(draft.updated_at)}
                </span>
                {draft.scheduled_send_at && (
                  <button
                    onClick={(e) => handleCancelSchedule(draft.id, e)}
                    className="text-xs lowercase text-muted-foreground hover:text-foreground underline underline-offset-2 shrink-0"
                    title="Cancel the scheduled send"
                  >
                    Cancel schedule
                  </button>
                )}
                <button
                  onClick={(e) => handleDelete(draft.id, e)}
                  className="p-2 hover:bg-line text-muted-foreground hover:text-destructive shrink-0"
                  title="Delete draft"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
