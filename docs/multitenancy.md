# Multi-tenant workspaces

Inboxes separates sign-in identity from workspace membership. `accounts` stores
the global email, password, and verification state. Each `users` row remains a
workspace-scoped membership with its own role, status, mailbox assignments, and
stable ID. Mail, domains, aliases, drafts, automation, billing, and integrations
remain owned by an `org_id`.

## Create a workspace

Use **Sign up** and complete the short workspace wizard. A new email creates an
account and its first workspace. An existing email creates another workspace
only after its current account password is verified. Signed-in users can open
the same wizard from the sidebar; it creates the workspace under the current
account. That workspace starts with its own billing and Resend configuration;
its Resend API key is not copied from any other workspace. Connect a key during
onboarding or in organization settings.

New email addresses still need email verification in hosted mode. Self-hosted
instances allow public signup and workspace creation by default, without
billing or email verification. Set `WORKSPACE_REGISTRATION_ENABLED=false` to
close public registration.

## Invite a member

Inviting an email already used in another workspace creates a separate
membership linked to the existing account. The invitee accepts the invitation
without creating another password, then sees that workspace in the workspace
selector. New invitees set an account password while accepting their first
invitation.

## Switch workspaces

The sidebar lists every inbox of every active membership, grouped by workspace,
oldest workspace first. Opening an inbox of another workspace switches both at
once, without reloading the app. Login also asks the user to choose a workspace
when the account has more than one active membership.

Each browser tab names its workspace in the `X-Workspace-ID` request header, so
two tabs can work in different workspaces. Plain links and the WebSocket cannot
send headers and use the `workspace_id` query parameter instead. Without either
one, the request runs in the workspace of the session cookie. A switch also
renews that cookie, which decides where new tabs open.

The backend resolves the requested workspace against the memberships of the
signed-in account on every request, and takes the user id and role from that
membership. A missing, disabled, or foreign membership gets a 403 with the code
`workspace_unavailable`. A membership in one workspace does not authorize access
to another workspace's data.

## Existing installations

Migration `032_accounts_and_org_memberships.sql` creates an account from each
existing non-placeholder user and links that user's existing membership. User
IDs and tenant data remain intact. The migration stops if existing emails
collide when compared case-insensitively, so an operator can resolve ambiguous
identities before deployment instead of merging them automatically.
