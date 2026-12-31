"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback, useId } from "react";
import Link from "next/link";
import { Building2, Check, ChevronsUpDown, Plus, Search, X } from "lucide-react";
import { cn, getDomainColor, getInitials } from "@/lib/utils";
import type { Workspace } from "@/lib/types";

export interface InboxSwitcherProps {
  workspaces: Workspace[];
  currentWorkspaceId: string;
  activeInboxId: string;
  activeDomain?: string;
  canCreateWorkspace: boolean;
  onSelect: (workspaceId: string, inboxId?: string) => void;
  onIntent?: (workspaceId: string, inboxId: string) => void;
  onAddInbox: () => void;
  className?: string;
}

type SwitcherOption =
  | {
      kind: "inbox";
      key: string;
      workspaceId: string;
      workspaceName: string;
      inboxId: string;
      domain: string;
      status: string;
      unread: number;
      isCurrent: boolean;
    }
  | {
      kind: "empty-workspace";
      key: string;
      workspaceId: string;
      workspaceName: string;
      isCurrent: boolean;
    };

interface SwitcherGroup {
  workspace: Workspace;
  options: { option: SwitcherOption; flatIndex: number }[];
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function isElementVisible(el: HTMLElement | null): boolean {
  if (!el || !el.isConnected) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  return el.offsetParent !== null || el.getClientRects().length > 0;
}

function findCurrentOptionIndex(
  workspaces: Workspace[],
  currentWorkspaceId: string,
  activeInboxId: string
): number {
  let index = 0;
  for (const ws of workspaces) {
    if (ws.inboxes.length === 0) {
      if (ws.id === currentWorkspaceId && !activeInboxId) {
        return index;
      }
      index += 1;
      continue;
    }
    for (const inbox of ws.inboxes) {
      if (ws.id === currentWorkspaceId && inbox.id === activeInboxId) {
        return index;
      }
      index += 1;
    }
  }
  return index > 0 ? 0 : -1;
}

export function InboxSwitcher({
  workspaces,
  currentWorkspaceId,
  activeInboxId,
  activeDomain,
  canCreateWorkspace,
  onSelect,
  onIntent,
  onAddInbox,
  className,
}: InboxSwitcherProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<(HTMLDivElement | null)[]>([]);
  const lastIntentKeyRef = useRef<string | null>(null);
  const onIntentRef = useRef(onIntent);
  onIntentRef.current = onIntent;

  const baseId = useId();
  const listboxId = `${baseId}-listbox`;

  const currentWorkspace = useMemo(
    () => workspaces.find((ws) => ws.id === currentWorkspaceId),
    [workspaces, currentWorkspaceId]
  );

  const currentInbox = useMemo(
    () => currentWorkspace?.inboxes.find((inbox) => inbox.id === activeInboxId),
    [currentWorkspace, activeInboxId]
  );

  const displayDomain = currentInbox?.domain || activeDomain || "";
  const activeStatus = currentInbox?.status;
  const activeDegraded = activeStatus === "disconnected" || activeStatus === "pending";

  const otherUnreadCount = useMemo(() => {
    let total = 0;
    for (const ws of workspaces) {
      for (const inbox of ws.inboxes) {
        if (ws.id === currentWorkspaceId && inbox.id === activeInboxId) continue;
        if (inbox.unread > 0) total += inbox.unread;
      }
    }
    return total;
  }, [workspaces, currentWorkspaceId, activeInboxId]);

  const { groups, flatOptions } = useMemo<{
    groups: SwitcherGroup[];
    flatOptions: SwitcherOption[];
  }>(() => {
    if (!open) return { groups: [], flatOptions: [] };

    const normalizedQuery = normalizeText(query);
    const tokens = normalizedQuery ? normalizedQuery.split(/\s+/) : [];

    const builtGroups: SwitcherGroup[] = [];
    const builtFlat: SwitcherOption[] = [];

    for (const ws of workspaces) {
      const wsNorm = normalizeText(ws.name);
      const groupOptions: { option: SwitcherOption; flatIndex: number }[] = [];

      if (ws.inboxes.length === 0) {
        const matches =
          tokens.length === 0 || tokens.every((token) => wsNorm.includes(token));
        if (matches) {
          const option: SwitcherOption = {
            kind: "empty-workspace",
            key: `empty:${ws.id}`,
            workspaceId: ws.id,
            workspaceName: ws.name,
            isCurrent: ws.id === currentWorkspaceId && !activeInboxId,
          };
          const flatIndex = builtFlat.length;
          builtFlat.push(option);
          groupOptions.push({ option, flatIndex });
        }
      } else {
        for (const inbox of ws.inboxes) {
          const combined = `${wsNorm} ${normalizeText(inbox.domain)}`;
          const matches =
            tokens.length === 0 || tokens.every((token) => combined.includes(token));
          if (!matches) continue;

          const option: SwitcherOption = {
            kind: "inbox",
            key: `${ws.id}:${inbox.id}`,
            workspaceId: ws.id,
            workspaceName: ws.name,
            inboxId: inbox.id,
            domain: inbox.domain,
            status: inbox.status,
            unread: inbox.unread,
            isCurrent: ws.id === currentWorkspaceId && inbox.id === activeInboxId,
          };
          const flatIndex = builtFlat.length;
          builtFlat.push(option);
          groupOptions.push({ option, flatIndex });
        }
      }

      if (groupOptions.length > 0) {
        builtGroups.push({ workspace: ws, options: groupOptions });
      }
    }

    return { groups: builtGroups, flatOptions: builtFlat };
  }, [open, workspaces, currentWorkspaceId, activeInboxId, query]);

  const clampedActiveIndex =
    flatOptions.length === 0
      ? -1
      : Math.min(Math.max(activeIndex, 0), flatOptions.length - 1);

  const activeOption =
    clampedActiveIndex >= 0 ? flatOptions[clampedActiveIndex] : undefined;
  const activeOptionId =
    clampedActiveIndex >= 0 ? `${baseId}-opt-${clampedActiveIndex}` : undefined;

  const openPopover = useCallback(() => {
    const initialIndex = findCurrentOptionIndex(
      workspaces,
      currentWorkspaceId,
      activeInboxId
    );
    lastIntentKeyRef.current = null;
    setQuery("");
    setActiveIndex(initialIndex);
    setOpen(true);
  }, [workspaces, currentWorkspaceId, activeInboxId]);

  const closePopover = useCallback((returnFocus: boolean) => {
    setOpen(false);
    setQuery("");
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const selectOption = useCallback(
    (option: SwitcherOption) => {
      closePopover(false);
      if (option.kind === "inbox") {
        if (option.isCurrent) return;
        onSelect(option.workspaceId, option.inboxId);
      } else {
        onSelect(option.workspaceId);
      }
    },
    [closePopover, onSelect]
  );

  // Listen for global "open-inbox-switcher" shortcut event on the visible instance only.
  const openPopoverRef = useRef(openPopover);
  openPopoverRef.current = openPopover;
  const openStateRef = useRef(open);
  openStateRef.current = open;

  useEffect(() => {
    const handleOpenEvent = () => {
      if (!isElementVisible(triggerRef.current)) return;
      if (openStateRef.current) {
        inputRef.current?.focus();
      } else {
        openPopoverRef.current();
      }
    };
    window.addEventListener("open-inbox-switcher", handleOpenEvent);
    return () => window.removeEventListener("open-inbox-switcher", handleOpenEvent);
  }, []);

  // Focus search input when opening.
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
  }, [open]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        closePopover(false);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [open, closePopover]);

  // Keep active option scrolled into view.
  useEffect(() => {
    if (!open || clampedActiveIndex < 0) return;
    optionRefs.current[clampedActiveIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [open, clampedActiveIndex, query]);

  // Prefetch on intent when a non-current inbox becomes the active option.
  useEffect(() => {
    if (!open || !onIntentRef.current) return;
    if (!activeOption || activeOption.kind !== "inbox") {
      lastIntentKeyRef.current = null;
      return;
    }
    const key = `${activeOption.workspaceId}:${activeOption.inboxId}`;
    if (activeOption.isCurrent) {
      lastIntentKeyRef.current = key;
      return;
    }
    if (lastIntentKeyRef.current === key) return;
    lastIntentKeyRef.current = key;
    onIntentRef.current(activeOption.workspaceId, activeOption.inboxId);
  }, [open, activeOption]);

  const handleTriggerClick = () => {
    if (open) {
      closePopover(false);
    } else {
      openPopover();
    }
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (
      event.key === "Enter" ||
      event.key === " " ||
      event.key === "ArrowDown" ||
      event.key === "ArrowUp"
    ) {
      event.preventDefault();
      if (!open) openPopover();
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      closePopover(true);
    }
  };

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const count = flatOptions.length;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (count > 0) {
        setActiveIndex((prev) => {
          const base = prev < 0 || prev >= count ? -1 : prev;
          return (base + 1) % count;
        });
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (count > 0) {
        setActiveIndex((prev) => {
          const base = prev < 0 || prev >= count ? 0 : prev;
          return (base - 1 + count) % count;
        });
      }
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      if (count > 0) setActiveIndex(0);
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      if (count > 0) setActiveIndex(count - 1);
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      if (activeOption) {
        selectOption(activeOption);
      }
      return;
    }
  };

  const handlePopoverKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopPropagation();
      event.nativeEvent.stopImmediatePropagation?.();
      closePopover(true);
      return;
    }

    // Tab walks to the footer actions; leaving the switcher closes it.
    if (event.key === "Tab") return;

    // Prevent single-key shortcuts inside the popover from leaking to document listeners.
    if (!event.metaKey && !event.ctrlKey && !event.altKey) {
      event.stopPropagation();
      event.nativeEvent.stopPropagation();
      event.nativeEvent.stopImmediatePropagation?.();
    }
  };

  const primaryLabel = displayDomain || currentWorkspace?.name || "Select inbox";
  const secondaryLabel = displayDomain ? currentWorkspace?.name : undefined;
  const triggerAriaLabel = secondaryLabel
    ? `${primaryLabel}, ${secondaryLabel}`
    : primaryLabel;

  optionRefs.current.length = flatOptions.length;

  return (
    <div
      ref={rootRef}
      className={cn("relative h-14 border-b shrink-0", className)}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (open && next && !event.currentTarget.contains(next)) closePopover(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={triggerAriaLabel}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
        className={cn(
          "group flex h-full w-full min-w-0 items-center gap-2 px-3 text-left transition-colors",
          "hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          open && "bg-accent/60"
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            {activeDegraded && (
              <span
                className={cn(
                  "h-2 w-2 shrink-0 rounded-full",
                  activeStatus === "disconnected" ? "bg-destructive" : "bg-amber-500"
                )}
                aria-hidden="true"
              />
            )}
            <span className="min-w-0 truncate text-[13.5px] font-semibold leading-tight text-foreground">
              {primaryLabel}
            </span>
          </span>
          {secondaryLabel && (
            <span className="mt-0.5 block truncate text-[11.5px] leading-tight text-muted-foreground">
              {secondaryLabel}
            </span>
          )}
        </span>

        <span className="flex shrink-0 items-center gap-1.5">
          {otherUnreadCount > 0 && (
            <span
              title={`${otherUnreadCount} unread in other inboxes`}
              aria-label={`${otherUnreadCount} unread in other inboxes`}
              className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums text-foreground"
            >
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500"
                aria-hidden="true"
              />
              {otherUnreadCount > 99 ? "99+" : otherUnreadCount}
            </span>
          )}
          <ChevronsUpDown
            className="h-3.5 w-3.5 text-muted-foreground transition-colors group-hover:text-foreground"
            aria-hidden="true"
          />
        </span>
      </button>

      {open && (
        <div
          onKeyDown={handlePopoverKeyDown}
          className={cn(
            "absolute left-2 right-2 md:right-auto md:w-[316px] top-full mt-1 z-50",
            "flex flex-col max-h-[min(460px,calc(100dvh-76px))]",
            "rounded-md border bg-popover text-popover-foreground shadow-lg"
          )}
        >
          <div className="flex h-9 shrink-0 items-center gap-2 border-b px-2.5">
            <Search
              className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={true}
              aria-controls={listboxId}
              aria-activedescendant={activeOptionId}
              aria-label="Filter workspaces and inboxes"
              placeholder="Search inboxes..."
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={handleInputKeyDown}
              className="h-full w-full min-w-0 bg-transparent text-[13px] text-popover-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            {query && (
              <button
                type="button"
                tabIndex={-1}
                aria-label="Clear search"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setQuery("");
                  setActiveIndex(0);
                  inputRef.current?.focus();
                }}
                className="rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div
            id={listboxId}
            role="listbox"
            aria-label="Workspaces and inboxes"
            className="min-h-0 flex-1 overflow-y-auto p-1"
          >
            {groups.length === 0 ? (
              <div className="px-2 py-5 text-center text-[13px] text-muted-foreground">
                {workspaces.length === 0 ? "No inboxes" : "No matches"}
              </div>
            ) : (
              groups.map((group, groupIdx) => {
                const groupLabelId = `${baseId}-group-${group.workspace.id}`;
                return (
                  <div
                    key={group.workspace.id}
                    role="group"
                    aria-labelledby={groupLabelId}
                    className={groupIdx > 0 ? "mt-1.5 border-t pt-1.5" : undefined}
                  >
                    <div
                      id={groupLabelId}
                      className="truncate px-2 py-1 text-[11px] font-medium text-muted-foreground"
                    >
                      {group.workspace.name}
                    </div>
                    <div className="space-y-0.5">
                      {group.options.map(({ option, flatIndex }) => {
                        const optionId = `${baseId}-opt-${flatIndex}`;
                        const isActive = flatIndex === clampedActiveIndex;

                        if (option.kind === "empty-workspace") {
                          return (
                            <div
                              key={option.key}
                              id={optionId}
                              ref={(el) => {
                                optionRefs.current[flatIndex] = el;
                              }}
                              role="option"
                              aria-selected={option.isCurrent}
                              data-active={isActive ? "true" : undefined}
                              onMouseDown={(event) => event.preventDefault()}
                              onMouseEnter={() => {
                                setActiveIndex((prev) =>
                                  prev === flatIndex ? prev : flatIndex
                                );
                              }}
                              onClick={() => selectOption(option)}
                              className={cn(
                                "flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] select-none transition-colors",
                                isActive
                                  ? "bg-accent text-accent-foreground"
                                  : "text-muted-foreground"
                              )}
                            >
                              <span
                                className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-dashed border-muted-foreground/40 text-muted-foreground"
                                aria-hidden="true"
                              >
                                <Plus className="h-3 w-3" />
                              </span>
                              <span className="min-w-0 flex-1 truncate">
                                Set up inbox
                              </span>
                              <span
                                className="flex w-3.5 shrink-0 items-center justify-end"
                                aria-hidden="true"
                              >
                                {option.isCurrent && (
                                  <Check className="h-3.5 w-3.5 text-foreground" />
                                )}
                              </span>
                            </div>
                          );
                        }

                        const degraded =
                          option.status === "disconnected" ||
                          option.status === "pending";
                        const statusText =
                          option.status === "disconnected"
                            ? "Disconnected"
                            : option.status === "pending"
                              ? "Pending"
                              : null;

                        return (
                          <div
                            key={option.key}
                            id={optionId}
                            ref={(el) => {
                              optionRefs.current[flatIndex] = el;
                            }}
                            role="option"
                            aria-selected={option.isCurrent}
                            data-active={isActive ? "true" : undefined}
                            title={
                              statusText
                                ? `${option.domain} (${statusText.toLowerCase()})`
                                : option.domain
                            }
                            onMouseDown={(event) => event.preventDefault()}
                            onMouseEnter={() => {
                              setActiveIndex((prev) =>
                                prev === flatIndex ? prev : flatIndex
                              );
                            }}
                            onClick={() => selectOption(option)}
                            className={cn(
                              "flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] select-none transition-colors",
                              isActive
                                ? "bg-accent text-accent-foreground"
                                : "text-popover-foreground"
                            )}
                          >
                            <span
                              className={cn(
                                "flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] font-semibold text-white",
                                getDomainColor(option.domain),
                                degraded && "opacity-50 saturate-50"
                              )}
                              aria-hidden="true"
                            >
                              {getInitials(option.domain)}
                            </span>
                            <span
                              className={cn(
                                "min-w-0 flex-1 truncate",
                                option.isCurrent || option.unread > 0
                                  ? "font-medium"
                                  : "font-normal",
                                option.status === "disconnected" &&
                                  "text-muted-foreground"
                              )}
                            >
                              {option.domain}
                            </span>
                            {statusText && (
                              <span
                                className={cn(
                                  "inline-flex shrink-0 items-center gap-1 text-[11px]",
                                  option.status === "disconnected"
                                    ? "text-destructive dark:text-red-400"
                                    : "text-amber-600 dark:text-amber-400"
                                )}
                              >
                                <span
                                  className={cn(
                                    "h-1.5 w-1.5 shrink-0 rounded-full",
                                    option.status === "disconnected"
                                      ? "bg-destructive"
                                      : "bg-amber-500"
                                  )}
                                  aria-hidden="true"
                                />
                                {statusText}
                              </span>
                            )}
                            {option.unread > 0 && (
                              <span
                                className={cn(
                                  "shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums",
                                  isActive
                                    ? "bg-background/80 text-foreground"
                                    : "bg-muted text-foreground"
                                )}
                              >
                                {option.unread > 99 ? "99+" : option.unread}
                              </span>
                            )}
                            <span
                              className="flex w-3.5 shrink-0 items-center justify-end"
                              aria-hidden="true"
                            >
                              {option.isCurrent && (
                                <Check className="h-3.5 w-3.5 text-foreground" />
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="shrink-0 space-y-0.5 border-t p-1">
            <button
              type="button"
              onClick={() => {
                closePopover(false);
                onAddInbox();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:outline-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">Add domain</span>
            </button>
            {canCreateWorkspace && (
              <Link
                href="/signup"
                onClick={() => closePopover(false)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:outline-none"
              >
                <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">Create workspace</span>
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
