"use client";

import { useState, useEffect, useCallback } from "react";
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
import { RotateCw, UserPlus, UserX } from "lucide-react";
import type { User } from "@/lib/types";
import type { OrgUser, SettingsFeedbackProps } from "./types";

interface TeamTabProps extends SettingsFeedbackProps {
  user: User | null;
}

export function TeamTab({ user, onError, onSuccess, onConfirm }: TeamTabProps) {
  const [orgUsers, setOrgUsers] = useState<OrgUser[]>([]);
  const [teamLoading, setTeamLoading] = useState(true);
  const [teamError, setTeamError] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState("member");
  const [inviting, setInviting] = useState(false);

  const loadTeam = useCallback(async () => {
    setTeamLoading(true);
    setTeamError("");
    try {
      const data = await api.get<OrgUser[]>("/api/users");
      setOrgUsers(data);
    } catch {
      setTeamError("Failed to load team members");
    } finally {
      setTeamLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTeam();
  }, [loadTeam]);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    onError("");
    onSuccess("");
    setInviting(true);
    try {
      await api.post("/api/users/invite", {
        email: inviteEmail,
        name: inviteName,
        role: inviteRole,
      });
      setInviteEmail("");
      setInviteName("");
      setInviteRole("member");
      onSuccess("Invitation sent");
      loadTeam();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to invite user");
    } finally {
      setInviting(false);
    }
  }

  async function handleReinvite(userId: string) {
    onError("");
    onSuccess("");
    try {
      await api.post(`/api/users/${userId}/reinvite`, {});
      onSuccess("Invite resent");
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to resend invite");
    }
  }

  function handleDisableUser(userId: string) {
    onConfirm({
      title: "Disable user",
      description: "Are you sure you want to disable this user?",
      confirmLabel: "Disable",
      destructive: true,
      onConfirm: async () => {
        onError("");
        onSuccess("");
        try {
          await api.patch(`/api/users/${userId}/disable`);
          onSuccess("User disabled");
          loadTeam();
        } catch (err) {
          onError(err instanceof ApiError ? err.message : "Failed to disable user");
        }
      },
    });
  }

  async function handleEnableUser(userId: string) {
    onError("");
    onSuccess("");
    try {
      await api.patch(`/api/users/${userId}/enable`);
      onSuccess("User re-enabled");
      loadTeam();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to enable user");
    }
  }

  async function handleChangeRole(userId: string, newRole: string) {
    onError("");
    onSuccess("");
    try {
      await api.patch(`/api/users/${userId}/role`, { role: newRole });
      onSuccess(`Role updated to ${newRole}`);
      loadTeam();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to change role");
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Invite Team Member</CardTitle>
          <CardDescription>Send an email invitation to join your workspace</CardDescription>
        </CardHeader>
        <form onSubmit={handleInvite}>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <label htmlFor="invite-email" className="text-sm font-medium">Email *</label>
                <Input
                  id="invite-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="colleague@company.com"
                  required
                  maxLength={254}
                />
              </div>
              <div className="space-y-2">
                <label htmlFor="invite-name" className="text-sm font-medium">Name</label>
                <Input
                  id="invite-name"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Optional"
                  maxLength={255}
                />
              </div>
            </div>
            <div className="space-y-2">
              <label htmlFor="invite-role" className="text-sm font-medium">Role</label>
              <select
                id="invite-role"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                className="h-10 w-full px-3 text-sm"
              >
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
            </div>
          </CardContent>
          <CardFooter>
            <Button disabled={inviting}>
              {inviting ? <Spinner className="mr-2" /> : <UserPlus className="mr-2 h-4 w-4" />}
              Send Invite
            </Button>
          </CardFooter>
        </form>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Team Members</CardTitle>
          <CardDescription>{orgUsers.length} member{orgUsers.length !== 1 ? "s" : ""}</CardDescription>
        </CardHeader>
        <CardContent>
          {teamLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner /> Loading team...
            </div>
          ) : teamError ? (
            <div className="flex flex-col items-center gap-2 py-4 text-sm">
              <span className="text-destructive">{teamError}</span>
              <Button variant="outline" size="sm" onClick={loadTeam}>Retry</Button>
            </div>
          ) : (
            <>
              <div className="divide-y">
                {orgUsers.filter((u) => u.status !== "disabled").map((u) => (
                  <div
                    key={u.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">
                          {u.name || u.email}
                        </span>
                        <Badge variant={u.role === "admin" ? "secondary" : "outline"} className="text-xs">
                          {u.role}
                        </Badge>
                        <Badge
                          variant={u.status === "active" ? "default" : "outline"}
                          className="text-xs"
                        >
                          {u.status}
                        </Badge>
                      </div>
                      {u.name && (
                        <p className="text-xs text-muted-foreground">{u.email}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {u.status === "active" && u.id !== user?.id && u.role !== "owner" && (
                        <select
                          value={u.role}
                          onChange={(e) => handleChangeRole(u.id, e.target.value)}
                          className="h-8 px-2 text-xs"
                        >
                          <option value="member">Member</option>
                          <option value="admin">Admin</option>
                        </select>
                      )}
                      {(u.status === "invited" || u.status === "placeholder") && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleReinvite(u.id)}
                        >
                          <RotateCw className="h-3 w-3 mr-1" />
                          Resend
                        </Button>
                      )}
                      {u.id !== user?.id && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDisableUser(u.id)}
                          className="text-destructive hover:text-destructive"
                        >
                          <UserX className="h-3 w-3 mr-1" />
                          {u.status === "invited" || u.status === "placeholder" ? "Revoke" : "Disable"}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {orgUsers.some((u) => u.status === "disabled") && (
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">
                    Disabled users ({orgUsers.filter((u) => u.status === "disabled").length})
                  </summary>
                  <div className="divide-y mt-2">
                    {orgUsers.filter((u) => u.status === "disabled").map((u) => (
                      <div
                        key={u.id}
                        className="flex items-center justify-between py-3 opacity-50"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium">
                              {u.name || u.email}
                            </span>
                            <Badge variant="destructive" className="text-xs">
                              disabled
                            </Badge>
                          </div>
                          {u.name && (
                            <p className="text-xs text-muted-foreground">{u.email}</p>
                          )}
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleEnableUser(u.id)}
                        >
                          Enable
                        </Button>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
