"use client";

import { useState, useEffect, useCallback } from "react";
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
import { Trash2 } from "lucide-react";

interface RuleAlias {
  id: string;
  address: string;
}

interface ForwardingRule {
  id: string;
  alias_id: string;
  alias_address: string;
  forward_to: string;
  enabled: boolean;
}

interface AutoReply {
  id: string;
  alias_id: string;
  alias_address: string;
  subject: string;
  body_plain: string;
  body_html: string;
  starts_at?: string;
  ends_at?: string;
  enabled: boolean;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function toDateTimeLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function RulesTab({ isAdmin }: { isAdmin: boolean }) {
  const [aliases, setAliases] = useState<RuleAlias[]>([]);
  const [rules, setRules] = useState<ForwardingRule[]>([]);
  const [replies, setReplies] = useState<AutoReply[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [ruleAliasId, setRuleAliasId] = useState("");
  const [ruleTarget, setRuleTarget] = useState("");
  const [savingRule, setSavingRule] = useState(false);

  const [arAliasId, setArAliasId] = useState("");
  const [arSubject, setArSubject] = useState("");
  const [arBody, setArBody] = useState("");
  const [arStarts, setArStarts] = useState("");
  const [arEnds, setArEnds] = useState("");
  const [savingReply, setSavingReply] = useState(false);
  const [deletingRuleId, setDeletingRuleId] = useState<string | null>(null);
  const [deletingReplyId, setDeletingReplyId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [aliasData, ruleData, replyData] = await Promise.all([
        api.get<RuleAlias[]>(isAdmin ? "/api/aliases" : "/api/users/me/aliases"),
        api.get<ForwardingRule[]>("/api/forwarding-rules"),
        api.get<AutoReply[]>("/api/auto-replies"),
      ]);
      setAliases(aliasData);
      setRules(ruleData);
      setReplies(replyData);
      setError("");
    } catch {
      setError("Failed to load rules");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    reload();
  }, [reload]);

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    if (!ruleAliasId || !ruleTarget) return;
    setSavingRule(true);
    setError("");
    try {
      await api.post("/api/forwarding-rules", { alias_id: ruleAliasId, forward_to: ruleTarget.trim() });
      setRuleTarget("");
      toast.success("Forwarding rule added");
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add rule");
    } finally {
      setSavingRule(false);
    }
  }

  async function handleToggleRule(rule: ForwardingRule) {
    try {
      await api.patch(`/api/forwarding-rules/${rule.id}`, { enabled: !rule.enabled });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled: !r.enabled } : r)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update rule");
    }
  }

  async function handleDeleteRule(ruleId: string) {
    setDeletingRuleId(ruleId);
    try {
      await api.delete(`/api/forwarding-rules/${ruleId}`);
      setRules((prev) => prev.filter((r) => r.id !== ruleId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete rule");
    } finally {
      setDeletingRuleId(null);
    }
  }

  async function handleSaveReply(e: React.FormEvent) {
    e.preventDefault();
    if (!arAliasId || !arBody.trim()) return;
    setSavingReply(true);
    setError("");
    try {
      const escapedBody = escapeHtml(arBody.trim());
      await api.post("/api/auto-replies", {
        alias_id: arAliasId,
        subject: arSubject,
        body_html: `<p>${escapedBody.split("\n\n").join("</p><p>")}</p>`.replace(/\n/g, "<br>"),
        body_plain: arBody.trim(),
        starts_at: arStarts ? new Date(arStarts).toISOString() : null,
        ends_at: arEnds ? new Date(arEnds).toISOString() : null,
        enabled: true,
      });
      setArSubject("");
      setArBody("");
      setArStarts("");
      setArEnds("");
      toast.success("Auto-reply saved");
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save auto-reply");
    } finally {
      setSavingReply(false);
    }
  }

  async function handleDeleteReply(replyId: string) {
    setDeletingReplyId(replyId);
    try {
      await api.delete(`/api/auto-replies/${replyId}`);
      setReplies((prev) => prev.filter((r) => r.id !== replyId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete auto-reply");
    } finally {
      setDeletingReplyId(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner /> Loading rules...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="notice p-3 text-sm text-destructive">{error}</div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Forwarding</CardTitle>
          <CardDescription>
            Forward inbound mail for an alias to another address. You can add rules
            for {isAdmin ? "any alias" : "aliases assigned to you"}.
          </CardDescription>
        </CardHeader>
        <form onSubmit={handleAddRule}>
          <CardContent className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                className="field h-10 px-3 text-sm flex-1"
                value={ruleAliasId}
                onChange={(e) => setRuleAliasId(e.target.value)}
                aria-label="Alias to forward"
                required
              >
                <option value="">Select alias...</option>
                {aliases.map((a) => (
                  <option key={a.id} value={a.id}>{a.address}</option>
                ))}
              </select>
              <Input
                type="email"
                placeholder="Forward to..."
                value={ruleTarget}
                onChange={(e) => setRuleTarget(e.target.value)}
                className="flex-1"
                required
              />
              <Button type="submit" disabled={savingRule}>
                {savingRule ? <Spinner className="mr-2" /> : null}
                Add
              </Button>
            </div>

            {rules.length > 0 && (
              <div className="divide-y border-y">
                {rules.map((rule) => (
                  <div key={rule.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                    <div className="min-w-0 text-sm">
                      <span className="font-medium">{rule.alias_address}</span>
                      <span className="text-muted-foreground"> → {rule.forward_to}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={rule.enabled}
                          onChange={() => handleToggleRule(rule)}
                        />
                        Enabled
                      </label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive hover:text-destructive"
                        disabled={deletingRuleId === rule.id}
                        onClick={() => handleDeleteRule(rule.id)}
                        title="Delete rule"
                        aria-label="Delete rule"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </form>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Auto-Reply</CardTitle>
          <CardDescription>
            Send one automatic reply per sender per 24 hours. Useful for out-of-office
            and support acknowledgments.
          </CardDescription>
        </CardHeader>
        <form onSubmit={handleSaveReply}>
          <CardContent className="space-y-3">
            <select
              className="field h-10 w-full px-3 text-sm"
              value={arAliasId}
              onChange={(e) => {
                setArAliasId(e.target.value);
                const existing = replies.find((r) => r.alias_id === e.target.value);
                setArSubject(existing?.subject || "");
                setArBody(existing?.body_plain || "");
                setArStarts(existing?.starts_at ? toDateTimeLocal(existing.starts_at) : "");
                setArEnds(existing?.ends_at ? toDateTimeLocal(existing.ends_at) : "");
              }}
              aria-label="Alias for auto-reply"
              required
            >
              <option value="">Select alias...</option>
              {aliases.map((a) => (
                <option key={a.id} value={a.id}>{a.address}</option>
              ))}
            </select>
            <Input
              placeholder="Subject (empty = Re: original subject)"
              value={arSubject}
              onChange={(e) => setArSubject(e.target.value)}
              maxLength={255}
            />
            <textarea
              className="w-full min-h-[100px] field px-3 py-2 text-sm"
              placeholder="Reply message..."
              value={arBody}
              onChange={(e) => setArBody(e.target.value)}
              required
            />
            <div className="flex flex-col sm:flex-row gap-2">
              <label className="flex-1 text-xs text-muted-foreground">
                Starts (optional)
                <input
                  type="datetime-local"
                  className="mt-1 field h-10 w-full px-3 text-sm text-foreground"
                  value={arStarts}
                  onChange={(e) => setArStarts(e.target.value)}
                />
              </label>
              <label className="flex-1 text-xs text-muted-foreground">
                Ends (optional)
                <input
                  type="datetime-local"
                  className="mt-1 field h-10 w-full px-3 text-sm text-foreground"
                  value={arEnds}
                  onChange={(e) => setArEnds(e.target.value)}
                />
              </label>
            </div>
          </CardContent>
          <CardFooter>
            <Button type="submit" disabled={savingReply}>
              {savingReply ? <Spinner className="mr-2" /> : null}
              Save auto-reply
            </Button>
          </CardFooter>
        </form>

        {replies.length > 0 && (
          <CardContent>
            <div className="divide-y border-y">
              {replies.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                  <div className="min-w-0 text-sm">
                    <span className="font-medium">{r.alias_address}</span>
                    <span className="text-muted-foreground truncate"> — {r.subject || "Re: (original subject)"}</span>
                    {!r.enabled && <span className="ml-2 text-xs text-muted-foreground">(off)</span>}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-destructive hover:text-destructive shrink-0"
                    disabled={deletingReplyId === r.id}
                    onClick={() => handleDeleteReply(r.id)}
                    title="Delete auto-reply"
                    aria-label="Delete auto-reply"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
