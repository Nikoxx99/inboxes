"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useNotifications } from "@/contexts/notification-context";
import { queryKeys } from "@/lib/query-keys";
import { updateThreads } from "@/lib/thread-cache";
import type { WSMessage, Thread, Email } from "@/lib/types";

const threadActions: Record<string, string> = {
  "thread.starred": "star",
  "thread.unstarred": "unstar",
  "thread.muted": "mute",
  "thread.unmuted": "unmute",
  "thread.read": "read",
  "thread.unread": "unread",
  "thread.archived": "archive",
  "thread.trashed": "trash",
  "thread.spammed": "spam",
  "thread.deleted": "delete",
  "thread.moved": "moved",
  "email.received": "mail",
  "email.sent": "mail",
};

export function WSSync() {
  const { subscribe, setLastEventId } = useNotifications();
  const qc = useQueryClient();

  useEffect(() => {
    return subscribe("*", (msg: WSMessage) => {
      if (msg.id) setLastEventId(msg.id);

      const action = threadActions[msg.event];
      if (action) {
        const thread = msg.payload?.thread as Thread | undefined;
        const id = msg.thread_id;
        const domain = msg.domain_id || thread?.domain_id;
        if (!id || (!thread && (action === "mail" || action === "moved"))) {
          void qc.invalidateQueries({
            queryKey: queryKeys.threads.lists(),
            predicate: q => !domain || q.queryKey[2] === domain,
          });
          void qc.invalidateQueries({queryKey: queryKeys.domains.unreadCounts()});
        } else {
          updateThreads(qc, { action, threadIds: [id], thread });
        }
        // Summaries have no message bodies.
        if (id && action === "mail") {
          void qc.invalidateQueries({queryKey: queryKeys.threads.detail(id)});
        }
        return;
      }

      switch (msg.event) {
        case "thread.bulk_action": {
          const action = msg.payload?.action;
          const threadIds = msg.payload?.thread_ids;
          const label = msg.payload?.label;
          if (typeof action === "string" && Array.isArray(threadIds) && threadIds.length) {
            updateThreads(qc, {action, threadIds, label: typeof label === "string" ? label : undefined});
          }
          break;
        }
        case "thread.snoozed":
        case "thread.unsnoozed":
          void qc.invalidateQueries({ queryKey: queryKeys.threads.lists(),
            predicate: q => !msg.domain_id || q.queryKey[2] === msg.domain_id });
          void qc.invalidateQueries({ queryKey: queryKeys.domains.unreadCounts() });
          if (msg.thread_id) void qc.invalidateQueries({queryKey: queryKeys.threads.detail(msg.thread_id)});
          break;

        case "email.status_updated": {
          const emailId = msg.payload?.email_id as string;
          const status = msg.payload?.status as Email["status"];

          if (msg.thread_id && emailId && status) {
            qc.setQueryData<Thread>(
              queryKeys.threads.detail(msg.thread_id),
              (old) => {
                if (!old?.emails) return old;
                return {
                  ...old,
                  emails: old.emails.map((e) =>
                    e.id === emailId ? { ...e, status } : e
                  ),
                };
              }
            );
          }

          if (status === "failed" || status === "bounced" || status === "complained") {
            void qc.invalidateQueries({
              queryKey: queryKeys.threads.lists(),
              predicate: q => q.queryKey[3] === "failed" && (!msg.domain_id || q.queryKey[2] === msg.domain_id),
            });
            if (msg.domain_id) void qc.invalidateQueries({queryKey: queryKeys.domains.labelCounts(msg.domain_id)});
            const subject = msg.payload?.subject as string | undefined;
            const draftId = msg.payload?.draft_id as string | undefined;
            const title =
              status === "bounced" || status === "complained"
                ? "Email bounced"
                : "Email failed";
            const description = subject || "An email failed to deliver";

            if (draftId && msg.domain_id) {
              const domainId = msg.domain_id;
              toast.error(title, {
                description,
                action: {
                  label: "Open drafts",
                  onClick: () => {
                    window.location.href = `/d/${domainId}/drafts`;
                  },
                },
              });
            } else {
              toast.error(title, { description });
            }

            if (
              typeof Notification !== "undefined" &&
              Notification.permission === "granted"
            ) {
              new Notification(title, {
                body: description,
              });
            }
          }
          break;
        }

        case "sync.completed":
          qc.invalidateQueries({ queryKey: queryKeys.threads.lists() });
          qc.invalidateQueries({
            queryKey: queryKeys.domains.unreadCounts(),
          });
          break;

        case "plan.changed": {
          const plan = msg.payload?.plan as string | undefined;
          if (plan === "cancelled") {
            toast.warning(
              "Your subscription has been cancelled. Check Settings > Billing for details.",
              { id: "plan-changed" }
            );
          } else if (plan === "past_due") {
            toast.warning(
              "Payment failed. Update your payment method to keep full access.",
              { id: "plan-changed" }
            );
          } else if (plan === "free") {
            toast.error(
              "Your plan expired. The workspace is now read-only.",
              { id: "plan-changed" }
            );
          } else if (plan === "pro") {
            toast.success("Your subscription is now active!", {
              id: "plan-changed",
            });
          }
          // Refresh the billing banner and anything a plan change gates
          qc.invalidateQueries({ queryKey: queryKeys.billing.all });
          break;
        }

        case "domain.disconnected": {
          const domain = msg.payload?.domain as string | undefined;
          const reason = msg.payload?.reason as string | undefined;
          if (reason === "api_key_revoked") {
            toast.error(
              "API key revoked - all domains disconnected. Check Settings."
            );
          } else {
            toast.error(
              `Domain ${domain || ""} has been disconnected from Resend.`
            );
          }
          qc.invalidateQueries({ queryKey: queryKeys.domains.list() });
          break;
        }

        case "domain.reconnected": {
          const domain = msg.payload?.domain as string | undefined;
          toast.success(`Domain ${domain || ""} has reconnected.`);
          qc.invalidateQueries({ queryKey: queryKeys.domains.list() });
          break;
        }

        case "domain.dns_degraded": {
          const domain = msg.payload?.domain as string | undefined;
          const degraded = msg.payload?.degraded as string[] | undefined;
          toast.warning(
            `DNS records changed for ${domain || ""}: ${degraded?.join(", ") || "verification failed"}. Check Settings > Domains.`,
            { id: `dns-degraded-${domain || "unknown"}` }
          );
          qc.invalidateQueries({ queryKey: queryKeys.domains.list() });
          break;
        }
      }
    });
  }, [subscribe, setLastEventId, qc]);

  return null;
}
