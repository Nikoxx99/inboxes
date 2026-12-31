"use client";

import { memo, useState, useRef, useEffect } from "react";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Archive,
  Trash2,
  Mail,
  MailOpen,
  AlertTriangle,
  Inbox,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Tag,
  BellOff,
  FolderInput,
  Clock,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useDomains } from "@/contexts/domain-context";
import { hasLabel } from "@/lib/types";
import type { Label, Thread } from "@/lib/types";

interface ThreadToolbarProps {
  label: Label;
  title?: string;
  subtitle?: string;
  threads: Thread[];
  selectedIds: Set<string>;
  allSelected: boolean;
  someSelected: boolean;
  hasSelection: boolean;
  selectAllPages: boolean;
  onToggleSelectAll: () => void;
  onSelectIds: (ids: string[]) => void;
  onToggleSelectAllPages?: () => void;
  onBulkAction: (action: string) => void;
  onRefresh: () => void;
  onMarkAllRead?: () => void;
  onEmptyFolder?: () => void;
  onSnooze?: (until: string | null) => void;
  page: number;
  total: number;
  limit: number;
  onPageChange: (page: number) => void;
  loading?: boolean;
  isPending?: boolean;
}

interface CustomLabel {
  id: string;
  name: string;
}

type OpenMenu = "select" | "move" | "snooze" | "label" | null;

function snoozePresets(): { label: string; hint: string; until: Date }[] {
  const now = new Date();
  const fmtTime = (d: Date) =>
    d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const fmtDay = (d: Date) =>
    d.toLocaleDateString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" } as Intl.DateTimeFormatOptions);

  const laterToday = new Date(now.getTime() + 3 * 60 * 60 * 1000);

  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);

  const nextWeek = new Date(now);
  const daysUntilMonday = ((8 - nextWeek.getDay()) % 7) || 7;
  nextWeek.setDate(nextWeek.getDate() + daysUntilMonday);
  nextWeek.setHours(8, 0, 0, 0);

  return [
    { label: "Later today", hint: fmtTime(laterToday), until: laterToday },
    { label: "Tomorrow", hint: fmtTime(tomorrow), until: tomorrow },
    { label: "Next week", hint: fmtDay(nextWeek), until: nextWeek },
  ];
}

export const ThreadToolbar = memo(function ThreadToolbar({
  label,
  title,
  subtitle,
  threads,
  selectedIds,
  allSelected,
  someSelected,
  hasSelection,
  selectAllPages,
  onToggleSelectAll,
  onSelectIds,
  onToggleSelectAllPages,
  onBulkAction,
  onRefresh,
  onMarkAllRead,
  onEmptyFolder,
  onSnooze,
  page,
  total,
  limit,
  onPageChange,
  loading,
  isPending,
}: ThreadToolbarProps) {
  const { orgId } = useDomains();
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [customLabels, setCustomLabels] = useState<CustomLabel[]>([]);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);

  const toggleMenu = (menu: Exclude<OpenMenu, null>) => {
    setOpenMenu((prev) => (prev === menu ? null : menu));
  };

  useEffect(() => {
    setCustomLabels([]);
  }, [orgId]);

  useEffect(() => {
    if (!hasSelection && openMenu && openMenu !== "select") {
      setOpenMenu(null);
    }
  }, [hasSelection, openMenu]);

  useEffect(() => {
    if (!openMenu) return;
    function handleClick(e: MouseEvent) {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpenMenu(null);
      }
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu]);

  useEffect(() => {
    if (openMenu !== "label" && openMenu !== "move") return;
    let active = true;
    api
      .get<CustomLabel[]>("/api/labels")
      .then((data) => {
        if (active) setCustomLabels(data || []);
      })
      .catch(() => {
        if (active) toast.error("Failed to load labels");
      });
    return () => {
      active = false;
    };
  }, [openMenu, orgId]);

  useEffect(() => {
    function handleOpenMoveDialog() {
      if (isPending) return;
      if (!hasSelection) {
        toast.info("Select a conversation first (press x)", { id: "move-no-selection" });
        return;
      }
      setOpenMenu("move");
    }
    window.addEventListener("open-move-dialog", handleOpenMoveDialog);
    return () => window.removeEventListener("open-move-dialog", handleOpenMoveDialog);
  }, [hasSelection, isPending]);

  const start = total === 0 ? 0 : (page - 1) * limit + 1;
  const end = Math.min(page * limit, total);
  const totalPages = Math.ceil(total / limit);

  const canSelectAllPages = Boolean(onToggleSelectAllPages);
  const showSelectAllBanner = canSelectAllPages && allSelected && total > threads.length && !selectAllPages;
  const showSelectedAllBanner = canSelectAllPages && selectAllPages;

  return (
    <div ref={toolbarRef}>
      <div className="flex print:hidden items-center gap-1 sm:gap-2 h-11 px-3 sm:px-4 border-b shrink-0">
        {/* Select all checkbox + dropdown */}
        <div className="relative flex items-center shrink-0">
          <input
            type="checkbox"
            checked={allSelected}
            aria-label="Select all conversations"
            ref={(el) => {
              if (el) el.indeterminate = someSelected;
            }}
            onChange={onToggleSelectAll}
            className="h-4 w-4 cursor-pointer"
          />
          <button
            type="button"
            onClick={() => toggleMenu("select")}
            aria-label="Selection options"
            aria-expanded={openMenu === "select"}
            aria-haspopup="menu"
            className="ml-0.5 p-1 hover:bg-plate-2 text-muted-foreground hover:text-foreground"
          >
            <ChevronDown className="h-3 w-3" />
          </button>
          {openMenu === "select" && (
            <div role="menu" className="absolute top-full left-0 mt-1 z-50 edge bg-popover outline outline-1 outline-line py-1 min-w-[140px]">
              {[
                { label: "All", action: () => onSelectIds(threads.map((t) => t.id)) },
                { label: "None", action: () => onSelectIds([]) },
                { label: "Read", action: () => onSelectIds(threads.filter((t) => t.unread_count === 0).map((t) => t.id)) },
                { label: "Unread", action: () => onSelectIds(threads.filter((t) => t.unread_count > 0).map((t) => t.id)) },
                { label: "Starred", action: () => onSelectIds(threads.filter((t) => hasLabel(t, "starred")).map((t) => t.id)) },
                { label: "Unstarred", action: () => onSelectIds(threads.filter((t) => !hasLabel(t, "starred")).map((t) => t.id)) },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  onClick={() => { item.action(); setOpenMenu(null); }}
                  className="w-full text-left px-3 py-2 text-[13px] lowercase hover:bg-accent hover:text-accent-foreground"
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Refresh — hidden when selection active */}
        {!hasSelection && (
          <button
            type="button"
            title="Refresh"
            aria-label="Refresh"
            onClick={onRefresh}
            className="p-2 hover:bg-plate-2 text-muted-foreground hover:text-foreground shrink-0"
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </button>
        )}

        {/* Folder-wide actions — hidden when selection active */}
        {!hasSelection && onMarkAllRead && threads.length > 0 && (
          <button
            type="button"
            title="Mark all as read"
            aria-label="Mark all as read"
            onClick={onMarkAllRead}
            disabled={isPending}
            className="p-2 hover:bg-plate-2 text-muted-foreground hover:text-foreground disabled:opacity-50 shrink-0"
          >
            <MailOpen className="h-4 w-4" />
          </button>
        )}
        {!hasSelection && onEmptyFolder && threads.length > 0 && (
          <button
            type="button"
            onClick={() => setConfirmEmpty(true)}
            disabled={isPending}
            className="ml-1 text-xs lowercase text-destructive hover:underline disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {label === "trash" ? "Empty trash" : "Empty spam"}
          </button>
        )}

        {/* Bulk actions — visible when selection exists */}
        {hasSelection && (() => {
          const selected = threads.filter((t) => selectedIds.has(t.id));
          const hasUnread = selected.some((t) => t.unread_count > 0);
          const hasRead = selected.some((t) => t.unread_count === 0);
          const showArchive = label === "inbox" || label === "sent";
          const showMoveToInbox = label === "archive" || label === "trash" || label === "spam";
          const showSpam = label !== "sent" && label !== "spam";
          const showTrash = label !== "trash";
          const showDelete = label === "trash" || label === "spam";
          const btnClass =
            "p-1.5 sm:p-2 hover:bg-plate-2 text-muted-foreground hover:text-foreground disabled:opacity-50 disabled:pointer-events-none";

          return (
            <div className="flex items-center gap-0.5 ml-0.5 sm:ml-1">
              {label === "failed" && (
                <button
                  type="button"
                  title="Dismiss"
                  aria-label="Dismiss"
                  onClick={() => onBulkAction("dismiss")}
                  disabled={isPending}
                  className={btnClass}
                >
                  <CheckCircle2 className="h-4 w-4" />
                </button>
              )}
              {showArchive && (
                <button
                  type="button"
                  title="Archive"
                  aria-label="Archive"
                  onClick={() => onBulkAction("archive")}
                  disabled={isPending}
                  className={btnClass}
                >
                  <Archive className="h-4 w-4" />
                </button>
              )}
              {showMoveToInbox && (
                <button
                  type="button"
                  title="Move to Inbox"
                  aria-label="Move to Inbox"
                  onClick={() => onBulkAction("move:inbox")}
                  disabled={isPending}
                  className={btnClass}
                >
                  <Inbox className="h-4 w-4" />
                </button>
              )}
              {hasUnread && (
                <button
                  type="button"
                  title="Mark as read"
                  aria-label="Mark as read"
                  onClick={() => onBulkAction("read")}
                  disabled={isPending}
                  className={btnClass}
                >
                  <MailOpen className="h-4 w-4" />
                </button>
              )}
              {hasRead && (
                <button
                  type="button"
                  title="Mark as unread"
                  aria-label="Mark as unread"
                  onClick={() => onBulkAction("unread")}
                  disabled={isPending}
                  className={btnClass}
                >
                  <Mail className="h-4 w-4" />
                </button>
              )}
              {showSpam && (
                <button
                  type="button"
                  title="Report spam"
                  aria-label="Report spam"
                  onClick={() => onBulkAction("spam")}
                  disabled={isPending}
                  className={btnClass}
                >
                  <AlertTriangle className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                title={selected.every((t) => hasLabel(t, "muted")) ? "Unmute" : "Mute"}
                aria-label={selected.every((t) => hasLabel(t, "muted")) ? "Unmute" : "Mute"}
                onClick={() => {
                  const allMuted = selected.every((t) => hasLabel(t, "muted"));
                  onBulkAction(allMuted ? "unmute" : "mute");
                }}
                disabled={isPending}
                className={btnClass}
              >
                <BellOff className="h-4 w-4" />
              </button>

              {/* Move dropdown */}
              <div className="relative">
                <button
                  type="button"
                  title="Move to (v)"
                  aria-label="Move to"
                  aria-expanded={openMenu === "move"}
                  aria-haspopup="menu"
                  onClick={() => toggleMenu("move")}
                  disabled={isPending}
                  className={btnClass}
                >
                  <FolderInput className="h-4 w-4" />
                </button>
                {openMenu === "move" && (
                  <div role="menu" className="absolute top-full right-0 sm:left-0 sm:right-auto mt-1 z-50 edge bg-popover outline outline-1 outline-line py-1 min-w-[160px] max-w-[240px]">
                    {[
                      { key: "inbox", name: "Inbox" },
                      { key: "archive", name: "Archive" },
                      { key: "spam", name: "Spam" },
                      { key: "trash", name: "Trash" },
                    ]
                      .filter((f) => f.key !== label)
                      .map((f) => (
                        <button
                          key={f.key}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onBulkAction(`move:${f.key}`);
                            setOpenMenu(null);
                          }}
                          className="w-full text-left px-3 py-2 text-[13px] lowercase hover:bg-accent hover:text-accent-foreground"
                        >
                          {f.name}
                        </button>
                      ))}
                    {customLabels.length > 0 && <div className="my-1 border-t" />}
                    {customLabels.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onBulkAction(`move:${l.name}`);
                          setOpenMenu(null);
                        }}
                        className="w-full truncate text-left px-3 py-2 text-[13px] lowercase hover:bg-accent hover:text-accent-foreground"
                      >
                        {l.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Snooze dropdown */}
              {onSnooze && label !== "trash" && label !== "spam" && (
                <div className="relative">
                  <button
                    type="button"
                    title={label === "snoozed" ? "Snooze again or unsnooze" : "Snooze"}
                    aria-label={label === "snoozed" ? "Snooze again or unsnooze" : "Snooze"}
                    aria-expanded={openMenu === "snooze"}
                    aria-haspopup="menu"
                    onClick={() => toggleMenu("snooze")}
                    disabled={isPending}
                    className={btnClass}
                  >
                    <Clock className="h-4 w-4" />
                  </button>
                  {openMenu === "snooze" && (
                    <div role="menu" className="absolute top-full right-0 sm:left-0 sm:right-auto mt-1 z-50 edge bg-popover outline outline-1 outline-line py-1 min-w-[190px]">
                      {snoozePresets().map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onSnooze(p.until.toISOString());
                            setOpenMenu(null);
                          }}
                          className="w-full text-left px-3 py-2 text-[13px] lowercase hover:bg-accent hover:text-accent-foreground flex justify-between gap-3"
                        >
                          <span>{p.label}</span>
                          <span className="text-muted-foreground text-xs self-center">{p.hint}</span>
                        </button>
                      ))}
                      {label === "snoozed" && (
                        <>
                          <div className="my-1 border-t" />
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              onSnooze(null);
                              setOpenMenu(null);
                            }}
                            className="w-full text-left px-3 py-2 text-[13px] lowercase hover:bg-accent hover:text-accent-foreground"
                          >
                            Unsnooze
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Label dropdown */}
              <div className="relative">
                <button
                  type="button"
                  title="Label"
                  aria-label="Label"
                  aria-expanded={openMenu === "label"}
                  aria-haspopup="menu"
                  onClick={() => toggleMenu("label")}
                  disabled={isPending}
                  className={btnClass}
                >
                  <Tag className="h-4 w-4" />
                </button>
                {openMenu === "label" && (
                  <div role="menu" className="absolute top-full right-0 sm:left-0 sm:right-auto mt-1 z-50 edge bg-popover outline outline-1 outline-line py-1 min-w-[160px] max-w-[240px]">
                    {customLabels.length === 0 ? (
                      <div className="px-3 py-2 text-sm text-muted-foreground">No labels</div>
                    ) : (
                      customLabels.map((l) => {
                        const allHaveLabel = selected.every((t) => hasLabel(t, l.name));
                        return (
                          <button
                            key={l.id}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              onBulkAction(allHaveLabel ? `unlabel:${l.name}` : `label:${l.name}`);
                              setOpenMenu(null);
                            }}
                            className="w-full text-left px-3 py-2 text-[13px] lowercase hover:bg-accent hover:text-accent-foreground flex items-center gap-2"
                          >
                            <span className={cn("h-3 w-3 shrink-0 border flex items-center justify-center text-[10px]", allHaveLabel ? "border-ink bg-ink text-ink-letter" : "border-input")}>
                              {allHaveLabel && "✓"}
                            </span>
                            <span className="truncate">{l.name}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {showTrash && (
                <button
                  type="button"
                  title="Trash"
                  aria-label="Trash"
                  onClick={() => onBulkAction("trash")}
                  disabled={isPending}
                  className={btnClass}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
              {showDelete && (
                <button
                  type="button"
                  title="Delete permanently"
                  aria-label="Delete permanently"
                  onClick={() => setShowDeleteConfirm(true)}
                  disabled={isPending}
                  className="p-1.5 sm:p-2 hover:bg-plate-2 text-destructive hover:text-destructive disabled:opacity-50 disabled:pointer-events-none"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          );
        })()}

        <div className="flex-1" />

        {/* Label title — mobile only, centered */}
        {title && !hasSelection && (
          <span className="min-w-0 truncate text-sm md:hidden">
            <span className="title text-lg leading-tight">
              {title}
              {subtitle && (
                <span className="block font-sans text-xs normal-case tracking-normal text-muted-foreground">{subtitle}</span>
              )}
            </span>
          </span>
        )}

        <div className="flex-1" />

        {/* Pagination — hidden on very narrow screens when bulk actions fill the bar */}
        {total > 0 && (
          <div className={cn("flex shrink-0 items-center gap-1 text-xs tabular-nums text-muted-foreground", hasSelection && "hidden sm:flex")}>
            <span className="whitespace-nowrap">
              {start}–{end} of {total}
            </span>
            <button
              type="button"
              onClick={() => onPageChange(page - 1)}
              disabled={page <= 1}
              aria-label="Previous page"
              className="p-1.5 hover:bg-plate-2 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onPageChange(page + 1)}
              disabled={page >= totalPages}
              aria-label="Next page"
              className="p-1.5 hover:bg-plate-2 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
      {(showSelectAllBanner || showSelectedAllBanner) && (
        <div className="flex items-center justify-center gap-1 h-9 px-3 border-b bg-plate text-xs text-muted-foreground">
          {showSelectAllBanner && (
            <>
              All {threads.length} conversations on this page are selected.
              <button type="button" onClick={onToggleSelectAllPages} className="link font-medium">
                Select all {total} conversations
              </button>
            </>
          )}
          {showSelectedAllBanner && (
            <>
              All {total} conversations are selected.
              <button type="button" onClick={onToggleSelectAllPages} className="link font-medium">
                Clear selection
              </button>
            </>
          )}
        </div>
      )}
      {showDeleteConfirm && (
        <ConfirmDialog
          open={showDeleteConfirm}
          onOpenChange={setShowDeleteConfirm}
          title="Delete conversations"
          description="Permanently delete selected conversations? This cannot be undone."
          confirmLabel="Delete"
          destructive
          onConfirm={() => onBulkAction("delete")}
        />
      )}
      {confirmEmpty && (
        <ConfirmDialog
          open={confirmEmpty}
          onOpenChange={setConfirmEmpty}
          title={label === "trash" ? "Empty trash" : "Empty spam"}
          description={`Permanently delete all conversations in ${label}? This cannot be undone.`}
          confirmLabel="Delete all"
          destructive
          onConfirm={() => onEmptyFolder?.()}
        />
      )}
    </div>
  );
});
