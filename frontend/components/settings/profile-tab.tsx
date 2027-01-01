"use client";

import { Suspense, lazy, useState, useEffect } from "react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { useSyncJob } from "@/hooks/use-sync-job";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { usePreferences } from "@/contexts/preferences-context";
import { validatePassword } from "@/lib/utils";
import type { User } from "@/lib/types";

const TipTapEditor = lazy(() =>
  import("@/components/tiptap-editor").then((m) => ({ default: m.TipTapEditor }))
);

function NotificationsCard() {
  const notifSupported = typeof Notification !== "undefined";
  const [permission, setPermission] = useState(
    () => (notifSupported ? Notification.permission : "denied")
  );
  const enabled = permission === "granted";
  const denied = permission === "denied" && notifSupported;
  const isIncognito = !notifSupported;

  async function handleToggle(checked: boolean) {
    if (checked) {
      if (!notifSupported) return;
      try {
        const result = await Notification.requestPermission();
        setPermission(result);
        const granted = result === "granted";
        await api.patch("/api/users/me/preferences", { desktop_notifications: granted });
      } catch {
        toast.error("Failed to save");
      }
    } else {
      await api.patch("/api/users/me/preferences", { desktop_notifications: false }).catch(() => {
        toast.error("Failed to save");
      });
      setPermission("default");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Notifications</CardTitle>
        <CardDescription>Manage notification preferences</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={enabled}
            disabled={isIncognito}
            onChange={(e) => handleToggle(e.target.checked)}
          />
          <div>
            <p className="text-sm font-medium">Desktop notifications</p>
            <p className="text-xs text-muted-foreground">Receive browser notifications for new emails</p>
          </div>
        </label>
        {isIncognito && (
          <p className="text-xs text-muted-foreground bg-plate p-2.5">
            Desktop notifications are not available in incognito/private browsing mode. Open Inboxes in a regular browser window to enable them.
          </p>
        )}
        {denied && (
          <div className="text-xs text-muted-foreground bg-plate p-2.5 space-y-1">
            <p className="font-medium text-foreground">Notifications are blocked by your browser</p>
            <p>Click the lock icon (or tune icon) in your browser&apos;s address bar, find &quot;Notifications&quot;, and change it to &quot;Allow&quot;. Then reload the page.</p>
            <p className="text-warning">Note: if you&apos;re in an incognito window, notifications may not work - try a regular browser window instead.</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function PrivacyCard() {
  const { stripTrackingParams, updatePreference } = usePreferences();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Privacy</CardTitle>
        <CardDescription>Control how links in emails are handled</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={stripTrackingParams}
            onChange={(e) => updatePreference("stripTrackingParams", e.target.checked)}
          />
          <div>
            <p className="text-sm font-medium">Strip tracking parameters from links</p>
            <p className="text-xs text-muted-foreground">Remove utm_source, fbclid, and other tracking parameters when you click links in emails</p>
          </div>
        </label>
      </CardContent>
    </Card>
  );
}

function ComposeCard({ initialUndoSeconds }: { initialUndoSeconds?: number }) {
  const { warnNoSubject, updatePreference } = usePreferences();
  const queryClient = useQueryClient();
  const [undoSeconds, setUndoSeconds] = useState<number>(initialUndoSeconds ?? 10);

  useEffect(() => {
    if (initialUndoSeconds !== undefined) setUndoSeconds(initialUndoSeconds);
  }, [initialUndoSeconds]);

  async function handleUndoChange(value: number) {
    const previous = undoSeconds;
    setUndoSeconds(value);
    try {
      await api.patch("/api/users/me", { undo_send_seconds: value });
      queryClient.invalidateQueries({ queryKey: queryKeys.users.me() });
    } catch {
      setUndoSeconds(previous);
      toast.error("Failed to save undo window");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Compose</CardTitle>
        <CardDescription>Control send behavior when composing emails</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={warnNoSubject}
            onChange={(e) => updatePreference("warnNoSubject", e.target.checked)}
          />
          <div>
            <p className="text-sm font-medium">Warn when sending without a subject</p>
            <p className="text-xs text-muted-foreground">Ask for confirmation before sending an email with no subject line</p>
          </div>
        </label>
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Undo send</p>
            <p className="text-xs text-muted-foreground">Hold each send for a few seconds so you can undo it</p>
          </div>
          <select
            className="field h-10 px-3 text-sm"
            value={undoSeconds}
            aria-label="Undo send window"
            onChange={(e) => handleUndoChange(Number(e.target.value))}
          >
            <option value={0}>Off</option>
            <option value={5}>5 seconds</option>
            <option value={10}>10 seconds</option>
            <option value={30}>30 seconds</option>
          </select>
        </div>
      </CardContent>
    </Card>
  );
}

interface ProfileTabProps {
  user: User | null;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

export function ProfileTab({ user, onError, onSuccess }: ProfileTabProps) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(user?.name || "");
  const [signatureHtml, setSignatureHtml] = useState(user?.signature_html || "");
  const [savingSignature, setSavingSignature] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const {
    progress: syncProgress,
    result: syncResult,
    error: syncError,
    isRunning: syncing,
    startSync,
  } = useSyncJob();

  useEffect(() => {
    if (!user) return;
    setName(user.name);
    setSignatureHtml(user.signature_html || "");
  }, [user]);

  async function handleUpdateProfile(e: React.FormEvent) {
    e.preventDefault();
    onError("");
    onSuccess("");
    setSaving(true);
    try {
      await api.patch("/api/users/me", { name });
      queryClient.invalidateQueries({ queryKey: queryKeys.users.me() });
      onSuccess("Profile updated");
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to update");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSignature() {
    onError("");
    onSuccess("");
    setSavingSignature(true);
    try {
      const result = await api.patch<{ signature_html: string }>("/api/users/me/signature", {
        signature_html: signatureHtml,
      });
      setSignatureHtml(result.signature_html);
      queryClient.invalidateQueries({ queryKey: queryKeys.users.me() });
      onSuccess("Signature saved");
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to save signature");
    } finally {
      setSavingSignature(false);
    }
  }

  async function handleUpdatePassword(e: React.FormEvent) {
    e.preventDefault();
    onError("");
    onSuccess("");

    const pwError = validatePassword(newPassword);
    if (pwError) {
      onError(pwError);
      return;
    }

    setSavingPassword(true);
    try {
      await api.patch("/api/users/me/password", {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      onSuccess("Password updated");
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to update");
    } finally {
      setSavingPassword(false);
    }
  }

  function handleSync() {
    onError("");
    startSync();
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>Update your personal information</CardDescription>
        </CardHeader>
        <form onSubmit={handleUpdateProfile}>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="settings-email" className="text-sm font-medium">Email</label>
              <Input id="settings-email" value={user?.email || ""} disabled />
            </div>
            <div className="space-y-2">
              <label htmlFor="settings-name" className="text-sm font-medium">Name</label>
              <Input
                id="settings-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={255}
              />
            </div>
          </CardContent>
          <CardFooter>
            <Button disabled={saving}>
              {saving ? <Spinner className="mr-2" /> : null}
              Save
            </Button>
          </CardFooter>
        </form>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Signature</CardTitle>
          <CardDescription>
            Added to the end of new messages and replies. Leave empty for no signature.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div>
            <Suspense fallback={<div className="min-h-[160px] flex items-center justify-center border"><Spinner className="h-5 w-5" /></div>}>
              <TipTapEditor
                content={signatureHtml}
                onChange={(html) => setSignatureHtml(html)}
                placeholder="Write your signature..."
              />
            </Suspense>
          </div>
        </CardContent>
        <CardFooter>
          <Button disabled={savingSignature} onClick={handleSaveSignature} type="button">
            {savingSignature ? <Spinner className="mr-2" /> : null}
            Save signature
          </Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Password</CardTitle>
          <CardDescription>Change your password</CardDescription>
        </CardHeader>
        <form onSubmit={handleUpdatePassword}>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="settings-current-password" className="text-sm font-medium">Current password</label>
              <Input
                id="settings-current-password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="settings-new-password" className="text-sm font-medium">New password</label>
              <Input
                id="settings-new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                required
              />
              <p className="text-xs text-muted-foreground">
                Must include uppercase, lowercase, and a number
              </p>
            </div>
          </CardContent>
          <CardFooter>
            <Button disabled={savingPassword}>
              {savingPassword ? <Spinner className="mr-2" /> : null}
              Update password
            </Button>
          </CardFooter>
        </form>
      </Card>

      <NotificationsCard />
      <PrivacyCard />
      <ComposeCard initialUndoSeconds={user?.undo_send_seconds} />

      <Card>
        <CardHeader>
          <CardTitle>Email Sync</CardTitle>
          <CardDescription>
            Re-import emails from Resend. Safe to run multiple times - duplicates are skipped.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {syncError && (
            <div className="notice p-3 text-sm text-destructive">
              {syncError}
            </div>
          )}
          {syncProgress && (syncProgress.phase === "scanning" || syncProgress.phase === "pending") && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner /> {syncProgress.message}
            </div>
          )}
          {syncProgress && syncProgress.phase === "importing" && syncProgress.total > 0 && (
            <div className="space-y-2">
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>Importing...</span>
                <span>{syncProgress.imported} / {syncProgress.total}</span>
              </div>
              <div data-slot="progress-track">
                <div
                  data-slot="progress-indicator"
                  className="h-full bg-ink transition-all duration-300 ease-out"
                  style={{ width: `${Math.round((syncProgress.imported / syncProgress.total) * 100)}%` }}
                />
              </div>
            </div>
          )}
          {syncResult && (
            <div className="notice text-success space-y-1 p-4">
              <p className="text-sm text-success">
                Imported <strong>{syncResult.sent_count}</strong> sent and{" "}
                <strong>{syncResult.received_count}</strong> received emails
              </p>
              <p className="text-sm text-success">
                Created <strong>{syncResult.thread_count}</strong> threads
              </p>
              <p className="text-sm text-success">
                Discovered <strong>{syncResult.address_count}</strong> addresses
              </p>
            </div>
          )}
        </CardContent>
        <CardFooter>
          <Button onClick={handleSync} disabled={syncing}>
            {syncing ? <><Spinner className="mr-2" /> Syncing...</> : "Sync emails"}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
