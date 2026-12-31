import type { Workspace } from "@/lib/types";

// The workspace this tab works in. Every API request names it, so two tabs can
// stay in different workspaces and a switch needs no page reload. While it is
// empty the server falls back to the workspace of the session cookie.
let currentWorkspaceId = "";

const workspaceByInbox = new Map<string, string>();

export function getWorkspaceId(): string {
  return currentWorkspaceId;
}

export function setWorkspaceId(id: string): void {
  currentWorkspaceId = id;
}

export function registerInboxes(workspaces: Workspace[]): void {
  for (const workspace of workspaces) {
    for (const inbox of workspace.inboxes) workspaceByInbox.set(inbox.id, workspace.id);
  }
}

/** The workspace that owns an inbox, or undefined when it is not known yet. */
export function workspaceOfInbox(inboxId: string): string | undefined {
  return workspaceByInbox.get(inboxId);
}

/** Fired right before the tab changes workspace, while requests still go to
 *  the previous one. */
export const WORKSPACE_WILL_CHANGE = "workspace-will-change";
