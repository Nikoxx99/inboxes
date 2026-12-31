"use client";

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
  onToggleSelectAll: () => void;
  onStar: (id: string) => void;
  onAction: (id: string, action: string) => void;
  onThreadClick?: (threadId: string) => void;
  resolveLabel?: (thread: Thread) => Label;
}

/** A drop of ink before the sender of unread mail. */
function UnreadMark() {
  return <span className="mr-2 inline-block h-2 w-2 shrink-0 self-center bg-ink align-middle" aria-hidden="true" />;
}

function ThreadRow({
  thread,
  index,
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
  compact,
}: {
  thread: Thread;
  index: number;
  domainId: string;
  label: Label;
  selectedId?: string;
  selectedIds: Set<string>;
  focusedIndex: number;
  onToggleSelect: (id: string) => void;
  onSelectClick?: (id: string, index: number, shiftKey: boolean) => void;
  onStar: (id: string) => void;
  onAction: (id: string, action: string) => void;
  onThreadClick?: (threadId: string) => void;
  resolveLabel?: (thread: Thread) => Label;
  compact: boolean;
}) {
  const router = useRouter();
  const effectiveLabel = resolveLabel ? resolveLabel(thread) : label;
  // Include all selected thread IDs in drag data for multi-thread drag
  const dragThreadIds = selectedIds.has(thread.id) && selectedIds.size > 1
    ? Array.from(selectedIds)
    : [thread.id];

  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: thread.id,
    data: { thread, threadIds: dragThreadIds },
  });

  const isSelected = selectedIds.has(thread.id);
  const isFocused = index === focusedIndex;
  const isActive = thread.id === selectedId;
  const isUnread = thread.unread_count > 0;
  const participants = parseParticipants(thread.participant_emails);
  const displayName =
    effectiveLabel === "sent" && thread.original_to
      ? extractSender([thread.original_to])
      : thread.last_sender
        ? extractDisplayName(thread.last_sender)
        : extractSender(participants);

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      role="listitem"
      tabIndex={0}
      onClick={() => onThreadClick ? onThreadClick(thread.id) : router.push(`/d/${domainId}/${effectiveLabel}/${thread.id}`)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          onThreadClick ? onThreadClick(thread.id) : router.push(`/d/${domainId}/${label}/${thread.id}`);
        }
      }}
      data-active={isActive || undefined}
      data-selected={isSelected || undefined}
      data-focused={(isFocused && !isActive && !isSelected) || undefined}
      className={cn(
        "mail-row group grid h-16 w-full cursor-pointer select-none grid-cols-[16px_18px_1fr_auto] items-center gap-2 overflow-hidden px-4 text-left focus-visible:-outline-offset-2",
        // Columns across the full page, two lines beside an open thread.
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

      {/* Mobile: two-line layout */}
      <div className={cn("flex min-w-0 flex-col justify-center gap-1", !compact && "md:hidden")}>
        <div className="flex min-w-0 items-baseline">
          {isUnread && <UnreadMark />}
          <span className={cn("text-sm truncate", isUnread ? "font-bold text-foreground" : "font-normal")}>
            {label === "sent" && <span className="text-muted-foreground font-normal">To </span>}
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
        {label === "sent" && <span className="text-muted-foreground font-normal">To </span>}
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
        {/* Time — always visible on mobile, hidden on desktop hover */}
        <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground md:group-hover:hidden">
          {resolveLabel && (
            <span className="mr-1.5 text-[11px] lowercase text-ink-text">
              {effectiveLabel}
            </span>
          )}
          {formatThreadTime(thread.last_message_at)}
        </span>

        {/* Actions — desktop hover only */}
        <div className="hidden md:group-hover:flex items-center gap-1">
          {effectiveLabel === "failed" && (
            <button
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
}

export function ThreadList({
  threads,
  domainId,
  label,
  selectedId,
  selectedIds,
  focusedIndex,
  onToggleSelect,
  onSelectClick,
  onToggleSelectAll,
  onStar,
  onAction,
  onThreadClick,
  resolveLabel,
}: ThreadListProps) {
  if (threads.length === 0) {
    return null;
  }

  return (
    <div className="divide-y divide-line border-b" role="list" aria-label="Email threads">
      {threads.map((thread, index) => (
        <ThreadRow
          key={thread.id}
          thread={thread}
          index={index}
          domainId={domainId}
          label={label}
          selectedId={selectedId}
          selectedIds={selectedIds}
          focusedIndex={focusedIndex}
          onToggleSelect={onToggleSelect}
          onSelectClick={onSelectClick}
          onStar={onStar}
          onAction={onAction}
          onThreadClick={onThreadClick}
          resolveLabel={resolveLabel}
          compact={!!selectedId}
        />
      ))}
    </div>
  );
}
