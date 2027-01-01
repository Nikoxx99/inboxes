"use client";

import { useState, useEffect, useRef, useCallback, useId } from "react";
import { toast } from "sonner";
import { useEmailWindow } from "@/contexts/email-window-context";
import { useDomains } from "@/contexts/domain-context";
import { usePreferences } from "@/contexts/preferences-context";
import { api, ApiError, uploadFileWithProgress } from "@/lib/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import type { Draft, User } from "@/lib/types";
import { TipTapEditor } from "@/components/tiptap-editor";
import { RecipientInput } from "@/components/recipient-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  Minus,
  X,
  ChevronUp,
  Send,
  Trash2,
  Paperclip,
  CalendarClock,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface SendResult {
  email_id: string;
  thread_id: string;
  job_id: string;
  status: string;
  undo_seconds?: number;
}

interface AttachmentMeta {
  id: string;
  filename: string;
  size: number;
}

interface MyAlias {
  id: string;
  address: string;
  name: string;
  domain_id: string;
  can_send_as: boolean;
  is_default: boolean;
}

const BLOCKED_EXTENSIONS = new Set([
  ".exe", ".bat", ".scr", ".com", ".msi", ".cmd", ".ps1", ".sh", ".vbs", ".js", ".wsh", ".wsf",
]);

function schedulePresets(): { label: string; when: Date }[] {
  const now = new Date();
  const tomorrowMorning = new Date(now);
  tomorrowMorning.setDate(tomorrowMorning.getDate() + 1);
  tomorrowMorning.setHours(8, 0, 0, 0);

  const tomorrowAfternoon = new Date(now);
  tomorrowAfternoon.setDate(tomorrowAfternoon.getDate() + 1);
  tomorrowAfternoon.setHours(13, 0, 0, 0);

  const monday = new Date(now);
  const daysUntilMonday = ((8 - monday.getDay()) % 7) || 7;
  monday.setDate(monday.getDate() + daysUntilMonday);
  monday.setHours(8, 0, 0, 0);

  return [
    { label: "Tomorrow morning", when: tomorrowMorning },
    { label: "Tomorrow afternoon", when: tomorrowAfternoon },
    { label: "Monday morning", when: monday },
  ];
}

function formatWhen(d: Date): string {
  return d.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function htmlToPlain(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function FloatingComposeWindow() {
  const { composeState, composeData, minimizeCompose, restoreCompose, closeCompose, registerFlush, openDraft } =
    useEmailWindow();
  const { activeDomain: currentDomain } = useDomains();
  // The message keeps the inbox it was opened in while the user looks at others.
  const openedInRef = useRef<{ data: typeof composeData; domain: typeof currentDomain } | null>(null);
  if (composeState === "closed") openedInRef.current = null;
  else if (openedInRef.current?.data !== composeData || !openedInRef.current?.domain) {
    openedInRef.current = { data: composeData, domain: currentDomain };
  }
  const activeDomain = openedInRef.current?.domain ?? currentDomain;
  const { stripTrackingParams, warnNoSubject } = usePreferences();
  const qc = useQueryClient();
  const formId = useId();
  const fromFieldId = useId();

  const refreshDrafts = useCallback(() => {
    qc.invalidateQueries({ queryKey: queryKeys.drafts.all });
    qc.invalidateQueries({ queryKey: queryKeys.domains.unreadCounts() });
  }, [qc]);

  const { data: me } = useQuery({
    queryKey: queryKeys.users.me(),
    queryFn: () => api.get<User>("/api/users/me"),
    staleTime: Infinity,
  });
  const meRef = useRef<User | undefined>(undefined);
  meRef.current = me;

  const [fromAddress, setFromAddress] = useState("");
  const [to, setTo] = useState<string[]>([]);
  const [cc, setCc] = useState<string[]>([]);
  const [bcc, setBcc] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [bodyHtml, setBodyHtml] = useState("");
  const [bodyPlain, setBodyPlain] = useState("");
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [scheduleMenuOpen, setScheduleMenuOpen] = useState(false);
  const [customWhen, setCustomWhen] = useState("");
  const mobileScheduleRef = useRef<HTMLDivElement>(null);
  const desktopScheduleRef = useRef<HTMLDivElement>(null);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [error, setError] = useState("");
  const [subjectWarning, setSubjectWarning] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const draftIdRef = useRef<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<"" | "saving" | "saved" | "error">("");
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ index: number; total: number; percent: number } | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);
  const draftGoneRef = useRef(false);
  const saveAbortRef = useRef<AbortController | null>(null);
  const [aliases, setAliases] = useState<MyAlias[]>([]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (saveAbortRef.current) saveAbortRef.current.abort();
    };
  }, []);

  useEffect(() => {
    if (composeState !== "open" || !activeDomain) return;
    let active = true;
    api
      .get<MyAlias[]>("/api/users/me/aliases")
      .then((data) => {
        if (!active) return;
        const domainAliases = data.filter(
          (a) => a.domain_id === activeDomain.id && a.can_send_as
        );
        setAliases(domainAliases);
      })
      .catch(() => {
        if (active) toast.error("Failed to load aliases");
      });
    return () => {
      active = false;
    };
  }, [composeState, activeDomain]);

  const pickDefaultFrom = useCallback(
    (presetFrom?: string): string => {
      if (presetFrom) return presetFrom;
      const domain = activeDomain?.domain || "example.com";
      if (aliases.length > 0) {
        const defaultAlias = aliases.find((a) => a.is_default);
        if (defaultAlias) return defaultAlias.address;
        const hello = aliases.find((a) => a.address.startsWith("hello@"));
        return hello ? hello.address : aliases[0].address;
      }
      return `hello@${domain}`;
    },
    [activeDomain, aliases]
  );

  // Initialize once per composeData object so minimize/restore keeps typed edits.
  const initializedDataRef = useRef<object | null>(null);
  useEffect(() => {
    if (composeState === "closed") {
      initializedDataRef.current = null;
      return;
    }
    if (composeData && initializedDataRef.current === composeData) return;
    if (composeState === "open" && composeData) {
      initializedDataRef.current = composeData;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (saveAbortRef.current) saveAbortRef.current.abort();
      setTo(composeData.toAddresses || []);
      setCc(composeData.ccAddresses || []);
      setBcc(composeData.bccAddresses || []);
      setSubject(composeData.subject || "");
      const signature = meRef.current?.signature_html || "";
      if (!composeData.bodyHtml && !composeData.draftId && signature) {
        setBodyHtml(`<p></p><p></p>${signature}`);
        setBodyPlain(`\n\n${htmlToPlain(signature)}`);
      } else {
        setBodyHtml(composeData.bodyHtml || "");
        setBodyPlain(composeData.bodyPlain || "");
      }
      setDraftId(composeData.draftId || null);
      draftIdRef.current = composeData.draftId || null;
      setShowCcBcc(
        (composeData.ccAddresses?.length || 0) > 0 ||
        (composeData.bccAddresses?.length || 0) > 0
      );
      setError("");
      setSubjectWarning(false);
      setSending(false);
      sendingRef.current = false;
      setSaveStatus("");
      setScheduleMenuOpen(false);
      dirtyRef.current = false;
      draftGoneRef.current = false;
      if (composeData.attachmentIds?.length) {
        Promise.all(
          composeData.attachmentIds.map((id) =>
            api.get<AttachmentMeta>(`/api/attachments/${id}/meta`)
          )
        )
          .then(setAttachments)
          .catch(() => setAttachments([]));
      } else {
        setAttachments([]);
      }
    }
  }, [composeState, composeData]);

  // Close the schedule menu on outside click or Escape
  useEffect(() => {
    if (!scheduleMenuOpen) return;
    function handleClick(e: MouseEvent) {
      const target = e.target as Node;
      const inMobile = mobileScheduleRef.current?.contains(target);
      const inDesktop = desktopScheduleRef.current?.contains(target);
      if (!inMobile && !inDesktop) {
        setScheduleMenuOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setScheduleMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [scheduleMenuOpen]);

  useEffect(() => {
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      if (dirtyRef.current && composeState === "open") {
        e.preventDefault();
      }
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [composeState]);

  useEffect(() => {
    if (composeState === "open") {
      setFromAddress(pickDefaultFrom(composeData?.fromAddress));
    }
  }, [composeState, pickDefaultFrom, composeData?.fromAddress]);

  useEffect(() => {
    if (composeState === "closed") {
      setFromAddress("");
      setTo([]);
      setCc([]);
      setBcc([]);
      setSubject("");
      setBodyHtml("");
      setBodyPlain("");
      setDraftId(null);
      draftIdRef.current = null;
      setShowCcBcc(false);
      setScheduleMenuOpen(false);
      setError("");
      setSubjectWarning(false);
      setSaveStatus("");
      setAliases([]);
      setAttachments([]);
      setUploading(false);
      dirtyRef.current = false;
      draftGoneRef.current = false;
      setSending(false);
      sendingRef.current = false;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (saveAbortRef.current) saveAbortRef.current.abort();
    }
  }, [composeState]);

  const effectiveFrom = fromAddress || `hello@${activeDomain?.domain || "example.com"}`;

  const saveDraft = useCallback(async (signal?: AbortSignal): Promise<boolean> => {
    if (!activeDomain) return true;
    if (!subject && !bodyPlain && to.length === 0) return true;
    if (draftGoneRef.current) return true;

    setSaveStatus("saving");
    try {
      const draftPayload: Record<string, unknown> = {
        subject,
        from_address: effectiveFrom,
        to_addresses: to,
        cc_addresses: cc,
        bcc_addresses: bcc,
        body_html: bodyHtml,
        body_plain: bodyPlain,
        attachment_ids: attachments.map((a) => a.id),
      };
      if (composeData?.replyToThreadId) draftPayload.thread_id = composeData.replyToThreadId;
      if (composeData?.inReplyTo) draftPayload.in_reply_to = composeData.inReplyTo;
      if (composeData?.references?.length) draftPayload.references = composeData.references;

      if (draftIdRef.current) {
        await api.patch(`/api/drafts/${draftIdRef.current}`, draftPayload, { signal });
      } else {
        const res = await api.post<{ id: string }>("/api/drafts", {
          domain_id: activeDomain.id,
          kind: composeData?.kind || (composeData?.replyToThreadId ? "reply" : "compose"),
          ...draftPayload,
        }, { signal });
        draftIdRef.current = res.id;
        setDraftId(res.id);
        refreshDrafts();
      }
      setSaveStatus("saved");
      dirtyRef.current = false;
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return true;
      if (err instanceof ApiError && err.status === 404 && draftIdRef.current) {
        draftGoneRef.current = true;
        draftIdRef.current = null;
        setDraftId(null);
        dirtyRef.current = false;
        setSaveStatus("");
        setError("This draft was already sent or deleted, so it is no longer saved.");
        return true;
      }
      setSaveStatus("error");
      return false;
    }
  }, [activeDomain, to, cc, bcc, subject, effectiveFrom, bodyHtml, bodyPlain, attachments, composeData, refreshDrafts]);

  useEffect(() => {
    registerFlush(async () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (dirtyRef.current) {
        const ok = await saveDraft();
        if (!ok) throw new Error("Failed to save draft");
      }
    });
    return () => registerFlush(null);
  }, [registerFlush, saveDraft]);

  const scheduleSave = useCallback(() => {
    dirtyRef.current = true;
    setSaveStatus("");
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      if (saveAbortRef.current) saveAbortRef.current.abort();
      const controller = new AbortController();
      saveAbortRef.current = controller;
      void saveDraft(controller.signal);
    }, 3000);
  }, [saveDraft]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    for (const file of files) {
      const dot = file.name.lastIndexOf(".");
      const ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : "";
      if (ext && BLOCKED_EXTENSIONS.has(ext)) {
        setError(`File type ${ext} is not allowed`);
        if (fileInputRef.current) fileInputRef.current.value = "";
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        setError(`File too large (max 10MB): ${file.name}`);
        if (fileInputRef.current) fileInputRef.current.value = "";
        return;
      }
    }

    setUploading(true);
    setError("");
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setUploadProgress({ index: i + 1, total: files.length, percent: 0 });
        const form = new FormData();
        form.append("file", file);
        const data = await uploadFileWithProgress("/api/attachments/upload", form, (percent) =>
          setUploadProgress({ index: i + 1, total: files.length, percent })
        );
        setAttachments((prev) => [...prev, { id: data.id, filename: data.filename, size: data.size }]);
      }
      scheduleSave();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to upload file";
      setError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
      setUploadProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function removeAttachment(id: string) {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
    scheduleSave();
  }

  const handleDiscard = useCallback(async () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    if (saveAbortRef.current) saveAbortRef.current.abort();
    if (draftId) {
      try {
        await api.delete(`/api/drafts/${draftId}`);
      } catch {
        // Draft may already be gone
      }
      refreshDrafts();
    }
    closeCompose();
  }, [draftId, closeCompose, refreshDrafts]);

  const handleClose = useCallback(async () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    if (dirtyRef.current) {
      const saved = await saveDraft();
      if (!saved) {
        toast.error("Draft save failed. Your changes have not been saved.", {
          action: {
            label: "Discard anyway",
            onClick: () => closeCompose(),
          },
        });
        return;
      }
    }
    closeCompose();
  }, [closeCompose, saveDraft]);

  function handleKeyDown(e: React.KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleSend(e);
    }
  }

  useEffect(() => {
    if (composeState !== "open") return;
    function onDocKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (scheduleMenuOpen) return;
      const target = e.target as HTMLElement | null;
      const dialog = target?.closest?.('[role="dialog"], [role="alertdialog"]');
      if (dialog && dialog.getAttribute("aria-label") !== "Compose email") return;
      void handleClose();
    }
    document.addEventListener("keydown", onDocKeyDown);
    return () => document.removeEventListener("keydown", onDocKeyDown);
  }, [composeState, scheduleMenuOpen, handleClose]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (to.length === 0) {
      setError("To is required");
      return;
    }

    if (!subject && warnNoSubject && !subjectWarning) {
      setSubjectWarning(true);
      setError("No subject - click Send again to send anyway");
      return;
    }
    setSubjectWarning(false);

    const totalRecipients = to.length + cc.length + bcc.length;
    if (totalRecipients > 50) {
      setError("Maximum 50 recipients allowed (To + Cc + Bcc)");
      return;
    }

    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    if (saveAbortRef.current) saveAbortRef.current.abort();

    const fullHtml = composeData?.quotedHtml ? bodyHtml + composeData.quotedHtml : bodyHtml;

    let sendResult: SendResult | undefined;
    try {
      if (draftId) {
        const sendPatch: Record<string, unknown> = {
          subject,
          from_address: effectiveFrom,
          to_addresses: to,
          cc_addresses: cc,
          bcc_addresses: bcc,
          body_html: fullHtml,
          body_plain: bodyPlain,
          attachment_ids: attachments.map((a) => a.id),
        };
        if (composeData?.replyToThreadId) sendPatch.thread_id = composeData.replyToThreadId;
        if (composeData?.inReplyTo) sendPatch.in_reply_to = composeData.inReplyTo;
        if (composeData?.references?.length) sendPatch.references = composeData.references;
        await api.patch(`/api/drafts/${draftId}`, sendPatch);
        sendResult = await api.post<SendResult>(`/api/drafts/${draftId}/send`);
      } else {
        const payload: Record<string, unknown> = {
          from: effectiveFrom,
          to,
          cc,
          bcc,
          subject,
          html: fullHtml,
          text: bodyPlain,
          domain_id: activeDomain?.id,
          attachment_ids: attachments.map((a) => a.id),
        };
        if (composeData?.replyToThreadId) payload.reply_to_thread_id = composeData.replyToThreadId;
        if (composeData?.inReplyTo) payload.in_reply_to = composeData.inReplyTo;
        if (composeData?.references?.length) payload.references = composeData.references;
        sendResult = await api.post<SendResult>("/api/emails/send", payload);
      }

      refreshDrafts();

      const undoSeconds = sendResult?.undo_seconds ?? 0;
      if (undoSeconds > 0 && sendResult?.email_id) {
        const snapshot = {
          emailId: sendResult.email_id,
          domainId: activeDomain?.id ?? "",
          kind: (composeData?.kind ?? "compose") as Draft["kind"],
          threadId: composeData?.replyToThreadId,
          subject,
          from: effectiveFrom,
          to: [...to],
          cc: [...cc],
          bcc: [...bcc],
          bodyHtml,
          bodyPlain,
          attachmentIds: attachments.map((a) => a.id),
          inReplyTo: composeData?.inReplyTo,
          references: composeData?.references,
        };
        toast.success("Email sent", {
          description: to.join(", "),
          id: "compose-send",
          duration: undoSeconds * 1000,
          action: {
            label: "Undo",
            onClick: async () => {
              try {
                const res = await api.post<{ status: string; draft_id: string }>(
                  `/api/emails/${snapshot.emailId}/cancel-send`
                );
                toast.success("Send undone", { id: "compose-send" });
                openDraft({
                  id: res.draft_id || snapshot.emailId,
                  domain_id: snapshot.domainId,
                  thread_id: snapshot.threadId,
                  kind: snapshot.kind,
                  subject: snapshot.subject,
                  from_address: snapshot.from,
                  to_addresses: snapshot.to,
                  cc_addresses: snapshot.cc,
                  bcc_addresses: snapshot.bcc,
                  body_html: snapshot.bodyHtml,
                  body_plain: snapshot.bodyPlain,
                  attachment_ids: snapshot.attachmentIds,
                  in_reply_to: snapshot.inReplyTo,
                  references_header: snapshot.references?.join(" "),
                  created_at: "",
                  updated_at: "",
                });
              } catch {
                toast.error("Too late to undo — the email already left", { id: "compose-send" });
              }
            },
          },
        });
      } else {
        toast.success("Email sent", {
          description: to.join(", "),
          id: "compose-send",
        });
      }
      closeCompose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send");
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function handleScheduleSend(when: Date) {
    setScheduleMenuOpen(false);
    setError("");
    if (to.length === 0) {
      setError("To is required");
      return;
    }
    if (!subject) {
      setError("A subject is required to schedule a send");
      return;
    }
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    if (saveAbortRef.current) saveAbortRef.current.abort();

    const fullHtml = composeData?.quotedHtml ? bodyHtml + composeData.quotedHtml : bodyHtml;
    try {
      const saved = await saveDraft();
      const id = draftIdRef.current;
      if (!saved || !id) throw new Error("Failed to save the draft");

      const sendPatch: Record<string, unknown> = {
        subject,
        from_address: effectiveFrom,
        to_addresses: to,
        cc_addresses: cc,
        bcc_addresses: bcc,
        body_html: fullHtml,
        body_plain: bodyPlain,
        attachment_ids: attachments.map((a) => a.id),
      };
      if (composeData?.replyToThreadId) sendPatch.thread_id = composeData.replyToThreadId;
      if (composeData?.inReplyTo) sendPatch.in_reply_to = composeData.inReplyTo;
      if (composeData?.references?.length) sendPatch.references = composeData.references;
      await api.patch(`/api/drafts/${id}`, sendPatch);
      await api.post(`/api/drafts/${id}/send`, { scheduled_at: when.toISOString() });

      refreshDrafts();
      toast.success(`Send scheduled for ${formatWhen(when)}`, { id: "compose-send" });
      closeCompose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to schedule send");
      sendingRef.current = false;
      setSending(false);
    }
  }

  function renderScheduleControl(
    ref: React.RefObject<HTMLDivElement | null>,
    placement: "down" | "up"
  ) {
    return (
      <div className="relative" ref={ref}>
        <button
          type="button"
          onClick={() => setScheduleMenuOpen((v) => !v)}
          disabled={sending}
          className="p-2 text-muted-foreground hover:bg-plate-2 hover:text-foreground disabled:opacity-50"
          title="Schedule send"
          aria-label="Schedule send"
          aria-expanded={scheduleMenuOpen}
          aria-haspopup="menu"
        >
          <CalendarClock className="h-4 w-4" />
        </button>
        {scheduleMenuOpen && (
          <div
            className={cn(
              "absolute right-0 z-50 edge min-w-[240px] max-w-[calc(100vw-24px)] bg-popover py-1 text-popover-foreground outline outline-1 outline-line",
              placement === "down" ? "top-full mt-1" : "bottom-full mb-1"
            )}
          >
            {schedulePresets().map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => handleScheduleSend(p.when)}
                className="flex w-full justify-between gap-3 px-3 py-2 text-left text-[13px] lowercase hover:bg-accent hover:text-accent-foreground"
              >
                <span>{p.label}</span>
                <span className="text-muted-foreground text-xs self-center">{formatWhen(p.when)}</span>
              </button>
            ))}
            <div className="my-1 border-t" />
            <div className="px-3 py-2 space-y-2">
              <input
                type="datetime-local"
                value={customWhen}
                onChange={(e) => setCustomWhen(e.target.value)}
                className="field h-9 w-full px-2 text-sm"
                aria-label="Custom send time"
              />
              <Button
                type="button"
                size="sm"
                className="w-full"
                disabled={!customWhen}
                onClick={() => {
                  const when = new Date(customWhen);
                  if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() + 60_000) {
                    setError("Pick a time at least 1 minute in the future");
                    return;
                  }
                  handleScheduleSend(when);
                }}
              >
                Schedule
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (composeState === "closed") return null;

  if (composeState === "minimized") {
    return (
      <div
        className="print:hidden fixed bottom-0 right-0 md:right-6 z-50 edge w-full cursor-pointer bg-plate-2 outline outline-1 outline-line md:w-[340px]"
        onClick={restoreCompose}
      >
        <div className="flex h-11 items-center justify-between gap-2 pl-4 pr-2">
          <span className="title truncate text-lg">
            {subject || "New Message"}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                restoreCompose();
              }}
              className="p-1.5 text-muted-foreground hover:bg-line hover:text-foreground"
              aria-label="Restore compose window"
            >
              <ChevronUp className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void handleClose();
              }}
              className="p-1.5 text-muted-foreground hover:bg-line hover:text-foreground"
              aria-label="Close compose window"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const attachmentChips = attachments.length > 0 || uploadProgress ? (
    <div className="flex flex-wrap gap-1.5 px-4 py-2 border-b">
      {uploadProgress && (
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground px-2 py-0.5">
          <Spinner className="h-3 w-3" />
          Uploading {uploadProgress.index}/{uploadProgress.total} ({uploadProgress.percent}%)
        </span>
      )}
      {attachments.map((att) => (
        <span
          key={att.id}
          className="inline-flex items-center gap-1 max-w-full bg-plate-2 px-2 py-1 text-xs"
        >
          <Paperclip className="h-3 w-3" />
          <span className="truncate">{att.filename}</span>
          <span className="text-muted-foreground">({Math.round(att.size / 1024)}KB)</span>
          <button
            type="button"
            onClick={() => removeAttachment(att.id)}
            className="ml-0.5 hover:text-destructive"
            aria-label={`Remove ${att.filename}`}
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
    </div>
  ) : null;

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFileUpload}
      />

      <div
        className="print:hidden fixed inset-0 z-50 flex flex-col bg-background md:inset-auto md:bottom-0 md:right-6 md:h-[600px] md:max-h-[78vh] md:w-[600px] md:edge md:outline md:outline-1 md:outline-line"
        role="dialog"
        aria-modal="true"
        aria-label="Compose email"
      >
        {/* Mobile title bar */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b px-3 md:hidden">
          <button type="button" onClick={handleClose} className="-ml-1 p-2 hover:bg-plate-2" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
          <span className={cn("title text-lg", saveStatus === "error" && "text-destructive")}>
            {saveStatus === "saving" ? "Saving..." : saveStatus === "saved" ? "Saved" : saveStatus === "error" ? "Save failed" : "New Message"}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="p-2 text-muted-foreground hover:bg-plate-2 hover:text-foreground"
              aria-label="Attach file"
            >
              {uploading ? <Spinner className="h-4 w-4" /> : <Paperclip className="h-4 w-4" />}
            </button>
            {renderScheduleControl(mobileScheduleRef, "down")}
            <Button type="submit" size="sm" form={formId} disabled={sending}>
              {sending ? <Spinner className="mr-1 h-3 w-3" /> : <Send className="mr-1 h-3 w-3" />}
              Send
            </Button>
          </div>
        </div>

        {/* Desktop title bar */}
        <div className="hidden h-12 shrink-0 items-center justify-between bg-plate-2 pl-4 pr-2 md:flex">
          <span className="title text-xl">New Message</span>
          <div className="flex items-center gap-1">
            {saveStatus === "saving" && (
              <span className="mr-1 text-xs lowercase text-muted-foreground">Saving...</span>
            )}
            {saveStatus === "saved" && (
              <span className="mr-1 text-xs lowercase text-muted-foreground">Saved</span>
            )}
            {saveStatus === "error" && (
              <span className="text-xs text-destructive mr-1">Save failed</span>
            )}
            <button
              type="button"
              onClick={minimizeCompose}
              className="p-1.5 text-muted-foreground hover:bg-line hover:text-foreground"
              title="Minimize"
              aria-label="Minimize"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="p-1.5 text-muted-foreground hover:bg-line hover:text-foreground"
              title="Close"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <form id={formId} onSubmit={handleSend} onKeyDown={handleKeyDown} className="flex flex-col flex-1 min-h-0">
          <div className="shrink-0">
            {error && (
              <div role="alert" className="notice mx-3 my-2 md:mx-4 p-2 text-xs text-destructive">
                {error}
              </div>
            )}
            <div className="flex items-center gap-3 px-4 border-b min-h-[42px]">
              <label htmlFor={fromFieldId} className="w-14 shrink-0 text-xs lowercase text-muted-foreground">From</label>
              {aliases.length > 1 ? (
                <select
                  id={fromFieldId}
                  value={fromAddress}
                  onChange={(e) => { setFromAddress(e.target.value); scheduleSave(); }}
                  className="bare h-9 min-w-0 flex-1 cursor-pointer px-1 text-sm"
                >
                  {aliases.map((a) => (
                    <option key={a.id} value={a.address}>
                      {a.name ? `${a.name} <${a.address}>` : a.address}
                    </option>
                  ))}
                </select>
              ) : aliases.length === 1 ? (
                <span className="flex h-9 min-w-0 flex-1 items-center truncate px-1 text-sm text-muted-foreground">
                  {aliases[0].name ? `${aliases[0].name} <${aliases[0].address}>` : aliases[0].address}
                </span>
              ) : (
                <Input
                  id={fromFieldId}
                  value={fromAddress}
                  onChange={(e) => { setFromAddress(e.target.value); scheduleSave(); }}
                  placeholder={`hello@${activeDomain?.domain || "example.com"}`}
                  data-slot="input-bare"
                  className="h-9 border-0 bg-transparent px-1 focus-visible:outline-none"
                />
              )}
            </div>
            <div className="flex items-center gap-3 px-4 border-b min-h-[42px]">
              <span className="w-14 shrink-0 text-xs lowercase text-muted-foreground">To</span>
              <RecipientInput
                value={to}
                onChange={(v) => { setTo(v); scheduleSave(); }}
                placeholder="recipient@example.com"
                ariaLabel="To"
              />
              {!showCcBcc && (
                <button
                  type="button"
                  onClick={() => setShowCcBcc(true)}
                  className="shrink-0 text-xs lowercase text-muted-foreground hover:text-foreground"
                >
                  Cc Bcc
                </button>
              )}
            </div>
            {showCcBcc && (
              <>
                <div className="flex items-center gap-3 px-4 border-b min-h-[42px]">
                  <span className="w-14 shrink-0 text-xs lowercase text-muted-foreground">Cc</span>
                  <RecipientInput
                    value={cc}
                    onChange={(v) => { setCc(v); scheduleSave(); }}
                    placeholder="cc@example.com"
                    ariaLabel="Cc"
                  />
                </div>
                <div className="flex items-center gap-3 px-4 border-b min-h-[42px]">
                  <span className="w-14 shrink-0 text-xs lowercase text-muted-foreground">Bcc</span>
                  <RecipientInput
                    value={bcc}
                    onChange={(v) => { setBcc(v); scheduleSave(); }}
                    placeholder="bcc@example.com"
                    ariaLabel="Bcc"
                  />
                </div>
              </>
            )}
            <div className="flex items-center gap-3 px-4 border-b min-h-[42px]">
              <Input
                value={subject}
                onChange={(e) => { setSubject(e.target.value); setSubjectWarning(false); scheduleSave(); }}
                placeholder="Subject"
                aria-label="Subject"
                data-slot="input-bare"
                maxLength={500}
                className="h-10 border-0 bg-transparent px-0 font-bold placeholder:font-normal focus-visible:outline-none"
              />
            </div>
          </div>

          {attachmentChips}

          <div className="flex-1 min-h-0 flex flex-col">
            <TipTapEditor
              content={bodyHtml}
              onChange={(html, plain) => {
                setBodyHtml(html);
                setBodyPlain(plain);
                scheduleSave();
              }}
              autofocus
              className="border-0 flex-1"
              quotedHtml={composeData?.quotedHtml}
              stripTracking={stripTrackingParams}
              onEscape={() => {
                if (scheduleMenuOpen) {
                  setScheduleMenuOpen(false);
                  return true;
                }
                void handleClose();
                return true;
              }}
              toolbarLeft={
                <div className="hidden md:flex items-center shrink-0">
                  <Button type="submit" size="sm" disabled={sending} className="mx-1 shrink-0">
                    {sending ? <Spinner className="mr-1 h-3 w-3" /> : <Send className="mr-1 h-3 w-3" />}
                    Send
                  </Button>
                  {renderScheduleControl(desktopScheduleRef, "up")}
                  <div className="mx-1 h-5 w-px bg-line" />
                </div>
              }
              toolbarRight={
                <div className="hidden md:flex items-center">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className="p-2 text-muted-foreground transition-colors hover:bg-plate-2 hover:text-foreground"
                    title="Attach file"
                    aria-label="Attach file"
                  >
                    {uploading ? <Spinner className="h-4 w-4" /> : <Paperclip className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDiscardConfirm(true)}
                    className="p-2 text-muted-foreground transition-colors hover:bg-plate-2 hover:text-destructive"
                    title="Discard draft"
                    aria-label="Discard draft"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              }
            />
          </div>
        </form>
      </div>

      <ConfirmDialog
        open={showDiscardConfirm}
        onOpenChange={setShowDiscardConfirm}
        title="Discard draft"
        description="Discard this draft? This cannot be undone."
        confirmLabel="Discard"
        destructive
        onConfirm={handleDiscard}
      />
    </>
  );
}
