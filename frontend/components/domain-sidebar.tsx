"use client";

import { Fragment, useState, useEffect, useRef, useCallback } from "react";
import { toast } from "sonner";
import { usePathname, useRouter } from "next/navigation";
import { DndContext, closestCenter, PointerSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import type { DragEndEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy, horizontalListSortingStrategy, useSortable, arrayMove } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useDroppable } from "@dnd-kit/core";
import { useTheme } from "next-themes";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDomains } from "@/contexts/domain-context";
import { useAppConfig } from "@/contexts/app-config-context";
import { useNotifications } from "@/contexts/notification-context";
import { DomainIcon } from "@/components/domain-icon";
import { InboxSwitcher } from "@/components/inbox-switcher";
import { nextTheme, themeLabel, ThemeIcon } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";
import { queryKeys } from "@/lib/query-keys";
import type { Domain, Label } from "@/lib/types";
import {
  Inbox,
  Send,
  FileText,
  Archive,
  Star,
  Trash2,
  AlertTriangle,
  PenSquare,
  Settings,
  Plus,
  X,
  Sun,
  Moon,
  LogOut,
  Tag,
  WifiOff,
  Keyboard,
  Info,
  XCircle,
  Clock,
} from "lucide-react";
import { api } from "@/lib/api";

interface CustomLabel {
  id: string;
  name: string;
}

const LABELS: { key: Label; label: string; icon: React.ReactNode }[] = [
  { key: "inbox", label: "Inbox", icon: <Inbox className="h-4 w-4" /> },
  { key: "sent", label: "Sent", icon: <Send className="h-4 w-4" /> },
  { key: "failed", label: "Failed", icon: <XCircle className="h-4 w-4" /> },
  { key: "drafts", label: "Drafts", icon: <FileText className="h-4 w-4" /> },
  { key: "archive", label: "Archive", icon: <Archive className="h-4 w-4" /> },
  { key: "starred", label: "Starred", icon: <Star className="h-4 w-4" /> },
  { key: "snoozed", label: "Snoozed", icon: <Clock className="h-4 w-4" /> },
  { key: "spam", label: "Spam", icon: <AlertTriangle className="h-4 w-4" /> },
  { key: "trash", label: "Trash", icon: <Trash2 className="h-4 w-4" /> },
];

interface DomainSidebarProps {
  onCompose: () => void;
  onOpenSettings: (tab?: string) => void;
  onCloseSidebar?: () => void;
}

function DroppableLabelButton({
  labelKey,
  label,
  icon,
  isActive,
  count,
  droppable = true,
  onClick,
  onIntent,
}: {
  labelKey: string;
  label: string;
  icon: React.ReactNode;
  isActive: boolean;
  count: number;
  droppable?: boolean;
  onClick: () => void;
  onIntent: () => void;
}) {
  const { isOver, setNodeRef } = useDroppable({ id: labelKey, disabled: !droppable });

  return (
    <button
      ref={setNodeRef}
      onClick={onClick}
      onPointerEnter={onIntent}
      className={cn(
        "flex items-center gap-2.5 w-full rounded-md px-3 py-1.5 text-[13px] transition-colors",
        isActive
          ? "bg-accent/80 text-accent-foreground font-medium"
          : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
        isOver && "bg-primary/10 ring-2 ring-primary/30"
      )}
    >
      {icon}
      <span className="flex-1 text-left">{label}</span>
      {count > 0 && (
        <span className="text-xs bg-primary text-primary-foreground rounded-full px-1.5 py-0.5 min-w-[20px] text-center">
          {count}
        </span>
      )}
    </button>
  );
}

function OfflineBanner({ className }: { className?: string }) {
  const [showInfo, setShowInfo] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showInfo) return;
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setShowInfo(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [showInfo]);

  return (
    <div ref={ref} className={cn("relative mx-2 flex items-center gap-2 rounded-md bg-yellow-100 dark:bg-yellow-900/30 px-3 py-1.5 text-xs text-yellow-800 dark:text-yellow-300 shrink-0", className)}>
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span className="flex-1">Offline</span>
      <button
        onClick={() => setShowInfo((v) => !v)}
        className="h-4 w-4 rounded-full bg-yellow-300/60 dark:bg-yellow-700/60 flex items-center justify-center hover:bg-yellow-400/60 dark:hover:bg-yellow-600/60 transition-colors"
        aria-label="More info"
      >
        <Info className="h-3 w-3" />
      </button>
      {showInfo && (
        <div className="absolute bottom-full right-0 mb-1.5 w-56 rounded-md border bg-card p-2.5 text-xs text-card-foreground shadow-lg z-10">
          Connection to the server has been lost. If you&apos;re running locally, make sure the backend is still running.
        </div>
      )}
    </div>
  );
}

const restrictToYAxis: import("@dnd-kit/core").Modifier = ({ transform }) => ({
  ...transform,
  x: 0,
});

const restrictToXAxis: import("@dnd-kit/core").Modifier = ({ transform }) => ({
  ...transform,
  y: 0,
});

function SortableDomainIcon({
  id,
  domain,
  active,
  hasUnread,
  status,
  workspace,
  onClick,
  onIntent,
}: {
  id: string;
  domain: string;
  active: boolean;
  hasUnread: boolean;
  status?: string;
  /** Set when the inbox is outside the current workspace: it cannot be reordered. */
  workspace?: string;
  onClick: () => void;
  onIntent: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useSortable({
    id,
    transition: null,
    disabled: !!workspace,
  });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition: "none",
    opacity: isDragging ? 0.5 : undefined,
    zIndex: isDragging ? 10 : undefined,
  };

  return (
    <div ref={setNodeRef} style={style} {...(workspace ? {} : attributes)} {...listeners} onPointerEnter={onIntent}>
      <DomainIcon
        domain={domain}
        active={active}
        hasUnread={hasUnread}
        status={status}
        workspace={workspace}
        onClick={onClick}
      />
    </div>
  );
}

export function DomainSidebar({ onCompose, onOpenSettings, onCloseSidebar }: DomainSidebarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const { orgId, domains, activeDomain, unreadCounts, workspaces, openInbox, prefetchInbox } =
    useDomains();
  const { connected } = useNotifications();
  const { registrationEnabled } = useAppConfig();
  const qc = useQueryClient();

  const { data: labelCounts } = useQuery({
    queryKey: queryKeys.domains.labelCounts(activeDomain?.id ?? ""),
    queryFn: () =>
      api.get<{ drafts: number; spam: number; failed: number; snoozed: number; labels: Record<string, number> }>(
        `/api/threads/counts?domain_id=${activeDomain?.id}`
      ),
    enabled: !!activeDomain,
    staleTime: 30 * 1000,
  });

  const reorderSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  const mobileReorderSensors = useSensors(
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 5 } }),
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
  );

  const handleReorderDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;

      const oldIndex = domains.findIndex((d) => d.id === active.id);
      const newIndex = domains.findIndex((d) => d.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return;

      const reordered = arrayMove(domains, oldIndex, newIndex);

      // Optimistically update the cache
      qc.setQueryData<Domain[]>(queryKeys.domains.list(orgId), reordered);

      // Fire API call in background
      const order = reordered.map((d, i) => ({ id: d.id, order: i }));
      api.patch("/api/domains/reorder", { order }).catch(() => {
        toast.error("Failed to save domain order");
        qc.invalidateQueries({ queryKey: queryKeys.domains.list() });
      });
    },
    [domains, orgId, qc]
  );

  // Show disconnected banner only after 3s of disconnection
  const [showDisconnected, setShowDisconnected] = useState(false);
  const disconnectTimerRef = useRef<NodeJS.Timeout | null>(null);
  useEffect(() => {
    if (!connected) {
      disconnectTimerRef.current = setTimeout(() => setShowDisconnected(true), 3000);
    } else {
      if (disconnectTimerRef.current) clearTimeout(disconnectTimerRef.current);
      setShowDisconnected(false);
    }
    return () => { if (disconnectTimerRef.current) clearTimeout(disconnectTimerRef.current); };
  }, [connected]);

  const { data: labelData } = useQuery({
    queryKey: queryKeys.labels.list(orgId),
    queryFn: () => api.get<CustomLabel[]>("/api/labels", { workspaceId: orgId }),
    enabled: !!orgId,
  });
  const customLabels = labelData ?? [];

  // Extract label from path: /d/{domainId}/{label}/... → label is segments[3]
  const segments = pathname.split("/");
  const labelSegment = segments[3] || "inbox";
  const currentLabel = LABELS.some((f) => f.key === labelSegment) ? labelSegment : labelSegment;

  function handleOpenInbox(workspaceId: string, inboxId?: string) {
    openInbox(workspaceId, inboxId);
    onCloseSidebar?.();
  }

  function navigateToLabel(label: string) {
    if (!activeDomain) return;
    router.push(`/d/${activeDomain.id}/${label}`);
    onCloseSidebar?.();
  }

  function prefetchLabel(label: string) {
    if (activeDomain) router.prefetch(`/d/${activeDomain.id}/${label}`);
  }

  async function handleLogout() {
    try {
      await api.post("/api/auth/logout");
    } catch {
      // Ignore errors — redirect regardless
    }
    window.location.href = "/login";
  }

  // sent/drafts/starred/failed are views, not move destinations
  const DROP_TARGETS = new Set(["inbox", "archive", "spam", "trash"]);

  const labelList = LABELS.map((f) => {
    const isActive = currentLabel === f.key;
    let count = 0;
    if (activeDomain) {
      if (f.key === "inbox") count = unreadCounts[activeDomain.id] || 0;
      else if (f.key === "drafts") count = labelCounts?.drafts || 0;
      else if (f.key === "spam") count = labelCounts?.spam || 0;
      else if (f.key === "failed") count = labelCounts?.failed || 0;
      else if (f.key === "snoozed") count = labelCounts?.snoozed || 0;
    }

    return (
      <DroppableLabelButton
        key={f.key}
        labelKey={f.key}
        label={f.label}
        icon={f.icon}
        isActive={isActive}
        count={count}
        droppable={DROP_TARGETS.has(f.key)}
        onClick={() => navigateToLabel(f.key)}
        onIntent={() => prefetchLabel(f.key)}
      />
    );
  });

  // Until the workspaces load, the strip shows the inboxes of the current one.
  const stripGroups =
    workspaces.length > 0
      ? workspaces.filter((w) => w.inboxes.length > 0)
      : [{
          id: orgId,
          name: "",
          inboxes: domains.map((d) => ({ id: d.id, domain: d.domain, status: d.status, unread: unreadCounts[d.id] || 0 })),
        }];

  // Icon strip with every inbox of every workspace. Each one keeps its place
  // when the current workspace changes.
  const renderStrip = (orientation: "vertical" | "horizontal") => {
    const vertical = orientation === "vertical";
    return stripGroups.map((workspace, index) => (
      <Fragment key={workspace.id}>
        {index > 0 && (
          <div className={cn("bg-border shrink-0", vertical ? "w-8 h-px my-1" : "h-8 w-px")} />
        )}
        <DndContext
          sensors={vertical ? reorderSensors : mobileReorderSensors}
          collisionDetection={closestCenter}
          modifiers={[vertical ? restrictToYAxis : restrictToXAxis]}
          onDragEnd={handleReorderDragEnd}
        >
          <SortableContext
            items={workspace.inboxes.map((inbox) => inbox.id)}
            strategy={vertical ? verticalListSortingStrategy : horizontalListSortingStrategy}
          >
            {workspace.inboxes.map((inbox) => (
              <SortableDomainIcon
                key={inbox.id}
                id={inbox.id}
                domain={inbox.domain}
                active={activeDomain?.id === inbox.id}
                hasUnread={inbox.unread > 0}
                status={inbox.status}
                workspace={workspace.id === orgId ? undefined : workspace.name}
                onClick={() => handleOpenInbox(workspace.id, inbox.id)}
                onIntent={() => prefetchInbox(workspace.id, inbox.id)}
              />
            ))}
          </SortableContext>
        </DndContext>
      </Fragment>
    ));
  };

  const renderSwitcher = (className?: string) => (
    <InboxSwitcher
      workspaces={workspaces}
      currentWorkspaceId={orgId}
      activeInboxId={activeDomain?.id ?? ""}
      activeDomain={activeDomain?.domain}
      canCreateWorkspace={registrationEnabled}
      onSelect={handleOpenInbox}
      onIntent={prefetchInbox}
      onAddInbox={() => onOpenSettings("domains")}
      className={className}
    />
  );

  return (
    <>
      {/* ── Mobile layout ── */}
      <div className="flex flex-col h-full w-[85vw] max-w-[320px] bg-background md:hidden">
        <div className="flex items-stretch border-b shrink-0">
          {renderSwitcher("flex-1 min-w-0 border-b-0")}
          <button
            onClick={onCloseSidebar}
            className="px-3 hover:bg-muted"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Inbox icons — horizontal scroll with drag-to-reorder */}
        <div className="flex items-center gap-2 px-4 py-3 border-b overflow-x-auto scrollbar-hide shrink-0">
          {renderStrip("horizontal")}
          <button
            onClick={() => onOpenSettings("domains")}
            className="flex items-center justify-center h-10 w-10 rounded-full bg-muted text-muted-foreground hover:bg-green-500 hover:text-white transition-colors shrink-0"
            title="Add domain"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {/* Compose */}
        <div className="p-3 shrink-0">
          <button
            onClick={() => { onCompose(); onCloseSidebar?.(); }}
            className="flex items-center gap-2 w-full rounded-md bg-primary text-primary-foreground px-3 py-2.5 text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            <PenSquare className="h-4 w-4" />
            Compose
          </button>
        </div>

        {/* Folders */}
        <nav className="flex-1 px-2 space-y-px overflow-y-auto scrollbar-hide">
          {labelList}
          {customLabels.length > 0 && (
            <>
              <div className="h-px bg-border my-2" />
              {customLabels.map((l) => (
                <DroppableLabelButton
                  key={`label-${l.name}`}
                  labelKey={l.name}
                  label={l.name}
                  icon={<Tag className="h-4 w-4" />}
                  isActive={currentLabel === l.name}
                  count={labelCounts?.labels?.[l.name] || 0}
                  onClick={() => navigateToLabel(l.name)}
                  onIntent={() => prefetchLabel(l.name)}
                />
              ))}
            </>
          )}
        </nav>

        {/* Disconnected banner */}
        {showDisconnected && <OfflineBanner className="mb-1" />}

        {/* Theme toggle + Settings + Logout */}
        <div className="border-t p-2 shrink-0 space-y-px">
          <button
            onClick={() => setTheme(nextTheme(theme))}
            className="flex items-center gap-3 w-full rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:bg-accent/50 hover:text-foreground transition-colors"
          >
            <ThemeIcon theme={theme} className="h-4 w-4" />
            {themeLabel(theme)}
          </button>
          <button
            onClick={() => { window.dispatchEvent(new CustomEvent("open-shortcuts-dialog")); onCloseSidebar?.(); }}
            className="flex items-center gap-3 w-full rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:bg-accent/50 hover:text-foreground transition-colors"
          >
            <Keyboard className="h-4 w-4" />
            Keyboard shortcuts
          </button>
          <button
            onClick={() => onOpenSettings()}
            className="flex items-center gap-3 w-full rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:bg-accent/50 hover:text-foreground transition-colors"
          >
            <Settings className="h-4 w-4" />
            Settings
          </button>
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 w-full rounded-md px-3 py-2.5 text-sm text-muted-foreground hover:bg-accent/50 hover:text-destructive transition-colors"
          >
            <LogOut className="h-4 w-4" />
            Log out
          </button>
        </div>
      </div>

      {/* ── Desktop layout ── */}
      <div className="hidden md:flex h-screen">
        {/* Left strip: inbox icons */}
        <div className="flex flex-col items-center w-[72px] bg-muted/50 py-3 gap-2 border-r overflow-y-auto scrollbar-hide overflow-x-hidden">
          {renderStrip("vertical")}

          {/* Separator */}
          <div className="w-8 h-px bg-border my-1" />

          {/* Add domain */}
          <button
            onClick={() => onOpenSettings("domains")}
            className="flex items-center justify-center h-12 w-12 rounded-[24px] hover:rounded-2xl bg-muted text-muted-foreground hover:bg-green-500 hover:text-white transition-all duration-200"
            title="Add domain"
          >
            <Plus className="h-5 w-5" />
          </button>
        </div>

        {/* Right panel: label navigation */}
        <div className="flex flex-col w-[240px] bg-background border-r">
          {renderSwitcher()}

          {/* Compose button */}
          <div className="p-3">
            <button
              onClick={onCompose}
              className="flex items-center gap-2 w-full rounded-md bg-primary text-primary-foreground px-3 py-1.5 text-sm font-medium hover:bg-primary/90 transition-colors"
            >
              <PenSquare className="h-4 w-4" />
              Compose
            </button>
          </div>

          {/* Label list */}
          <nav className="flex-1 px-2 space-y-px overflow-y-auto scrollbar-hide">
            {labelList}
            {customLabels.length > 0 && (
              <>
                <div className="h-px bg-border my-2" />
                {customLabels.map((l) => (
                  <DroppableLabelButton
                    key={`label-${l.name}`}
                    labelKey={l.name}
                    label={l.name}
                    icon={<Tag className="h-4 w-4" />}
                    isActive={currentLabel === l.name}
                    count={labelCounts?.labels?.[l.name] || 0}
                    onClick={() => navigateToLabel(l.name)}
                    onIntent={() => prefetchLabel(l.name)}
                  />
                ))}
              </>
            )}
          </nav>
          {showDisconnected && <OfflineBanner className="mb-2" />}
        </div>
      </div>
    </>
  );
}
