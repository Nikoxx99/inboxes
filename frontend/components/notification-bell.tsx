"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Bell, CheckCircle2, XCircle } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import { formatRelativeTime } from "@/lib/utils";
import { useNotifications } from "@/contexts/notification-context";

interface NotificationEvent {
  id: number;
  event: string;
  created_at: string;
  read: boolean;
  domain_id?: string;
  thread_id?: string;
  payload?: Record<string, unknown>;
}

interface NotificationsResponse {
  events: NotificationEvent[];
  unread_count: number;
  read_cursor: number;
}

// The bell shows persistent warnings; toasts cover transient events.
const WARNING_EVENTS = new Set([
  "domain.disconnected",
  "domain.reconnected",
  "domain.dns_degraded",
  "domain.not_found",
  "email.status_updated",
  "plan.changed",
]);

function describeEvent(evt: NotificationEvent): string {
  const p = evt.payload || {};
  const domain = (p.domain as string) || "";
  switch (evt.event) {
    case "domain.disconnected":
      return p.reason === "api_key_revoked"
        ? "API key revoked — all domains disconnected."
        : `Domain ${domain} disconnected from Resend.`;
    case "domain.reconnected":
      return `Domain ${domain} reconnected.`;
    case "domain.dns_degraded": {
      const degraded = (p.degraded as string[]) || [];
      return `DNS records changed for ${domain}: ${degraded.join(", ") || "verification failed"}.`;
    }
    case "domain.not_found": {
      const domains = (p.domains as string[]) || [];
      const name = domain || domains.join(", ");
      return `Domain ${name} not found in Resend.`;
    }
    case "email.status_updated": {
      const subject = (p.subject as string) || "an email";
      const status = p.status as string;
      return status === "failed"
        ? `Failed to send: ${subject}`
        : `Bounced: ${subject}`;
    }
    case "plan.changed":
      return p.plan === "past_due"
        ? "Payment failed. Update your payment method."
        : "Your subscription was cancelled.";
    default:
      return evt.event;
  }
}

function eventIcon(evt: NotificationEvent) {
  if (evt.event === "domain.reconnected") {
    return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />;
  }
  if (evt.event === "email.status_updated") {
    return <XCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />;
  }
  return <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" />;
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  // Snapshot of the ids that were unread when the panel opened, so the
  // highlight survives the immediate mark-all-read.
  const [freshIds, setFreshIds] = useState<Set<number>>(new Set());
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const qc = useQueryClient();
  const { subscribe } = useNotifications();

  const { data } = useQuery({
    queryKey: queryKeys.notifications.list(),
    queryFn: () => api.get<NotificationsResponse>("/api/notifications"),
    staleTime: 60_000,
  });

  // A live warning event refreshes the list and the badge.
  useEffect(() => {
    return subscribe("*", (msg) => {
      if (WARNING_EVENTS.has(msg.event)) {
        qc.invalidateQueries({ queryKey: queryKeys.notifications.all });
      }
    });
  }, [subscribe, qc]);

  useEffect(() => {
    if (!open) return;
    function onMouseDown(e: MouseEvent) {
      if (!panelRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const events = data?.events ?? [];
  const unread = data?.unread_count ?? 0;

  async function toggleOpen() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setFreshIds(new Set(events.filter((e) => !e.read).map((e) => e.id)));
    // Opening the panel always marks all read.
    if (events.length > 0 && unread > 0) {
      qc.setQueryData<NotificationsResponse>(
        queryKeys.notifications.list(),
        (old) =>
          old && {
            ...old,
            unread_count: 0,
            read_cursor: events[0].id,
            events: old.events.map((e) => ({ ...e, read: true })),
          }
      );
      try {
        await api.post("/api/notifications/read", { last_id: events[0].id });
      } catch {
        qc.invalidateQueries({ queryKey: queryKeys.notifications.all });
      }
    }
  }

  return (
    <div className="relative" ref={panelRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        aria-expanded={open}
        aria-haspopup="true"
        className="relative p-2 text-muted-foreground hover:text-foreground hover:bg-plate-2 transition-colors"
        title="Notifications"
        aria-label={unread > 0 ? `Notifications (${unread} unread)` : "Notifications"}
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute right-0 top-0 h-4 min-w-[16px] bg-ink px-1 text-center text-[10px] font-bold leading-4 text-ink-letter">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute top-full right-0 edge z-50 max-h-96 w-96 max-w-[calc(100vw-2rem)] bg-popover outline outline-1 outline-line overflow-y-auto">
          <div className="title border-b px-4 py-3 text-lg leading-tight">
            Notifications
          </div>
          {events.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-muted-foreground">
              No notifications from the last 30 days.
            </p>
          ) : (
            <ul>
              {events.map((evt) => (
                <li
                  key={evt.id}
                  className={`flex items-start gap-2.5 px-4 py-3 text-xs border-b last:border-b-0 ${
                    freshIds.has(evt.id) ? "bg-plate-2" : ""
                  }`}
                >
                  <span className="mt-0.5">{eventIcon(evt)}</span>
                  <span className="flex-1 leading-snug">{describeEvent(evt)}</span>
                  <span className="text-muted-foreground shrink-0">
                    {formatRelativeTime(evt.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
