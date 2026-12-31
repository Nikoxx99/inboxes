"use client";

import { Suspense, lazy, useEffect, useRef, useState, useCallback } from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragEndEvent,
} from "@dnd-kit/core";
import { useDomains } from "@/contexts/domain-context";
import { EmailWindowProvider, useEmailWindow } from "@/contexts/email-window-context";
import { useThreadAction, useBulkAction } from "@/hooks/use-threads";
import { api } from "@/lib/api";
import { DomainSidebar } from "@/components/domain-sidebar";
import type { Tab as SettingsTab } from "@/components/settings-modal";
import { NotificationListener } from "@/components/notification-listener";
import { NotificationBell } from "@/components/notification-bell";
import { KeyboardShortcuts } from "@/components/keyboard-shortcuts";
import { DragPreview } from "@/components/drag-preview";
import { Spinner } from "@/components/ui/spinner";
import { useBroadcastSync } from "@/hooks/use-broadcast-sync";
import { useTheme } from "next-themes";
import { Menu, Settings, Keyboard, LogOut } from "lucide-react";
import { nextTheme, themeLabel, ThemeIcon } from "@/components/theme-toggle";
import type { Thread } from "@/lib/types";

const loadSettingsModal = () => import("@/components/settings-modal");
const SettingsModal = lazy(() =>
  loadSettingsModal().then((m) => ({ default: m.SettingsModal }))
);

const loadComposeWindow = () => import("@/components/floating-compose-window");
const FloatingComposeWindow = lazy(() =>
  loadComposeWindow().then((m) => ({ default: m.FloatingComposeWindow }))
);

function DomainLayoutInner({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const domainId = params.domainId as string;
  const {
    orgId,
    domains,
    workspaces,
    workspacesLoading,
    activateWorkspace,
    setActiveDomainId,
    loading: domainsLoading,
  } = useDomains();
  // Always show loading on first render (both SSR and client) to avoid hydration mismatch.
  // useEffect fires client-only after hydration, switching to the real loading state.
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const loading = !mounted || domainsLoading;
  const { composeState, openCompose } = useEmailWindow();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | undefined>(undefined);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dragged, setDragged] = useState<{ thread: Thread; count: number } | null>(null);
  const [billingSuccess, setBillingSuccess] = useState(false);
  const loggingOutRef = useRef(false);
  const { theme, setTheme } = useTheme();
  useBroadcastSync();

  async function handleLogout() {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    try { await api.post("/api/auth/logout"); } catch { /* redirect regardless */ }
    window.location.href = "/login";
  }

  // Handle Stripe checkout success redirect. Keep the timer in a separate
  // effect so router.replace updating searchParams does not cancel it.
  useEffect(() => {
    if (searchParams.get("billing") === "success") {
      setBillingSuccess(true);
      router.replace(`/d/${domainId}/inbox`);
    }
  }, [searchParams, domainId, router]);

  useEffect(() => {
    if (!billingSuccess) return;
    const timer = setTimeout(() => setBillingSuccess(false), 5000);
    return () => clearTimeout(timer);
  }, [billingSuccess]);

  useEffect(() => {
    if (!sidebarOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        setSidebarOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [sidebarOpen]);

  const mouseSensor = useSensor(MouseSensor, {
    activationConstraint: { distance: 8 },
  });
  const touchSensor = useSensor(TouchSensor, {
    activationConstraint: { delay: 250, tolerance: 5 },
  });
  const sensors = useSensors(mouseSensor, touchSensor);

  useEffect(() => {
    setActiveDomainId(domainId);
  }, [domainId, setActiveDomainId]);

  // Back, Forward and shared links can point at an inbox of another workspace.
  // The URL wins: the tab follows it once per navigation, so a switch that is
  // still on its way to a new URL is left alone.
  const settledDomainRef = useRef<string | null>(null);
  const inCurrentWorkspace = domains.some((d) => d.id === domainId);
  const ownerId = inCurrentWorkspace
    ? orgId
    : workspaces.find((w) => w.inboxes.some((i) => i.id === domainId))?.id;
  useEffect(() => {
    if (domainsLoading || !ownerId || settledDomainRef.current === domainId) return;
    settledDomainRef.current = domainId;
    if (ownerId !== orgId) activateWorkspace(ownerId);
  }, [domainsLoading, ownerId, domainId, orgId, activateWorkspace]);
  const resolvingWorkspace =
    settledDomainRef.current !== domainId &&
    !inCurrentWorkspace &&
    (workspacesLoading || !!ownerId);

  // Settings show one workspace; close them when the tab moves to another.
  useEffect(() => {
    setSettingsOpen(false);
  }, [orgId]);

  const handleCompose = useCallback(() => {
    openCompose();
  }, [openCompose]);

  const composePrefetchedRef = useRef(false);
  const prefetchCompose = useCallback(() => {
    if (composePrefetchedRef.current) return;
    composePrefetchedRef.current = true;
    void loadComposeWindow();
  }, []);

  const settingsPrefetchedRef = useRef(false);
  const prefetchSettings = useCallback(() => {
    if (settingsPrefetchedRef.current) return;
    settingsPrefetchedRef.current = true;
    void loadSettingsModal();
  }, []);

  const handleOpenSettings = useCallback((tab?: string) => {
    setSettingsTab(tab as SettingsTab | undefined);
    setSettingsOpen(true);
  }, []);

  const handleCloseSidebar = useCallback(() => {
    setSidebarOpen(false);
  }, []);

  // Warm the compose chunk once the mail view is idle so clicking Compose or Reply feels instant.
  useEffect(() => {
    if (loading || composePrefetchedRef.current) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(prefetchCompose, { timeout: 2500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = setTimeout(prefetchCompose, 1500);
    return () => clearTimeout(timer);
  }, [loading, prefetchCompose]);

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const thread = event.active.data.current?.thread as Thread | undefined;
    const threadIds = (event.active.data.current?.threadIds as string[]) || [];
    if (thread) setDragged({ thread, count: Math.max(1, threadIds.length) });
  }, []);

  const handleDragCancel = useCallback(() => {
    setDragged(null);
  }, []);

  const { mutate: actionMutate } = useThreadAction();
  const { mutate: bulkMutate } = useBulkAction();

  // Drops route through the shared mutation hooks, so the list updates
  // optimistically and the user gets a toast with Undo.
  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      setDragged(null);
      const { active, over } = event;
      if (!over) return;

      const targetLabel = String(over.id);
      const threadIds = (active.data.current?.threadIds as string[]) || [];
      const thread = active.data.current?.thread as Thread | undefined;

      if (threadIds.length > 1) {
        bulkMutate({
          threadIds,
          action: "move",
          label: targetLabel,
        });
      } else if (thread) {
        actionMutate({
          threadId: thread.id,
          action: `move:${targetLabel}`,
        });
      }
    },
    [actionMutate, bulkMutate]
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
      accessibility={{ screenReaderInstructions: { draggable: "Drag to move between folders, or press V to open the move dialog" } }}
    >
      <div className="flex h-full">
        {/* Skip to main content — accessibility */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:top-2 focus:left-2 focus:bg-foreground focus:px-4 focus:py-2 focus:text-background"
        >
          Skip to main content
        </a>
        {/* Mobile sidebar overlay */}
        {sidebarOpen && (
          <div className="fixed inset-0 z-40 md:hidden">
            <div
              className="absolute inset-0 bg-background/80"
              onClick={handleCloseSidebar}
            />
            <div className="relative z-10 h-full">
              <DomainSidebar
                onCompose={handleCompose}
                onComposeIntent={prefetchCompose}
                onOpenSettings={handleOpenSettings}
                onSettingsIntent={prefetchSettings}
                onCloseSidebar={handleCloseSidebar}
              />
            </div>
          </div>
        )}

        {/* Desktop sidebar */}
        <div className="hidden md:flex print:hidden">
          <DomainSidebar
            onCompose={handleCompose}
            onComposeIntent={prefetchCompose}
            onOpenSettings={handleOpenSettings}
            onSettingsIntent={prefetchSettings}
          />
        </div>

        <main id="main-content" className="flex-1 overflow-hidden relative" tabIndex={-1}>
          {/* Mobile hamburger */}
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="absolute top-3.5 left-3 z-30 p-1.5 hover:bg-plate-2 md:hidden"
            aria-label="Open sidebar"
          >
            <Menu className="h-5 w-5" />
          </button>

          {/* Top-right toolbar (desktop only) */}
          <div className="hidden md:flex print:hidden absolute top-0 right-0 z-20 h-14 items-center gap-1 pr-3">
            <NotificationBell />
            <button
              type="button"
              onClick={() => setTheme(nextTheme(theme))}
              className="p-2 text-muted-foreground hover:text-foreground hover:bg-plate-2 transition-colors"
              title={themeLabel(theme)}
              aria-label={themeLabel(theme)}
            >
              <ThemeIcon theme={theme} className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("open-shortcuts-dialog"))}
              className="p-2 text-muted-foreground hover:text-foreground hover:bg-plate-2 transition-colors"
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
            >
              <Keyboard className="h-4 w-4" />
            </button>
            <button
              type="button"
              onPointerEnter={prefetchSettings}
              onFocus={prefetchSettings}
              onClick={() => handleOpenSettings()}
              className="p-2 text-muted-foreground hover:text-foreground hover:bg-plate-2 transition-colors"
              title="Settings"
              aria-label="Settings"
            >
              <Settings className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="p-2 text-muted-foreground hover:text-destructive hover:bg-plate-2 transition-colors"
              title="Log out"
              aria-label="Log out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
          {billingSuccess && (
            <div className="border-b bg-plate-2 px-4 py-2 text-center text-sm text-success">
              Subscription activated! You now have full access.
            </div>
          )}
          {resolvingWorkspace ? (
            <div className="flex items-center justify-center h-full">
              <Spinner className="h-6 w-6" />
            </div>
          ) : (
            children
          )}
        </main>
        {composeState !== "closed" && (
          <Suspense fallback={null}>
            <FloatingComposeWindow />
          </Suspense>
        )}
        {settingsOpen && (
          <Suspense fallback={null}>
            <SettingsModal
              key={orgId}
              open={settingsOpen}
              onOpenChange={(v) => {
                setSettingsOpen(v);
                if (!v) setSettingsTab(undefined);
              }}
              defaultTab={settingsTab}
            />
          </Suspense>
        )}
        <NotificationListener />
        <KeyboardShortcuts onCompose={handleCompose} />
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged && <DragPreview thread={dragged.thread} count={dragged.count} />}
      </DragOverlay>
    </DndContext>
  );
}

export default function DomainLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <EmailWindowProvider>
      <DomainLayoutInner>{children}</DomainLayoutInner>
    </EmailWindowProvider>
  );
}
