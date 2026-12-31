"use client";

import { memo, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { cn, formatThreadTime } from "@/lib/utils";
import { Star, Archive, Trash2, Mail, MailOpen, BellOff, CheckCircle2 } from "lucide-react";
import { useDraggable } from "@dnd-kit/core";
import { hasLabel } from "@/lib/types";
import type { Thread, Label } from "@/lib/types";
import { extractSender, extractDisplayName, cleanSnippet, parseParticipants } from "@/lib/thread-helpers";

interface ThreadListProps {
  threads: Thread[];
  domainId: string;
  label: Label;
  selectedId?: string;
  selectedIds: Set<string>;
  focusedIndex: number;
  onToggleSelect: (id: string) => void;
  onSelectClick?: (id: string, index: number, shiftKey: boolean) => void;
  onToggleSelectAll?: () => void;
  onStar: (id: string) => void;
  onAction: (id: string, action: string) => void;
  onThreadClick?: (threadId: string) => void;
  resolveLabel?: (thread: Thread) => Label;
}

/** A drop of ink before the sender of unread mail. */
function UnreadMark() {
  return <span className="mr-2 inline-block h-2 w-2 shrink-0 self-center bg-ink align-middle" aria-hidden="true" />;
}

interface ThreadRowProps {
  thread: Thread;
  index: number;
  effectiveLabel: Label;
  showResolvedLabel: boolean;
  isSelected: boolean;
  isFocused: boolean;
  isActive: boolean;
  multiDragIds: string[] | null;
  onToggleSelect: (id: string) => void;
  onSelectClick?: (id: string, index: number, shiftKey: boolean) => void;
  onStar: (id: string) => void;
  onAction: (id: string, action: string) => void;
  onOpen: (threadId: string, effectiveLabel: Label) => void;
  compact: boolean;
}

const ThreadRow = memo(function ThreadRow({
  thread,
  index,
  effectiveLabel,
  showResolvedLabel,
  isSelected,
  isFocused,
  isActive,
  multiDragIds,
  onToggleSelect,
  onSelectClick,
  onStar,
  onAction,
  onOpen,
  compact,
}: ThreadRowProps) {
  const dragThreadIds = isSelected && multiDragIds ? multiDragIds : [thread.id];

  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: thread.id,
    data: { thread, threadIds: dragThreadIds },
  });

  const isUnread = thread.unread_count > 0;
  const participants = parseParticipants(thread.participant_emails);
  const displayName =
    effectiveLabel === "sent" && thread.original_to
      ? extractSender([thread.original_to])
      : thread.last_sender
        ? extractDisplayName(thread.last_sender)
        : extractSender(participants);

  const openThread = () => onOpen(thread.id, effectiveLabel);

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      role="listitem"
      tabIndex={0}
      onClick={openThread}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget) {
          e.preventDefault();
          openThread();
        }
      }}
      data-active={isActive || undefined}
      data-selected={isSelected || undefined}
      data-focused={(isFocused && !isActive && !isSelected) || undefined}
      className={cn(
        "mail-row group grid h-16 w-full cursor-pointer select-none grid-cols-[16px_18px_1fr_auto] items-center gap-2 overflow-hidden px-4 text-left focus-visible:-outline-offset-2",
        !compact && "md:h-11 md:grid-cols-[16px_18px_minmax(140px,220px)_1fr_104px]",
        isDragging && "opacity-50",
        !isUnread && "text-muted-foreground",
        !isActive && !isSelected && "hover:bg-plate"
      )}
    >
      {/* Checkbox — expanded click radius via label pseudo-element */}
      <label
        className="relative flex items-center justify-center cursor-pointer before:absolute before:inset-[-8px] before:content-['']"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <input
          type="checkbox"
          checked={isSelected}
          aria-label={`Select ${thread.subject || "conversation"}`}
          onClick={(e) =>
            onSelectClick
              ? onSelectClick(thread.id, index, e.shiftKey)
              : onToggleSelect(thread.id)
          }
          onChange={() => {}}
          className="h-4 w-4 cursor-pointer"
        />
      </label>

      {/* Star */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onStar(thread.id);
        }}
        onPointerDown={(e) => e.stopPropagation()}
        className="p-0.5 -m-0.5"
        aria-label={hasLabel(thread, "starred") ? "Unstar" : "Star"}
      >
        <Star
          className={cn(
            "h-4 w-4",
            hasLabel(thread, "starred")
              ? "text-ink-text fill-ink-text"
              : "text-input/60 hover:text-ink-text"
          )}
        />
      </button>

      {/* Mobile / compact: two-line layout */}
      <div className={cn("flex min-w-0 flex-col justify-center gap-1", !compact && "md:hidden")}>
        <div className="flex min-w-0 items-baseline">
          {isUnread && <UnreadMark />}
          <span className={cn("text-sm truncate", isUnread ? "font-bold text-foreground" : "font-normal")}>
            {effectiveLabel === "sent" && <span className="text-muted-foreground font-normal">To </span>}
            {displayName}
          </span>
          {thread.message_count > 1 && (
            <span className="text-xs text-muted-foreground ml-1 shrink-0">
              ({thread.message_count})
            </span>
          )}
        </div>
        <div className="text-xs truncate">
          {hasLabel(thread, "muted") && <BellOff className="inline h-3 w-3 text-muted-foreground/50 mr-1" />}
          <span className={isUnread ? "font-medium text-foreground" : "text-foreground/85"}>{thread.subject}</span>
          {thread.snippet && (
            <span className="text-muted-foreground">
              {"  "}{cleanSnippet(thread.snippet)}
            </span>
          )}
        </div>
      </div>

      {/* Desktop: Sender / Recipient */}
      <span
        className={cn(
          "hidden truncate text-[13px]",
          !compact && "md:inline",
          isUnread ? "font-bold text-foreground" : "font-normal"
        )}
      >
        {isUnread && <UnreadMark />}
        {effectiveLabel === "sent" && <span className="text-muted-foreground font-normal">To </span>}
        {displayName}
        {thread.message_count > 1 && (
          <span className="text-xs text-muted-foreground ml-1">
            ({thread.message_count})
          </span>
        )}
      </span>

      {/* Desktop: Subject — snippet */}
      <div className={cn("hidden min-w-0 truncate text-[13px]", !compact && "md:block")}>
        {hasLabel(thread, "muted") && <BellOff className="inline h-3 w-3 text-muted-foreground/50 mr-1" />}
        <span className={isUnread ? "font-bold text-foreground" : "text-foreground/85"}>{thread.subject}</span>
        {thread.snippet && (
          <span className="text-muted-foreground">
            {"  "}{cleanSnippet(thread.snippet)}
          </span>
        )}
      </div>

      {/* Time / Hover actions */}
      <div className="flex items-center justify-end">
        <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground md:group-hover:hidden">
          {showResolvedLabel && (
            <span className="mr-1.5 text-[11px] lowercase text-ink-text">
              {effectiveLabel}
            </span>
          )}
          {formatThreadTime(thread.last_message_at)}
        </span>

        <div className="hidden md:group-hover:flex items-center gap-1">
          {effectiveLabel === "failed" && (
            <button
              type="button"
              title="Dismiss"
              aria-label="Dismiss"
              onClick={(e) => {
                e.stopPropagation();
                onAction(thread.id, "dismiss");
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="p-1.5 text-muted-foreground hover:bg-line hover:text-foreground"
            >
              <CheckCircle2 className="h-4 w-4" />
            </button>
          )}
          {effectiveLabel !== "archive" && (
            <button
              type="button"
              title="Archive"
              aria-label="Archive"
              onClick={(e) => {
                e.stopPropagation();
                onAction(thread.id, "archive");
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="p-1.5 text-muted-foreground hover:bg-line hover:text-foreground"
            >
              <Archive className="h-4 w-4" />
            </button>
          )}
          {effectiveLabel !== "trash" && (
            <button
              type="button"
              title="Trash"
              aria-label="Trash"
              onClick={(e) => {
                e.stopPropagation();
                onAction(thread.id, "trash");
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="p-1.5 text-muted-foreground hover:bg-line hover:text-foreground"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            title={isUnread ? "Mark read" : "Mark unread"}
            aria-label={isUnread ? "Mark as read" : "Mark as unread"}
            onClick={(e) => {
              e.stopPropagation();
              onAction(thread.id, isUnread ? "read" : "unread");
            }}
            onPointerDown={(e) => e.stopPropagation()}
            className="p-1.5 text-muted-foreground hover:bg-line hover:text-foreground"
          >
            {isUnread ? (
              <MailOpen className="h-4 w-4" />
            ) : (
              <Mail className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
});

export const ThreadList = memo(function ThreadList({
  threads,
  domainId,
  label,
  selectedId,
  selectedIds,
  focusedIndex,
  onToggleSelect,
  onSelectClick,
  onStar,
  onAction,
  onThreadClick,
  resolveLabel,
}: ThreadListProps) {
  const router = useRouter();
  const handleOpen = useCallback(
    (threadId: string, effectiveLabel: Label) => {
      if (onThreadClick) {
        onThreadClick(threadId);
      } else {
        router.push(`/d/${domainId}/${encodeURIComponent(effectiveLabel)}/${threadId}`);
      }
    },
    [onThreadClick, router, domainId]
  );

  const multiDragIds = useMemo(
    () => (selectedIds.size > 1 ? Array.from(selectedIds) : null),
    [selectedIds]
  );

  if (threads.length === 0) {
    return null;
  }

  const compact = Boolean(selectedId);

  return (
    <div className="divide-y divide-line border-b" role="list" aria-label="Email threads">
      {threads.map((thread, index) => {
        const isSelected = selectedIds.has(thread.id);
        const effectiveLabel = resolveLabel ? resolveLabel(thread) : label;
        return (
          <ThreadRow
            key={thread.id}
            thread={thread}
            index={index}
            effectiveLabel={effectiveLabel}
            showResolvedLabel={Boolean(resolveLabel)}
            isSelected={isSelected}
            isFocused={index === focusedIndex}
            isActive={thread.id === selectedId}
            multiDragIds={isSelected ? multiDragIds : null}
            onToggleSelect={onToggleSelect}
            onSelectClick={onSelectClick}
            onStar={onStar}
            onAction={onAction}
            onOpen={handleOpen}
            compact={compact}
          />
        );
      })}
    </div>
  );
});
