"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { toast } from "sonner";
import { api, apiUrl } from "@/lib/api";
import { formatRelativeTime } from "@/lib/utils";
import { useDomains } from "@/contexts/domain-context";
import { useEmailWindow } from "@/contexts/email-window-context";
import { usePreferences } from "@/contexts/preferences-context";
import { useThread, useStarThread, useMuteThread, useThreadAction } from "@/hooks/use-threads";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  AlertTriangle,
  Archive,
  Trash2,
  Star,
  MailOpen,
  Mail,
  Reply,
  ReplyAll,
  Forward,
  ArrowLeft,
  Inbox,
  BellOff,
  Bell,
} from "lucide-react";
import { ContactCard } from "@/components/contact-card";
import { hasLabel } from "@/lib/types";
import type { Thread, Email } from "@/lib/types";

type SanitizeEmailHtmlFn = typeof import("@/lib/sanitize-html").sanitizeEmailHtml;
type DomPurifyInstance = typeof import("dompurify").default;

let cachedSanitizeEmailHtml: SanitizeEmailHtmlFn | null = null;
let sanitizePromise: Promise<SanitizeEmailHtmlFn> | null = null;
let cachedDomPurify: DomPurifyInstance | null = null;

function loadSanitizeEmailHtml(): Promise<SanitizeEmailHtmlFn> {
  if (cachedSanitizeEmailHtml) return Promise.resolve(cachedSanitizeEmailHtml);
  if (!sanitizePromise) {
    sanitizePromise = import("@/lib/sanitize-html").then((m) => {
      cachedSanitizeEmailHtml = m.sanitizeEmailHtml;
      return m.sanitizeEmailHtml;
    });
  }
  return sanitizePromise;
}

async function loadDomPurify(): Promise<DomPurifyInstance> {
  if (cachedDomPurify) return cachedDomPurify;
  const mod = await import("dompurify");
  cachedDomPurify = mod.default;
  return cachedDomPurify;
}

export function prefetchThreadSanitizer() {
  void loadSanitizeEmailHtml();
}

interface ThreadViewProps {
  threadId: string;
  domainId: string;
  label?: string;
  onBack?: () => void;
}

export function extractEmailAddress(raw: string): string {
  const match = raw.match(/<([^>]+)>/);
  return (match ? match[1] : raw).trim();
}

export function formatSenderName(email: string): string {
  const name = email.match(/^\s*"?([^"<]+?)"?\s*</)?.[1]?.trim();
  if (name) return name;
  const address = extractEmailAddress(email);
  const local = address.split("@")[0] || address;
  return local
    .replace(/[._-]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function TrashCountdown({ expiresAt }: { expiresAt: string }) {
  const computeDays = (iso: string) =>
    Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / (1000 * 60 * 60 * 24)));
  const [days, setDays] = useState(() => computeDays(expiresAt));
  useEffect(() => {
    setDays(computeDays(expiresAt));
    const timer = setInterval(() => {
      setDays(computeDays(expiresAt));
    }, 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  return (
    <div className="bg-plate-2 text-destructive text-xs text-center py-1.5 px-4 border-b shrink-0">
      {days > 0
        ? `This conversation will be permanently deleted in ${days} day${days !== 1 ? "s" : ""}`
        : "This conversation is scheduled for deletion"}
    </div>
  );
}

export function ThreadView({
  threadId,
  label,
  onBack,
}: ThreadViewProps) {
  const { data: thread, isLoading } = useThread(threadId);
  const { activeDomain } = useDomains();
  const { openCompose } = useEmailWindow();
  const { stripTrackingParams } = usePreferences();
  const lastMessageRef = useRef<HTMLDivElement>(null);
  const subjectRef = useRef<HTMLHeadingElement>(null);
  const [subjectInView, setSubjectInView] = useState(true);
  const markedReadRef = useRef<string | null>(null);

  const starMutation = useStarThread();
  const muteMutation = useMuteThread();
  const actionMutation = useThreadAction();
  // Dedicated instance so opening an unread thread does not disable toolbar buttons.
  const { mutate: markRead } = useThreadAction();
  const isBusy = starMutation.isPending || muteMutation.isPending || actionMutation.isPending;
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Start loading the HTML sanitizer in parallel with the thread API fetch.
  useEffect(() => {
    void loadSanitizeEmailHtml();
  }, []);

  // Reset per-thread UI state when threadId changes (must run before mark-as-read).
  useEffect(() => {
    markedReadRef.current = null;
    setSubjectInView(true);
  }, [threadId]);

  // Mark as read once per opened thread.
  useEffect(() => {
    if (thread && thread.unread_count > 0 && markedReadRef.current !== threadId) {
      markedReadRef.current = threadId;
      markRead({ threadId, action: "read" });
    }
  }, [thread, threadId, markRead]);

  // The bar names the conversation once its title scrolls away.
  useEffect(() => {
    const title = subjectRef.current;
    if (!title || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setSubjectInView(entry.intersectionRatio > 0.6),
      { threshold: [0, 0.6, 1] }
    );
    observer.observe(title);
    return () => observer.disconnect();
  }, [thread?.id]);

  // Scroll to the last message when thread loads.
  useEffect(() => {
    if (!thread?.emails?.length) return;
    const raf = requestAnimationFrame(() => {
      lastMessageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => cancelAnimationFrame(raf);
  }, [threadId, thread?.emails?.length]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  if (!thread) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground">
        Thread not found
      </div>
    );
  }

  const emails = thread.emails || [];
  const lastEmail = emails[emails.length - 1];
  const failedIds = emails
    .filter(
      (e) =>
        e.direction === "outbound" &&
        (e.status === "failed" || e.status === "bounced") &&
        !e.dismissed_at
    )
    .map((e) => e.id);

  async function handleReply(email: Email, mode: "reply" | "replyAll" | "forward") {
    if (!thread) return;
    const domainName = activeDomain?.domain || "";
    const fromAddress = getReplyFromAddress(emails, domainName);
    const { defaultTo, defaultCc } = getReplyRecipients(email, mode, fromAddress);
    const subject = getReplySubject(thread.subject, mode);
    const domPurify = email.body_html ? await loadDomPurify() : null;
    const quotedHtml = getQuotedHtml(email, mode, domPurify);

    openCompose({
      fromAddress,
      toAddresses: defaultTo,
      ccAddresses: defaultCc,
      subject,
      quotedHtml,
      kind: mode === "forward" ? "forward" : "reply",
      replyToThreadId: thread.id,
      inReplyTo: email.message_id || undefined,
      references: email.message_id
        ? [...(email.references || []), email.message_id]
        : undefined,
    });
  }

  function handleStar() {
    if (!thread) return;
    starMutation.mutate({ threadId, starred: !hasLabel(thread, "starred") });
  }

  function handleMute() {
    muteMutation.mutate(threadId);
  }

  function handleAction(action: string) {
    if (action === "delete") {
      setConfirmDeleteOpen(true);
      return;
    }
    actionMutation.mutate({ threadId, action });
    const navigateAway = ["archive", "trash", "spam", "unread"];
    if (navigateAway.includes(action) || action.startsWith("move:")) {
      onBack?.();
    }
  }

  function handleConfirmDelete() {
    actionMutation.mutate({ threadId, action: "delete" });
    onBack?.();
  }

  return (
    <div className="flex flex-col h-full">
      {confirmDeleteOpen && (
        <ConfirmDialog
          open={confirmDeleteOpen}
          onOpenChange={setConfirmDeleteOpen}
          title="Permanently delete this conversation?"
          description="This action cannot be undone."
          confirmLabel="Delete"
          onConfirm={handleConfirmDelete}
          destructive
        />
      )}
      {/* Header */}
      <div className="relative z-[25] flex h-14 shrink-0 items-center gap-2 border-b bg-background pl-14 pr-3 md:gap-3 md:pl-6">
        {onBack && (
          <button onClick={onBack} aria-label="Back to list" className="-ml-2 p-2 text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <p className="min-w-0 flex-1 truncate text-[13px] font-bold" aria-hidden="true">
          {!subjectInView && thread.subject}
        </p>
        <div className="flex shrink-0 items-center">
          <Button
            variant="ghost"
            size="icon"
            onClick={handleStar}
            disabled={isBusy}
            title={hasLabel(thread, "starred") ? "Unstar" : "Star"}
            aria-label={hasLabel(thread, "starred") ? "Unstar" : "Star"}
          >
            <Star
              className={`h-4 w-4 ${hasLabel(thread, "starred") ? "text-ink-text fill-ink-text" : ""}`}
            />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleMute}
            disabled={isBusy}
            title={hasLabel(thread, "muted") ? "Unmute" : "Mute"}
            aria-label={hasLabel(thread, "muted") ? "Unmute" : "Mute"}
          >
            {hasLabel(thread, "muted") ? (
              <BellOff className="h-4 w-4 text-muted-foreground" />
            ) : (
              <Bell className="h-4 w-4" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={isBusy}
            onClick={() =>
              handleAction(thread.unread_count > 0 ? "read" : "unread")
            }
            title={thread.unread_count > 0 ? "Mark read" : "Mark unread"}
            aria-label={thread.unread_count > 0 ? "Mark read" : "Mark unread"}
          >
            {thread.unread_count > 0 ? (
              <MailOpen className="h-4 w-4" />
            ) : (
              <Mail className="h-4 w-4" />
            )}
          </Button>
          {(label === "trash" || label === "archive" || label === "spam") ? (
            <Button
              variant="ghost"
              size="icon"
              disabled={isBusy}
              onClick={() => handleAction("move:inbox")}
              title="Move to Inbox"
              aria-label="Move to Inbox"
            >
              <Inbox className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              disabled={isBusy}
              onClick={() => handleAction("archive")}
              title="Archive"
              aria-label="Archive"
            >
              <Archive className="h-4 w-4" />
            </Button>
          )}
          {label !== "sent" && label !== "spam" && (
            <Button
              variant="ghost"
              size="icon"
              disabled={isBusy}
              onClick={() => handleAction("spam")}
              title="Report spam"
              aria-label="Report spam"
            >
              <AlertTriangle className="h-4 w-4" />
            </Button>
          )}
          {label === "trash" ? (
            <Button
              variant="ghost"
              size="icon"
              disabled={isBusy}
              onClick={() => handleAction("delete")}
              title="Delete permanently"
              aria-label="Delete permanently"
              className="text-destructive hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              disabled={isBusy}
              onClick={() => handleAction("trash")}
              title="Trash"
              aria-label="Trash"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Trash countdown banner */}
      {thread.trash_expires_at && <TrashCountdown expiresAt={thread.trash_expires_at} />}

      {/* Emails — Gmail style: all visible, older collapsed, newest expanded */}
      <div className="flex-1 overflow-y-auto px-4 pb-8 md:px-8">
        <h2 ref={subjectRef} className="max-w-4xl text-balance break-words pb-5 pt-6 font-cond text-[26px] font-medium leading-[1.2] tracking-[0.01em] md:text-[32px]">
          {thread.subject}
        </h2>
        {emails.map((email, i) => {
          const isLast = i === emails.length - 1;
          return (
            <div key={email.id} ref={isLast ? lastMessageRef : undefined}>
              <EmailMessage
                email={email}
                defaultExpanded={isLast}
                onReply={(em, mode) => handleReply(em, mode)}
                stripTracking={stripTrackingParams}
                failedIds={failedIds}
                onDismissed={label === "failed" ? onBack : undefined}
              />
            </div>
          );
        })}
      </div>

      {/* Reply bar */}
      <div className="flex shrink-0 items-center gap-2 border-t px-4 py-3 md:px-8">
        <Button
          variant="outline"
          size="sm"
          className="h-9 px-4 text-[13px]"
          disabled={!lastEmail}
          onClick={() => lastEmail && handleReply(lastEmail, "reply")}
        >
          <Reply className="h-3 w-3 mr-1.5" />
          Reply
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-9 px-4 text-[13px]"
          disabled={!lastEmail}
          onClick={() => lastEmail && handleReply(lastEmail, "replyAll")}
        >
          <ReplyAll className="h-3 w-3 mr-1.5" />
          Reply All
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-9 px-4 text-[13px]"
          disabled={!lastEmail}
          onClick={() => lastEmail && handleReply(lastEmail, "forward")}
        >
          <Forward className="h-3 w-3 mr-1.5" />
          Forward
        </Button>
      </div>
    </div>
  );
}

// sanitizeEmailHtml and ALLOWED_CSS_PROPERTIES are imported from @/lib/sanitize-html

// ─── Email Message ─────────────────────────────────────────────────────

function EmailMessage({
  email,
  defaultExpanded = true,
  onReply,
  stripTracking = true,
  failedIds,
  onDismissed,
}: {
  email: Email;
  defaultExpanded?: boolean;
  onReply?: (email: Email, mode: "reply" | "replyAll" | "forward") => void;
  stripTracking?: boolean;
  failedIds?: string[];
  onDismissed?: () => void;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [showImages, setShowImages] = useState(false);
  const [sanitizer, setSanitizer] = useState<SanitizeEmailHtmlFn | null>(
    () => cachedSanitizeEmailHtml
  );

  useEffect(() => {
    if (!expanded || !email.body_html || sanitizer) return;
    let active = true;
    void loadSanitizeEmailHtml().then((fn) => {
      if (active) setSanitizer(() => fn);
    });
    return () => {
      active = false;
    };
  }, [expanded, email.body_html, sanitizer]);

  const senderName = formatSenderName(email.from_address);
  const senderAddress = extractEmailAddress(email.from_address);
  const senderInitial = (senderName.charAt(0) || senderAddress.charAt(0) || "?").toUpperCase();

  const sanitized = useMemo(
    () =>
      expanded && email.body_html && sanitizer
        ? sanitizer(email.body_html, showImages, stripTracking)
        : null,
    [expanded, email.body_html, sanitizer, showImages, stripTracking]
  );

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className="flex w-full items-center gap-3 border-t py-3 text-left transition-colors hover:bg-plate"
        aria-expanded={false}
        aria-label={`Expand email from ${senderName}`}
      >
        <div className="flex h-8 w-8 shrink-0 items-center justify-center bg-plate-2 font-cond text-base font-medium">
          {senderInitial}
        </div>
        <span className="shrink-0 text-[13px] font-bold">
          {senderName}
        </span>
        <span className="text-[13px] text-muted-foreground truncate flex-1 min-w-0">
          {email.body_plain?.slice(0, 100)}
        </span>
        <span className="text-xs text-muted-foreground shrink-0">
          {formatRelativeTime(email.created_at)}
        </span>
      </button>
    );
  }

  return (
    <div className="border-t">
      <div className="flex w-full items-center gap-3 py-3 text-left">
        <button
          type="button"
          onClick={() => setExpanded(false)}
          aria-expanded={true}
          aria-label={`Collapse email from ${senderName}`}
          className="relative flex h-10 w-10 shrink-0 items-center justify-center bg-foreground font-cond text-xl font-medium text-background"
        >
          {senderInitial}
          {email.is_read === false && (
            <span className="absolute -right-1 -top-1 h-3.5 w-3.5 bg-ink border-2 border-background" />
          )}
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-2">
            <ContactCard email={email.from_address}>
              <span className="truncate text-sm font-bold">
                {senderName}
              </span>
            </ContactCard>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="hidden md:inline text-xs text-muted-foreground truncate hover:text-foreground"
            >
              {senderAddress}
            </button>
            {email.direction === "outbound" && (
              <StatusBadge status={email.status} />
            )}
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="text-xs text-muted-foreground shrink-0 ml-auto hover:text-foreground"
            >
              {formatRelativeTime(email.created_at)}
            </button>
          </div>
        </div>
      </div>

      <div className="pb-6">
        {email.direction === "outbound" &&
          (email.status === "failed" || email.status === "bounced") &&
          !email.dismissed_at && (
            <RetrySendBanner email={email} failedIds={failedIds} onDismissed={onDismissed} />
          )}
        <div className="text-xs text-muted-foreground mb-3 space-y-0.5">
          <p>To: {parseAddresses(email.to_addresses).join(", ")}</p>
          {parseAddresses(email.cc_addresses).length > 0 && (
            <p>Cc: {parseAddresses(email.cc_addresses).join(", ")}</p>
          )}
          <BccLine email={email} />
        </div>
        {email.body_html && !sanitized ? (
          <div className="mail-sheet max-w-4xl p-4 md:p-6 flex items-center justify-center min-h-[120px]">
            <Spinner className="h-5 w-5" />
          </div>
        ) : sanitized?.html ? (
          <>
            {sanitized.hasBlockedImages && !showImages && (
              <button
                onClick={() => setShowImages(true)}
                className="w-full text-xs text-muted-foreground bg-plate px-3 py-2 mb-2 hover:bg-plate-2 transition-colors text-left"
              >
                Images are hidden for your privacy. Click to load.
              </button>
            )}
            <div style={{ position: 'relative', overflow: 'hidden' }}>
              <div
                dir="auto"
                className="mail-sheet max-w-4xl p-4 text-[15px] leading-relaxed md:p-6 [&_p]:my-1.5 [&_ul]:my-1.5 [&_ol]:my-1.5 [&_blockquote]:border-l-2 [&_blockquote]:border-[#cbc5ba] [&_blockquote]:pl-3 [&_blockquote]:text-[#5a5550] [&_a]:text-[#b91a31] [&_a]:underline [&_img]:max-w-full [&_img]:h-auto [&_pre]:bg-[#f3f0ea] [&_pre]:p-2 [&_pre]:text-xs [&_pre]:overflow-x-auto"
                dangerouslySetInnerHTML={{ __html: sanitized.html }}
              />
            </div>
          </>
        ) : (
          <pre dir="auto" className="mail-sheet max-w-4xl whitespace-pre-wrap break-words p-4 text-[15px] leading-relaxed md:p-6">
            {email.body_plain}
          </pre>
        )}
        {email.attachments && email.attachments.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {email.attachments.map((att, i) => (
              <a
                key={i}
                href={att.url || (att.id ? apiUrl(`/api/attachments/${att.id}`) : undefined)}
                className="flex items-center gap-1.5 bg-plate-2 px-3 py-2 text-xs hover:bg-line"
                download
              >
                {att.filename}
                <span className="text-muted-foreground">
                  ({Math.round(att.size / 1024)}KB)
                </span>
              </a>
            ))}
          </div>
        )}
        {onReply && (
          <div className="mt-3 flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onReply(email, "reply")}
              className="h-7 text-xs"
            >
              <Reply className="h-3 w-3 mr-1" />
              Reply
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onReply(email, "replyAll")}
              className="h-7 text-xs"
            >
              <ReplyAll className="h-3 w-3 mr-1" />
              Reply All
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onReply(email, "forward")}
              className="h-7 text-xs"
            >
              <Forward className="h-3 w-3 mr-1" />
              Forward
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Retry failed send ─────────────────────────────────────────────────

function RetrySendBanner({
  email,
  failedIds,
  onDismissed,
}: {
  email: Email;
  failedIds?: string[];
  onDismissed?: () => void;
}) {
  const [busy, setBusy] = useState<"retry" | "dismiss" | null>(null);
  const qc = useQueryClient();

  async function handleRetry() {
    if (busy) return;
    setBusy("retry");
    try {
      await api.post(`/api/emails/${email.id}/retry`);
      toast.success("Email queued to send again.");
      qc.invalidateQueries({ queryKey: queryKeys.threads.detail(email.thread_id) });
      // Retry takes the email out of the failed state — refresh the Failed
      // list and the sidebar badge too.
      qc.invalidateQueries({ queryKey: queryKeys.threads.lists() });
      qc.invalidateQueries({ queryKey: queryKeys.domains.unreadCounts() });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to retry");
    } finally {
      setBusy(null);
    }
  }

  async function handleDismiss() {
    if (busy) return;
    setBusy("dismiss");
    try {
      const ids = failedIds?.length ? failedIds : [email.id];
      await Promise.all(ids.map((id) => api.post(`/api/emails/${id}/dismiss`)));
      toast.success("Dismissed. The thread leaves the Failed view.");
      qc.invalidateQueries({ queryKey: queryKeys.threads.detail(email.thread_id) });
      qc.invalidateQueries({ queryKey: queryKeys.threads.lists() });
      qc.invalidateQueries({ queryKey: queryKeys.domains.unreadCounts() });
      // In the Failed view, dismiss moves the thread out — leave the pane,
      // the same way archive and trash do.
      onDismissed?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to dismiss");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mb-3 flex items-center gap-2 bg-plate-2 px-3 py-2 text-xs text-destructive">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      <span className="flex-1">
        {email.status === "bounced"
          ? "This email bounced."
          : "This email failed to send."}
      </span>
      <button
        onClick={handleRetry}
        disabled={busy !== null}
        className="font-medium underline underline-offset-2 disabled:opacity-50"
      >
        {busy === "retry" ? "Retrying…" : "Retry send"}
      </button>
      <button
        onClick={handleDismiss}
        disabled={busy !== null}
        className="font-medium underline underline-offset-2 disabled:opacity-50"
      >
        {busy === "dismiss" ? "Dismissing…" : "Dismiss"}
      </button>
    </div>
  );
}

// ─── Status Badge ──────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  const config: Record<string, { color: string; label: string }> = {
    delivered: { color: "bg-success", label: "Delivered" },
    sent: { color: "bg-warning", label: "Sent" },
    queued: { color: "bg-warning", label: "Queued" },
    bounced: { color: "bg-destructive", label: "Bounced" },
    complained: { color: "bg-destructive", label: "Bounced" },
    failed: { color: "bg-destructive", label: "Failed" },
  };
  const c = config[status] || { color: "bg-input", label: status };
  return (
    <span className="inline-flex items-center gap-1 shrink-0 text-[11px] lowercase text-muted-foreground">
      <span className={`h-2 w-2 ${c.color}`} />
      {c.label}
    </span>
  );
}

// ─── BCC Display ────────────────────────────────────────────────────────

function BccLine({ email }: { email: Email }) {
  const { activeDomain } = useDomains();
  const bccAddresses = parseAddresses(email.bcc_addresses);
  if (bccAddresses.length === 0) return null;

  if (email.direction === "outbound") {
    return <p>Bcc: {bccAddresses.join(", ")}</p>;
  }

  const domainName = (activeDomain?.domain || "").toLowerCase();
  if (!domainName) return null;

  const toNormalized = new Set(parseAddresses(email.to_addresses).map((a) => extractEmailAddress(a).toLowerCase()));
  const ccNormalized = new Set(parseAddresses(email.cc_addresses).map((a) => extractEmailAddress(a).toLowerCase()));

  const isBccRecipient = bccAddresses.some((a) => {
    const addr = extractEmailAddress(a).toLowerCase();
    return addr.endsWith(`@${domainName}`) && !toNormalized.has(addr) && !ccNormalized.has(addr);
  });

  if (isBccRecipient) {
    return <p>Bcc: you</p>;
  }

  return null;
}

function parseAddresses(raw: string[] | string): string[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") {
    try { return JSON.parse(raw); } catch { return []; }
  }
  return [];
}

export function getReplyFromAddress(emails: Email[], domainName: string): string {
  const lowerDomain = domainName.toLowerCase();
  for (let i = emails.length - 1; i >= 0; i--) {
    if (emails[i].direction === "outbound") {
      return extractEmailAddress(emails[i].from_address);
    }
  }
  for (let i = emails.length - 1; i >= 0; i--) {
    if (emails[i].direction === "inbound") {
      const allAddrs = [
        ...parseAddresses(emails[i].to_addresses),
        ...parseAddresses(emails[i].cc_addresses),
        ...parseAddresses(emails[i].bcc_addresses),
      ];
      const match = allAddrs
        .map(extractEmailAddress)
        .find((addr) => addr.toLowerCase().endsWith(`@${lowerDomain}`));
      if (match) return match;
    }
  }
  return `hello@${domainName}`;
}

export function getReplyRecipients(
  lastEmail: Email,
  mode: "reply" | "replyAll" | "forward",
  myAddress: string
): { defaultTo: string[]; defaultCc: string[] } {
  if (mode === "forward") {
    return { defaultTo: [], defaultCc: [] };
  }

  const myLower = extractEmailAddress(myAddress).toLowerCase();
  const toAddresses = parseAddresses(lastEmail.to_addresses);
  const ccAddresses = parseAddresses(lastEmail.cc_addresses);
  const bccAddresses = parseAddresses(lastEmail.bcc_addresses);

  const isBccRecipient =
    lastEmail.direction === "inbound" &&
    bccAddresses.some((a) => extractEmailAddress(a).toLowerCase() === myLower);

  if (isBccRecipient) {
    const replyTarget =
      lastEmail.reply_to_addresses?.length
        ? lastEmail.reply_to_addresses[0]
        : lastEmail.from_address;
    return { defaultTo: [extractEmailAddress(replyTarget)], defaultCc: [] };
  }

  if (lastEmail.direction === "outbound") {
    if (mode === "replyAll") {
      const allCc = ccAddresses
        .map(extractEmailAddress)
        .filter((a) => a.toLowerCase() !== myLower);
      return { defaultTo: toAddresses.map(extractEmailAddress), defaultCc: allCc };
    }
    return { defaultTo: toAddresses.map(extractEmailAddress), defaultCc: [] };
  }

  const replyTarget = extractEmailAddress(
    lastEmail.reply_to_addresses?.length
      ? lastEmail.reply_to_addresses[0]
      : lastEmail.from_address
  );
  const replyTargetLower = replyTarget.toLowerCase();
  const fromLower = extractEmailAddress(lastEmail.from_address).toLowerCase();

  if (mode === "replyAll") {
    const seen = new Set([myLower, replyTargetLower, fromLower]);
    const allRecipients: string[] = [];
    for (const raw of [...toAddresses, ...ccAddresses]) {
      const addr = extractEmailAddress(raw);
      const lower = addr.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        allRecipients.push(addr);
      }
    }
    return { defaultTo: [replyTarget], defaultCc: allRecipients };
  }
  return { defaultTo: [replyTarget], defaultCc: [] };
}

function getReplySubject(subject: string, mode: "reply" | "replyAll" | "forward"): string {
  const stripped = subject.replace(/^(Re|Fwd|Fw):\s*/i, "");
  if (mode === "forward") {
    return `Fwd: ${stripped}`;
  }
  return `Re: ${stripped}`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getQuotedHtml(
  email: Email,
  mode: "reply" | "replyAll" | "forward",
  domPurify: DomPurifyInstance | null
): string {
  const date = escapeHtml(new Date(email.created_at).toLocaleString());
  const sender = escapeHtml(email.from_address);
  const sanitizedBody =
    email.body_html && domPurify
      ? domPurify.sanitize(email.body_html)
      : escapeHtml(email.body_plain || "").replace(/\n/g, "<br>");

  if (mode === "forward") {
    const toAddresses = escapeHtml(parseAddresses(email.to_addresses).join(", "));
    const subject = escapeHtml(email.subject || "");
    return `<div style="margin-top:16px;padding-top:16px;border-top:1px solid #ccc">
      <p style="color:#666;font-size:12px">---------- Forwarded message ----------<br>
      From: ${sender}<br>
      Date: ${date}<br>
      Subject: ${subject}<br>
      To: ${toAddresses}</p>
      <div>${sanitizedBody}</div>
    </div>`;
  }

  return `<div style="margin-top:16px;padding-top:16px;border-top:1px solid #ccc">
    <p style="color:#666;font-size:12px">On ${date}, ${sender} wrote:</p>
    <blockquote style="margin:0;padding-left:8px;border-left:2px solid #ccc;color:#666">${sanitizedBody}</blockquote>
  </div>`;
}
