"use client";

import { useState, useEffect } from "react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { useDomains } from "@/contexts/domain-context";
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
import { Check, Minus, RefreshCw, Trash2 } from "lucide-react";
import type { Domain, User } from "@/lib/types";
import type { DiscoveredDomain, SettingsFeedbackProps } from "./types";

function WebhookHealthCard() {
  const [health, setHealth] = useState<{ has_webhook?: boolean; last_webhook_at?: string | null } | null>(null);

  useEffect(() => {
    api
      .get<{ has_webhook?: boolean; last_webhook_at?: string | null }>("/api/orgs/settings")
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  if (!health) return null;

  const last = health.last_webhook_at ? new Date(health.last_webhook_at) : null;
  const stale = last ? Date.now() - last.getTime() > 24 * 60 * 60 * 1000 : true;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Webhook Health</CardTitle>
        <CardDescription>
          Resend delivers new mail to this app through a webhook. Without a live webhook the app falls back to slower polling.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <div className="flex items-center gap-2">
          <span className="font-medium">Registered:</span>
          {health.has_webhook ? (
            <Badge variant="default">Yes</Badge>
          ) : (
            <Badge variant="destructive">No</Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="font-medium">Last received:</span>
          {last ? (
            <span className={stale ? "text-destructive" : "text-muted-foreground"}>
              {last.toLocaleString()}
            </span>
          ) : (
            <span className="text-muted-foreground">never</span>
          )}
        </div>
        {health.has_webhook && stale && (
          <p className="text-xs text-muted-foreground">
            No webhook received in the last 24 hours. If new mail is late, re-register the webhook above.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

interface DomainsTabProps extends SettingsFeedbackProps {
  user: User | null;
  allDomains: Domain[];
  setAllDomains: React.Dispatch<React.SetStateAction<Domain[]>>;
  discoveredDomains: DiscoveredDomain[];
  setDiscoveredDomains: React.Dispatch<React.SetStateAction<DiscoveredDomain[]>>;
}

export function DomainsTab({
  user,
  allDomains,
  setAllDomains,
  discoveredDomains,
  setDiscoveredDomains,
  onError,
  onSuccess,
  onConfirm,
}: DomainsTabProps) {
  const { refreshDomains } = useDomains();
  const isAdmin = user?.role === "admin";
  const [visibleIds, setVisibleIds] = useState<Set<string>>(
    () => new Set(allDomains.filter((d) => !d.hidden).map((d) => d.id))
  );
  const [savingDomains, setSavingDomains] = useState(false);
  const [refreshingDomains, setRefreshingDomains] = useState(false);
  const [newDomainName, setNewDomainName] = useState("");
  const [addingDomain, setAddingDomain] = useState(false);
  const [verifyingDomain, setVerifyingDomain] = useState<string | null>(null);
  const [reregisteringWebhook, setReregisteringWebhook] = useState(false);
  const [deletingDomain, setDeletingDomain] = useState<string | null>(null);
  const [dismissingDomain, setDismissingDomain] = useState<string | null>(null);

  useEffect(() => {
    setVisibleIds(new Set(allDomains.filter((d) => !d.hidden).map((d) => d.id)));
  }, [allDomains]);

  useEffect(() => {
    if (!isAdmin) return;
    const pending = allDomains.filter((d) => d.status === "pending");
    if (pending.length === 0) return;
    const interval = setInterval(async () => {
      for (const d of pending) {
        try {
          const result = await api.post<{ status: string; dns_records: unknown }>(`/api/domains/${d.id}/verify`);
          if (result.status !== d.status) {
            setAllDomains((prev) =>
              prev.map((x) =>
                x.id === d.id
                  ? { ...x, status: result.status as Domain["status"], dns_records: result.dns_records }
                  : x
              )
            );
            if (result.status === "active" || result.status === "verified") {
              toast.success(`Domain ${d.domain} is verified.`);
              refreshDomains();
            }
          }
        } catch {
          // Quiet — this is a background recheck.
        }
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [isAdmin, allDomains, setAllDomains, refreshDomains]);

  async function handleRefreshDomains() {
    onError("");
    setRefreshingDomains(true);
    try {
      const data = await api.post<Domain[]>("/api/domains/sync");
      setAllDomains(data);
      setVisibleIds(new Set(data.filter((d) => !d.hidden).map((d) => d.id)));
      onSuccess("Domains refreshed from Resend");
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to refresh domains");
    } finally {
      setRefreshingDomains(false);
    }
  }

  async function handleSaveDomainVisibility() {
    onError("");
    setSavingDomains(true);
    try {
      await api.patch("/api/domains/visibility", {
        visible: Array.from(visibleIds),
      });
      await refreshDomains();
      onSuccess("Domain visibility updated");
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to save");
    } finally {
      setSavingDomains(false);
    }
  }

  async function addDomain(name: string) {
    onError("");
    onSuccess("");
    setAddingDomain(true);
    try {
      const result = await api.post<Domain>("/api/domains", { domain: name });
      setAllDomains((prev) => [...prev, result]);
      if (!result.hidden) {
        setVisibleIds((prev) => new Set(prev).add(result.id));
      }
      setNewDomainName("");
      setDiscoveredDomains((prev) => prev.filter((d) => d.domain !== name));
      await refreshDomains();
      onSuccess("Domain added. Configure DNS records below, then verify.");
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to add domain");
    } finally {
      setAddingDomain(false);
    }
  }

  async function handleAddDomain(e: React.FormEvent) {
    e.preventDefault();
    if (!newDomainName) return;
    await addDomain(newDomainName);
  }

  async function handleVerifyDomain(domainId: string) {
    onError("");
    onSuccess("");
    setVerifyingDomain(domainId);
    try {
      const result = await api.post<{ status: string; dns_records: unknown }>(`/api/domains/${domainId}/verify`);
      setAllDomains((prev) =>
        prev.map((d) =>
          d.id === domainId
            ? { ...d, status: result.status as Domain["status"], dns_records: result.dns_records }
            : d
        )
      );
      if (result.status === "verified" || result.status === "active") {
        await refreshDomains();
        onSuccess("Domain verified!");
      } else {
        onSuccess(`Domain status: ${result.status}. DNS records may still be propagating.`);
      }
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to verify domain");
    } finally {
      setVerifyingDomain(null);
    }
  }

  async function handleReorderDomain(domainId: string, direction: "up" | "down") {
    const idx = allDomains.findIndex((d) => d.id === domainId);
    if (idx < 0) return;
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= allDomains.length) return;

    const updated = [...allDomains];
    [updated[idx], updated[swapIdx]] = [updated[swapIdx], updated[idx]];
    setAllDomains(updated);

    try {
      await api.patch("/api/domains/reorder", {
        order: updated.map((d, i) => ({ id: d.id, order: i })),
      });
      await refreshDomains();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to reorder");
      setAllDomains(allDomains);
    }
  }

  function handleReregisterWebhook() {
    onConfirm({
      title: "Re-register webhook",
      description: "Re-register the webhook endpoint with Resend? This will create a new webhook.",
      confirmLabel: "Re-register",
      destructive: false,
      onConfirm: async () => {
        onError("");
        onSuccess("");
        setReregisteringWebhook(true);
        try {
          if (!allDomains[0]?.id) return;
          await api.post(`/api/domains/${allDomains[0].id}/webhook`);
          onSuccess("Webhook re-registered successfully");
        } catch (err) {
          onError(err instanceof ApiError ? err.message : "Failed to re-register webhook");
        } finally {
          setReregisteringWebhook(false);
        }
      },
    });
  }

  function handleDeleteDomain(domainId: string) {
    onConfirm({
      title: "Remove domain",
      description: "Remove this domain? This also removes it from Resend, deactivates its aliases and their user assignments, and hides its emails from the app.",
      confirmLabel: "Remove",
      destructive: true,
      onConfirm: async () => {
        onError("");
        onSuccess("");
        setDeletingDomain(domainId);
        try {
          await api.delete(`/api/domains/${domainId}`);
          setAllDomains((prev) => prev.filter((d) => d.id !== domainId));
          setVisibleIds((prev) => {
            const next = new Set(prev);
            next.delete(domainId);
            return next;
          });
          await refreshDomains();
          onSuccess("Domain removed");
        } catch (err) {
          onError(err instanceof ApiError ? err.message : "Failed to remove domain");
        } finally {
          setDeletingDomain(null);
        }
      },
    });
  }

  return (
    <div className="space-y-6">
      {isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle>Add Domain</CardTitle>
            <CardDescription>Add a new domain via Resend</CardDescription>
          </CardHeader>
          <form onSubmit={handleAddDomain}>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-2">
                <Input
                  value={newDomainName}
                  onChange={(e) => setNewDomainName(e.target.value)}
                  placeholder="example.com"
                  aria-label="Domain name"
                  required
                  maxLength={253}
                />
                <Button disabled={addingDomain} type="submit">
                  {addingDomain ? <Spinner className="mr-2" /> : null}
                  Add
                </Button>
              </div>
            </CardContent>
          </form>
        </Card>
      )}

      {isAdmin && discoveredDomains.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Found in Resend</CardTitle>
            <CardDescription>
              These domains exist in your Resend account but haven&apos;t been added yet.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {discoveredDomains.map((dd) => (
              <div key={dd.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-2.5">
                <span className="text-sm font-medium">{dd.domain}</span>
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={addingDomain}
                    onClick={() => addDomain(dd.domain)}
                  >
                    Add
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs text-muted-foreground"
                    disabled={dismissingDomain === dd.id}
                    onClick={async () => {
                      setDismissingDomain(dd.id);
                      try {
                        await api.post(`/api/domains/discovered/${dd.id}/dismiss`);
                        setDiscoveredDomains((prev) => prev.filter((d) => d.id !== dd.id));
                      } catch (err) {
                        onError(err instanceof ApiError ? err.message : "Failed to dismiss domain");
                      } finally {
                        setDismissingDomain(null);
                      }
                    }}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Domains</CardTitle>
          <CardDescription>
            Manage domains, configure DNS, and control sidebar visibility.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                if (!isAdmin) return;
                if (visibleIds.size > 0) {
                  setVisibleIds(new Set());
                } else {
                  setVisibleIds(new Set(allDomains.map((d) => d.id)));
                }
              }}
              disabled={!isAdmin}
              className="flex items-center gap-3 text-sm text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <div
                className={`h-4 w-4 border flex items-center justify-center transition-colors ${
                  visibleIds.size === allDomains.length
                    ? "border-ink bg-ink"
                    : visibleIds.size > 0
                      ? "border-ink bg-ink"
                      : "border-muted-foreground"
                }`}
              >
                {visibleIds.size === allDomains.length ? (
                  <Check className="h-3 w-3 text-ink-letter" />
                ) : visibleIds.size > 0 ? (
                  <Minus className="h-3 w-3 text-ink-letter" />
                ) : null}
              </div>
              <span>
                {visibleIds.size} of {allDomains.length} active
              </span>
            </button>
            {isAdmin && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleRefreshDomains}
                disabled={refreshingDomains}
              >
                {refreshingDomains ? (
                  <Spinner className="mr-2" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 mr-2" />
                )}
                Refresh
              </Button>
            )}
          </div>
          {allDomains.map((d, idx) => {
            const active = visibleIds.has(d.id);
            const dnsRecords = Array.isArray(d.dns_records)
              ? (d.dns_records as { type: string; name: string; value: string; status?: string }[])
              : [];
            const needsVerify = d.status === "pending" || d.status === "disconnected";
            return (
              <div key={d.id} className={`space-y-2 border-t py-3 transition-opacity ${active ? "" : "opacity-60"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        if (!isAdmin) return;
                        setVisibleIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(d.id)) next.delete(d.id);
                          else next.add(d.id);
                          return next;
                        });
                      }}
                      disabled={!isAdmin}
                      className="shrink-0"
                    >
                      <div className={`h-4 w-4 border flex items-center justify-center transition-colors ${active ? "border-ink bg-ink" : "border-input"}`}>
                        {active && <Check className="h-3 w-3 text-ink-letter" />}
                      </div>
                    </button>
                    <span className="font-medium text-sm">{d.domain}</span>
                    <Badge variant={d.status === "active" ? "default" : d.status === "verified" ? "secondary" : d.status === "disconnected" ? "destructive" : "warning"}>
                      {d.status}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-1">
                    {isAdmin && idx > 0 && (
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleReorderDomain(d.id, "up")} title="Move up">
                        <span className="text-xs">↑</span>
                      </Button>
                    )}
                    {isAdmin && idx < allDomains.length - 1 && (
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleReorderDomain(d.id, "down")} title="Move down">
                        <span className="text-xs">↓</span>
                      </Button>
                    )}
                    {isAdmin && needsVerify && (
                      <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => handleVerifyDomain(d.id)} disabled={verifyingDomain === d.id}>
                        {verifyingDomain === d.id ? <Spinner className="mr-1 h-3 w-3" /> : null}
                        Verify
                      </Button>
                    )}
                    {isAdmin && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive hover:text-destructive"
                        aria-label={`Remove ${d.domain}`}
                        onClick={() => handleDeleteDomain(d.id)}
                        disabled={deletingDomain === d.id}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
                {needsVerify && dnsRecords.length > 0 && (
                  <div className="text-xs space-y-1 bg-plate p-3">
                    <p className="font-medium text-muted-foreground">DNS Records to configure:</p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left">
                        <thead>
                          <tr className="text-muted-foreground">
                            <th className="pr-3 py-0.5">Type</th>
                            <th className="pr-3 py-0.5">Name</th>
                            <th className="pr-3 py-0.5">Value</th>
                            <th className="py-0.5">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {dnsRecords.map((rec, ri) => (
                            <tr key={ri}>
                              <td className="pr-3 py-0.5 font-mono">{rec.type}</td>
                              <td className="pr-3 py-0.5 font-mono truncate max-w-[120px]">{rec.name}</td>
                              <td className="pr-3 py-0.5 font-mono truncate max-w-[200px]">{rec.value}</td>
                              <td className="py-0.5">{rec.status || "-"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {allDomains.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No domains found. Click Refresh to sync from Resend.
            </p>
          )}
        </CardContent>
        <CardFooter className="flex gap-2">
          <Button
            onClick={handleSaveDomainVisibility}
            disabled={savingDomains || !isAdmin || visibleIds.size === 0}
          >
            {savingDomains ? <Spinner className="mr-2" /> : null}
            Save Visibility
          </Button>
          {isAdmin && (
            <Button
              variant="outline"
              onClick={handleReregisterWebhook}
              disabled={reregisteringWebhook || allDomains.length === 0}
            >
              {reregisteringWebhook ? <Spinner className="mr-2" /> : null}
              Re-register Webhook
            </Button>
          )}
        </CardFooter>
      </Card>

      <WebhookHealthCard />
    </div>
  );
}
