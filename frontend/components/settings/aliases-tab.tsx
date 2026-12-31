"use client";

import { useState, useEffect, useCallback, useRef } from "react";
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
import { cn } from "@/lib/utils";
import { Pencil, Star, Trash2, X } from "lucide-react";
import type { Domain, User } from "@/lib/types";
import type { AliasWithUsers, DiscoveredAddress, MyAlias, OrgUser, SettingsFeedbackProps } from "./types";

interface AliasesTabProps extends SettingsFeedbackProps {
  user: User | null;
  allDomains: Domain[];
}

export function AliasesTab({ user, allDomains, onError, onSuccess, onConfirm }: AliasesTabProps) {
  const isAdmin = user?.role === "admin";
  const [aliases, setAliases] = useState<AliasWithUsers[]>([]);
  const [aliasLoading, setAliasLoading] = useState(isAdmin);
  const [aliasError, setAliasError] = useState("");
  const [orgUsers, setOrgUsers] = useState<OrgUser[]>([]);
  const [newAliasLocal, setNewAliasLocal] = useState("");
  const [newAliasDomain, setNewAliasDomain] = useState("");
  const [newAliasName, setNewAliasName] = useState("");
  const [creatingAlias, setCreatingAlias] = useState(false);
  const [expandedAlias, setExpandedAlias] = useState<string | null>(null);
  const [addUserAlias, setAddUserAlias] = useState("");
  const [editingAliasId, setEditingAliasId] = useState<string | null>(null);
  const [editingAliasName, setEditingAliasName] = useState("");
  const editCancelledRef = useRef(false);
  const editSubmittedRef = useRef(false);
  const [discoveredAddresses, setDiscoveredAddresses] = useState<DiscoveredAddress[]>([]);

  const [myAliases, setMyAliases] = useState<MyAlias[]>([]);
  const [myAliasesLoading, setMyAliasesLoading] = useState(!isAdmin);

  const loadAliases = useCallback(async () => {
    setAliasLoading(true);
    setAliasError("");
    try {
      const [aliasData, discoveredData, usersData] = await Promise.all([
        api.get<AliasWithUsers[]>("/api/aliases"),
        api.get<DiscoveredAddress[]>("/api/aliases/discovered"),
        api.get<OrgUser[]>("/api/users").catch(() => []),
      ]);
      setAliases(aliasData);
      setDiscoveredAddresses(discoveredData);
      setOrgUsers(usersData);
    } catch {
      setAliasError("Failed to load aliases");
    } finally {
      setAliasLoading(false);
    }
  }, []);

  const loadMyAliases = useCallback(async () => {
    setMyAliasesLoading(true);
    try {
      const data = await api.get<MyAlias[]>("/api/users/me/aliases");
      setMyAliases(data);
    } catch {
      // handled
    } finally {
      setMyAliasesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      loadAliases();
    } else {
      loadMyAliases();
    }
  }, [isAdmin, loadAliases, loadMyAliases]);

  async function handleCreateAlias(e: React.FormEvent) {
    e.preventDefault();
    if (!newAliasLocal || !newAliasDomain) return;
    onError("");
    onSuccess("");
    setCreatingAlias(true);
    try {
      await api.post("/api/aliases", {
        address: `${newAliasLocal}@${allDomains.find((d) => d.id === newAliasDomain)?.domain}`,
        name: newAliasName,
        domain_id: newAliasDomain,
      });
      setNewAliasLocal("");
      setNewAliasName("");
      onSuccess("Alias created");
      loadAliases();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to create alias");
    } finally {
      setCreatingAlias(false);
    }
  }

  function handleDeleteAlias(aliasId: string) {
    onConfirm({
      title: "Delete alias",
      description: "Delete this alias? Emails will no longer be routed to it.",
      confirmLabel: "Delete",
      destructive: true,
      onConfirm: async () => {
        onError("");
        onSuccess("");
        try {
          await api.delete(`/api/aliases/${aliasId}`);
          onSuccess("Alias deleted");
          loadAliases();
        } catch (err) {
          onError(err instanceof ApiError ? err.message : "Failed to delete alias");
        }
      },
    });
  }

  async function handleUpdateAliasName(aliasId: string, newName: string) {
    if (editCancelledRef.current || editSubmittedRef.current) return;
    editSubmittedRef.current = true;
    onError("");
    try {
      await api.patch(`/api/aliases/${aliasId}`, { name: newName });
      setAliases((prev) =>
        prev.map((a) => (a.id === aliasId ? { ...a, name: newName } : a))
      );
      setEditingAliasId(null);
    } catch (err) {
      editSubmittedRef.current = false;
      onError(err instanceof ApiError ? err.message : "Failed to update alias name");
    }
  }

  async function handleAddUserToAlias(aliasId: string, userId: string) {
    onError("");
    try {
      await api.post(`/api/aliases/${aliasId}/users`, { user_id: userId, can_send_as: true });
      loadAliases();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to add user");
    }
  }

  async function handleRemoveUserFromAlias(aliasId: string, userId: string) {
    onError("");
    try {
      await api.delete(`/api/aliases/${aliasId}/users/${userId}`);
      loadAliases();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to remove user");
    }
  }

  async function handleSetDefault(aliasId: string) {
    onError("");
    try {
      await api.patch(`/api/aliases/${aliasId}/default`);
      onSuccess("Default alias updated");
      loadAliases();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to set default");
    }
  }

  async function handleCreateFromDiscovered(addr: DiscoveredAddress) {
    onError("");
    try {
      await api.post("/api/aliases", {
        address: addr.address,
        name: addr.local_part,
        domain_id: addr.domain_id,
      });
      onSuccess(`Alias ${addr.address} created`);
      loadAliases();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to create alias");
    }
  }

  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>My Aliases</CardTitle>
            <CardDescription>Email aliases assigned to your account</CardDescription>
          </CardHeader>
          <CardContent>
            {myAliasesLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner /> Loading aliases...
              </div>
            ) : myAliases.length === 0 ? (
              <p className="text-sm text-muted-foreground">No aliases assigned to you yet. Ask your admin to add you.</p>
            ) : (
              <div className="divide-y">
                {myAliases.map((a) => (
                  <div key={a.id} className="flex items-center justify-between py-3">
                    <div className="space-y-0.5">
                      <span className="text-sm font-medium">{a.address}</span>
                      {a.name && <p className="text-xs text-muted-foreground">{a.name}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {a.is_default && <Badge variant="secondary" className="text-xs">Default</Badge>}
                      {a.can_send_as && <Badge variant="outline" className="text-xs">Can send</Badge>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {discoveredAddresses.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Discovered Addresses</CardTitle>
            <CardDescription>
              These addresses were found in your email traffic. Create aliases from them with one click.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {discoveredAddresses.map((addr) => (
                <div key={addr.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-3">
                  <div className="space-y-0.5">
                    <span className="text-sm font-medium">{addr.address}</span>
                    <p className="text-xs text-muted-foreground">
                      {addr.email_count} email{addr.email_count !== 1 ? "s" : ""}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleCreateFromDiscovered(addr)}
                  >
                    Create Alias
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Create Alias</CardTitle>
          <CardDescription>Add an email alias for your team to send and receive from</CardDescription>
        </CardHeader>
        <form onSubmit={handleCreateAlias}>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-2">
              <div className="flex-1 space-y-2">
                <label className="text-sm font-medium">Address</label>
                <div className="flex items-center gap-1">
                  <Input
                    value={newAliasLocal}
                    onChange={(e) => setNewAliasLocal(e.target.value.replace(/[^a-zA-Z0-9._%+-]/g, ""))}
                    placeholder="hello"
                    required
                    maxLength={64}
                  />
                  <span className="text-muted-foreground shrink-0">@</span>
                  <select
                    value={newAliasDomain}
                    onChange={(e) => setNewAliasDomain(e.target.value)}
                    required
                    className="h-10 w-full px-3 text-sm"
                  >
                    <option value="">Domain...</option>
                    {allDomains.map((d) => (
                      <option key={d.id} value={d.id}>{d.domain}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Display Name</label>
              <Input
                value={newAliasName}
                onChange={(e) => setNewAliasName(e.target.value)}
                placeholder="e.g. Support, Sales (optional)"
                maxLength={255}
              />
            </div>
          </CardContent>
          <CardFooter>
            <Button disabled={creatingAlias}>
              {creatingAlias ? <Spinner className="mr-2" /> : null}
              Create Alias
            </Button>
          </CardFooter>
        </form>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Aliases</CardTitle>
          <CardDescription>{aliases.length} alias{aliases.length !== 1 ? "es" : ""}</CardDescription>
        </CardHeader>
        <CardContent>
          {aliasLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner /> Loading aliases...
            </div>
          ) : aliasError ? (
            <div className="flex flex-col items-center gap-2 py-4 text-sm">
              <span className="text-destructive">{aliasError}</span>
              <Button variant="outline" size="sm" onClick={loadAliases}>Retry</Button>
            </div>
          ) : aliases.length === 0 ? (
            <p className="text-sm text-muted-foreground">No aliases yet. Create one above.</p>
          ) : (
            <div className="divide-y">
              {allDomains
                .filter((d) => aliases.some((a) => a.domain_id === d.id))
                .map((domain) => (
                  <div key={domain.id} className="py-3">
                    <p className="mb-2 text-[13px] font-bold">
                      {domain.domain}
                    </p>
                    <div className="space-y-2">
                      {aliases
                        .filter((a) => a.domain_id === domain.id)
                        .map((alias) => {
                          const isMyDefault = alias.users?.some((au) => au.user_id === user?.id && au.is_default);
                          return (
                            <div key={alias.id} className="space-y-2 border-t py-3">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <button
                                    onClick={() => handleSetDefault(alias.id)}
                                    title={isMyDefault ? "Default send-from" : "Set as default send-from"}
                                    className="shrink-0"
                                  >
                                    <Star
                                      className={cn(
                                        "h-4 w-4",
                                        isMyDefault
                                          ? "text-ink-text fill-ink-text"
                                          : "text-muted-foreground/40 hover:text-ink-text"
                                      )}
                                    />
                                  </button>
                                  <span className="text-sm font-medium">{alias.address}</span>
                                  {editingAliasId === alias.id ? (
                                    <form
                                      className="flex items-center gap-1"
                                      onSubmit={(ev) => {
                                        ev.preventDefault();
                                        handleUpdateAliasName(alias.id, editingAliasName);
                                      }}
                                    >
                                      <Input
                                        className="h-6 text-xs w-28 px-1"
                                        value={editingAliasName}
                                        onChange={(ev) => setEditingAliasName(ev.target.value)}
                                        placeholder="Display name"
                                        aria-label="Alias display name"
                                        autoFocus
                                        maxLength={255}
                                        onBlur={() => handleUpdateAliasName(alias.id, editingAliasName)}
                                        onKeyDown={(ev) => {
                                          if (ev.key === "Escape") {
                                            ev.preventDefault();
                                            ev.stopPropagation();
                                            editCancelledRef.current = true;
                                            setEditingAliasId(null);
                                          }
                                        }}
                                      />
                                    </form>
                                  ) : (
                                    <button
                                      type="button"
                                      className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                                      onClick={() => {
                                        editCancelledRef.current = false;
                                        editSubmittedRef.current = false;
                                        setEditingAliasId(alias.id);
                                        setEditingAliasName(alias.name || "");
                                      }}
                                    >
                                      {alias.name ? (
                                        <span>({alias.name})</span>
                                      ) : (
                                        <span className="italic">Add name</span>
                                      )}
                                      <Pencil className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAddUserAlias("");
                                      setExpandedAlias(expandedAlias === alias.id ? null : alias.id);
                                    }}
                                    className="text-xs text-muted-foreground hover:text-foreground"
                                  >
                                    {(alias.users?.length || 0)} user{(alias.users?.length || 0) !== 1 ? "s" : ""}
                                  </button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 text-destructive hover:text-destructive"
                                    aria-label={`Delete ${alias.address}`}
                                    onClick={() => handleDeleteAlias(alias.id)}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </div>
                              {expandedAlias === alias.id && (
                                <div className="border-t pt-2 space-y-2">
                                  {alias.users && alias.users.length > 0 ? (
                                    alias.users.map((au) => (
                                      <div key={au.user_id} className="flex items-center justify-between text-sm">
                                        <span>{au.name || au.email}</span>
                                        <button
                                          onClick={() => handleRemoveUserFromAlias(alias.id, au.user_id)}
                                          className="text-xs text-destructive hover:underline"
                                        >
                                          <X className="h-3 w-3" />
                                        </button>
                                      </div>
                                    ))
                                  ) : (
                                    <p className="text-xs text-muted-foreground">No users assigned</p>
                                  )}
                                  <div className="flex items-center gap-2">
                                    <select
                                      value={addUserAlias}
                                      onChange={(e) => setAddUserAlias(e.target.value)}
                                      className="h-8 flex-1 px-2 text-xs"
                                    >
                                      <option value="">Add user...</option>
                                      {orgUsers
                                        .filter((u) => u.status === "active" && !alias.users?.some((au) => au.user_id === u.id))
                                        .map((u) => (
                                          <option key={u.id} value={u.id}>{u.name || u.email}</option>
                                        ))}
                                    </select>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 text-xs"
                                      disabled={!addUserAlias}
                                      onClick={() => {
                                        if (addUserAlias) {
                                          handleAddUserToAlias(alias.id, addUserAlias);
                                          setAddUserAlias("");
                                        }
                                      }}
                                    >
                                      Add
                                    </Button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
