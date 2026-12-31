"use client";

import { useState, useEffect } from "react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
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
import { Badge } from "@/components/ui/badge";
import type { User } from "@/lib/types";

interface BounceEntry {
  id: string;
  address: string;
  reason: string;
  created_at: string;
  expires_at: string;
}

function BouncesCard() {
  const [bounces, setBounces] = useState<BounceEntry[]>([]);
  const [expiryDays, setExpiryDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ bounces: BounceEntry[]; expiry_days: number }>("/api/bounces")
      .then((data) => {
        setBounces(data.bounces || []);
        setExpiryDays(data.expiry_days || 30);
      })
      .catch(() => toast.error("Failed to load blocked addresses"))
      .finally(() => setLoading(false));
  }, []);

  async function handleRemove(id: string) {
    setRemoving(id);
    try {
      await api.delete(`/api/bounces/${id}`);
      setBounces((prev) => prev.filter((b) => b.id !== id));
      toast.success("Address unblocked");
    } catch {
      toast.error("Failed to unblock address");
    } finally {
      setRemoving(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Blocked Addresses</CardTitle>
        <CardDescription>
          Addresses that bounced. Sends to these addresses are blocked for {expiryDays} days. An inbound email from a blocked address also unblocks it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> Loading...
          </div>
        ) : bounces.length === 0 ? (
          <p className="text-sm text-muted-foreground">No blocked addresses.</p>
        ) : (
          <div className="space-y-2">
            {bounces.map((b) => (
              <div key={b.id} className="flex items-center gap-3 border-t py-2.5 text-sm">
                <span className="font-mono truncate">{b.address}</span>
                <Badge variant="outline">{b.reason || "bounce"}</Badge>
                <span className="ml-auto text-xs text-muted-foreground shrink-0">
                  until {new Date(b.expires_at).toLocaleDateString()}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs shrink-0"
                  onClick={() => handleRemove(b.id)}
                  disabled={removing === b.id}
                >
                  {removing === b.id ? <Spinner className="h-3 w-3" /> : "Unblock"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

interface OrganizationTabProps {
  user: User | null;
  commercial: boolean;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

export function OrganizationTab({ user, commercial, onError, onSuccess }: OrganizationTabProps) {
  const [orgName, setOrgName] = useState("");
  const [orgResendKey, setOrgResendKey] = useState("");
  const [apiKeyStatus, setApiKeyStatus] = useState("unknown");
  const [apiKeyCheckedAt, setApiKeyCheckedAt] = useState<string | null>(null);
  const [orgResendRPS, setOrgResendRPS] = useState(2);
  const [orgLoading, setOrgLoading] = useState(true);
  const [savingOrg, setSavingOrg] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [autoPollEnabled, setAutoPollEnabled] = useState(false);
  const [autoPollMinutes, setAutoPollMinutes] = useState(5);
  const [savingAutoPoll, setSavingAutoPoll] = useState(false);
  const [policyForwarding, setPolicyForwarding] = useState(true);
  const [policyAutoReply, setPolicyAutoReply] = useState(true);
  const [policyExternal, setPolicyExternal] = useState(true);

  useEffect(() => {
    setOrgLoading(true);
    api
      .get<{
        name: string;
        has_api_key: boolean;
        api_key_status?: string;
        api_key_checked_at?: string | null;
        resend_rps: number;
        auto_poll_enabled?: boolean;
        auto_poll_interval?: number;
        forwarding_enabled?: boolean;
        auto_reply_enabled?: boolean;
        external_forwarding_allowed?: boolean;
      }>("/api/orgs/settings")
      .then((data) => {
        setOrgName(data.name || "");
        setOrgResendKey(data.has_api_key ? "********" : "");
        setApiKeyStatus(data.api_key_status || "unknown");
        setApiKeyCheckedAt(data.api_key_checked_at || null);
        setOrgResendRPS(data.resend_rps || 2);
        if (data.auto_poll_enabled !== undefined) setAutoPollEnabled(data.auto_poll_enabled);
        if (data.auto_poll_interval !== undefined) setAutoPollMinutes(Math.round(data.auto_poll_interval / 60));
        setPolicyForwarding(data.forwarding_enabled !== false);
        setPolicyAutoReply(data.auto_reply_enabled !== false);
        setPolicyExternal(data.external_forwarding_allowed !== false);
      })
      .catch(() => {
        // handled
      })
      .finally(() => setOrgLoading(false));
  }, []);

  async function handleSaveOrgSettings(e: React.FormEvent) {
    e.preventDefault();
    onError("");
    onSuccess("");

    if (!orgResendRPS || orgResendRPS < 1 || orgResendRPS > 100) {
      onError("Rate limit must be between 1 and 100");
      return;
    }

    setSavingOrg(true);
    try {
      const payload: Record<string, unknown> = { name: orgName, resend_rps: orgResendRPS };
      if (orgResendKey && orgResendKey !== "********") {
        payload.api_key = orgResendKey;
      }
      await api.patch("/api/orgs/settings", payload);
      onSuccess("Organization settings updated");
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to update");
    } finally {
      setSavingOrg(false);
    }
  }

  async function handleTogglePolicy(
    field: "forwarding_enabled" | "auto_reply_enabled" | "external_forwarding_allowed",
    value: boolean
  ) {
    const setters = {
      forwarding_enabled: setPolicyForwarding,
      auto_reply_enabled: setPolicyAutoReply,
      external_forwarding_allowed: setPolicyExternal,
    };
    setters[field](value);
    try {
      await api.patch("/api/orgs/settings", { [field]: value });
    } catch (err) {
      setters[field](!value);
      onError(err instanceof ApiError ? err.message : "Failed to update policy");
    }
  }

  async function handleSaveAutoPoll(e: React.FormEvent) {
    e.preventDefault();
    onError("");
    onSuccess("");

    const intervalSeconds = autoPollMinutes * 60;
    if (autoPollEnabled && (intervalSeconds < 120 || intervalSeconds > 3600)) {
      onError("Poll interval must be between 2 and 60 minutes");
      return;
    }

    setSavingAutoPoll(true);
    try {
      await api.patch("/api/orgs/settings", {
        auto_poll_enabled: autoPollEnabled,
        auto_poll_interval: intervalSeconds,
      });
      toast.success("Auto-sync settings updated");
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to update");
    } finally {
      setSavingAutoPoll(false);
    }
  }

  async function handleDeleteOrg() {
    if (deleteConfirmText !== "DELETE") return;
    onError("");
    onSuccess("");
    try {
      await api.delete("/api/orgs");
      window.location.href = "/login";
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to delete organization");
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Organization</CardTitle>
          <CardDescription>Manage your organization settings</CardDescription>
        </CardHeader>
        {orgLoading ? (
          <CardContent>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner /> Loading...
            </div>
          </CardContent>
        ) : (
          <form onSubmit={handleSaveOrgSettings}>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <label htmlFor="org-name" className="text-sm font-medium">Organization Name</label>
                <Input
                  id="org-name"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="My Organization"
                  maxLength={255}
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <label htmlFor="org-resend-key" className="text-sm font-medium">Resend API Key</label>
                  {apiKeyStatus === "invalid" && (
                    <Badge variant="destructive">Key invalid</Badge>
                  )}
                  {apiKeyStatus === "valid" && (
                    <Badge variant="secondary">Key OK</Badge>
                  )}
                </div>
                <Input
                  id="org-resend-key"
                  type="password"
                  value={orgResendKey}
                  onChange={(e) => setOrgResendKey(e.target.value)}
                  placeholder="re_..."
                />
                <p className="text-xs text-muted-foreground">
                  Enter a new key to replace the existing one. Leave unchanged to keep current key.
                  {apiKeyCheckedAt && ` Last checked ${new Date(apiKeyCheckedAt).toLocaleString()}.`}
                </p>
                {apiKeyStatus === "invalid" && (
                  <p className="text-xs text-destructive">
                    Resend rejected this key. Sending and receiving are stopped until you save a valid key.
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <label htmlFor="org-resend-rps" className="text-sm font-medium">Resend API Rate Limit</label>
                <div className="flex items-center gap-2">
                  <Input
                    id="org-resend-rps"
                    type="number"
                    min={1}
                    max={100}
                    value={orgResendRPS}
                    onChange={(e) => setOrgResendRPS(parseInt(e.target.value) || 2)}
                    className="w-24"
                  />
                  <span className="text-sm text-muted-foreground">requests/second</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Default is 2 (Resend&apos;s standard limit). Contact Resend to request a higher limit before changing this value.
                </p>
              </div>
            </CardContent>
            <CardFooter>
              <Button disabled={savingOrg}>
                {savingOrg ? <Spinner className="mr-2" /> : null}
                Save
              </Button>
            </CardFooter>
          </form>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Rules Policy</CardTitle>
          <CardDescription>
            Control which automation users can set up in the Rules tab.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={policyForwarding}
              onChange={(e) => handleTogglePolicy("forwarding_enabled", e.target.checked)}
            />
            <div>
              <p className="text-sm font-medium">Allow forwarding rules</p>
              <p className="text-xs text-muted-foreground">Users can forward alias mail to other addresses</p>
            </div>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={policyExternal}
              disabled={!policyForwarding}
              onChange={(e) => handleTogglePolicy("external_forwarding_allowed", e.target.checked)}
            />
            <div>
              <p className="text-sm font-medium">Allow external forwarding targets</p>
              <p className="text-xs text-muted-foreground">Off: forwards can only target addresses on your own domains</p>
            </div>
          </label>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={policyAutoReply}
              onChange={(e) => handleTogglePolicy("auto_reply_enabled", e.target.checked)}
            />
            <div>
              <p className="text-sm font-medium">Allow auto-replies</p>
              <p className="text-xs text-muted-foreground">Users can set out-of-office and acknowledgment replies</p>
            </div>
          </label>
        </CardContent>
      </Card>

      {!commercial && (
        <Card>
          <form onSubmit={handleSaveAutoPoll}>
            <CardHeader>
              <CardTitle>Auto-Sync</CardTitle>
              <CardDescription>
                Automatically check for new emails when webhooks aren&apos;t available (e.g. localhost development)
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={autoPollEnabled}
                  onChange={(e) => setAutoPollEnabled(e.target.checked)}
                />
                <div>
                  <p className="text-sm font-medium">Enable automatic email polling</p>
                  <p className="text-xs text-muted-foreground">Periodically fetch new emails from Resend</p>
                </div>
              </label>
              {autoPollEnabled && (
                <div className="space-y-2">
                  <label className="text-sm font-medium">Poll interval</label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={2}
                      max={60}
                      value={autoPollMinutes}
                      onChange={(e) => setAutoPollMinutes(parseInt(e.target.value) || 5)}
                      className="w-24"
                    />
                    <span className="text-sm text-muted-foreground">minutes</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    How often to check for new emails (2-60 minutes)
                  </p>
                </div>
              )}
            </CardContent>
            <CardFooter>
              <Button disabled={savingAutoPoll}>
                {savingAutoPoll ? <Spinner className="mr-2" /> : null}
                Save
              </Button>
            </CardFooter>
          </form>
        </Card>
      )}

      <BouncesCard />

      {user?.is_owner && (
        <Card>
          <CardHeader>
            <CardTitle className="text-destructive">Danger Zone</CardTitle>
            <CardDescription>
              Permanently delete this organization. All users will be disabled and domains removed.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!showDeleteConfirm ? (
              <Button variant="destructive" onClick={() => setShowDeleteConfirm(true)}>
                Delete Organization
              </Button>
            ) : (
              <div className="space-y-3 text-sm">
                <div className="bg-plate-2 p-3 space-y-1">
                  <p className="font-medium text-destructive">This will immediately:</p>
                  <ul className="list-disc list-inside text-muted-foreground space-y-0.5">
                    <li>Cancel your subscription</li>
                    <li>Enter a 7-day grace period, then disable all access</li>
                    <li>Cancel all pending outbound emails</li>
                    <li>Disable all user accounts</li>
                  </ul>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="org-delete-confirm" className="text-sm font-medium">Type DELETE to confirm</label>
                  <Input
                    id="org-delete-confirm"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="DELETE"
                    className="font-mono"
                  />
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="destructive"
                    disabled={deleteConfirmText !== "DELETE"}
                    onClick={handleDeleteOrg}
                  >
                    Permanently Delete
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setShowDeleteConfirm(false);
                      setDeleteConfirmText("");
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
