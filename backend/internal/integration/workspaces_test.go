//go:build integration

package integration

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/inboxes/backend/internal/middleware"
)

const workspaceTestSecret = "integration-test-secret-32chars!"

// requestAs sends a request through the real auth middleware with a session in
// orgID and returns the status plus the claims the handler received.
func requestAs(t *testing.T, userID, orgID, target string, viaQuery bool) (int, *middleware.Claims) {
	t.Helper()
	token, _, err := middleware.GenerateToken(workspaceTestSecret, userID, orgID, "admin")
	if err != nil {
		t.Fatal(err)
	}
	var got *middleware.Claims
	h := middleware.AuthMiddleware(workspaceTestSecret, testRDB, testPool, "http://localhost:3000")(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { got = middleware.GetCurrentUser(r.Context()) }))
	path := "/api/domains"
	if viaQuery {
		path += "?workspace_id=" + target
	}
	req := httptest.NewRequest("GET", path, nil)
	req.AddCookie(&http.Cookie{Name: middleware.SessionCookie, Value: token})
	if !viaQuery && target != "" {
		req.Header.Set(middleware.WorkspaceHeader, target)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	return w.Code, got
}

func TestWorkspaceHeader_OnlyReachesOwnMemberships(t *testing.T) {
	ctx := context.Background()
	truncateAll(ctx)
	firstOrg, firstUser := seedOrg(t, "First", "owner@example.com", "Password1")
	otherOrg, _ := seedOrg(t, "Someone else", "stranger@example.com", "Password1")
	secondOrg, secondUser, err := testStore.CreateWorkspaceForUser(ctx, firstUser, "Second")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { cleanupOrg(t, firstOrg); cleanupOrg(t, secondOrg); cleanupOrg(t, otherOrg) })

	if code, c := requestAs(t, firstUser, firstOrg, "", false); code != 200 || c.OrgID != firstOrg {
		t.Fatalf("no header: code=%d claims=%+v", code, c)
	}
	for _, viaQuery := range []bool{false, true} {
		code, c := requestAs(t, firstUser, firstOrg, secondOrg, viaQuery)
		if code != 200 || c.OrgID != secondOrg || c.UserID != secondUser || c.Role != "admin" {
			t.Fatalf("own workspace (query=%v): code=%d claims=%+v", viaQuery, code, c)
		}
		if code, c := requestAs(t, firstUser, firstOrg, otherOrg, viaQuery); code != http.StatusForbidden || c != nil {
			t.Fatalf("foreign workspace (query=%v): code=%d claims=%+v", viaQuery, code, c)
		}
	}
	if code, _ := requestAs(t, firstUser, firstOrg, "not-a-uuid", false); code != http.StatusForbidden {
		t.Fatalf("malformed workspace: code=%d", code)
	}

	// The role comes from the target workspace, and a disabled membership
	// loses access on the next request.
	if _, err := testPool.Exec(ctx, `UPDATE users SET role = 'member' WHERE id = $1`, secondUser); err != nil {
		t.Fatal(err)
	}
	if code, c := requestAs(t, firstUser, firstOrg, secondOrg, false); code != 200 || c.Role != "member" {
		t.Fatalf("member role: code=%d claims=%+v", code, c)
	}
	if _, err := testPool.Exec(ctx, `UPDATE users SET status = 'disabled' WHERE id = $1`, secondUser); err != nil {
		t.Fatal(err)
	}
	if code, _ := requestAs(t, firstUser, firstOrg, secondOrg, false); code != http.StatusForbidden {
		t.Fatalf("disabled membership: code=%d", code)
	}
}

func TestListAccountMemberships_InboxesMatchUnreadCounts(t *testing.T) {
	ctx := context.Background()
	truncateAll(ctx)
	firstOrg, firstUser := seedOrg(t, "First", "owner@example.com", "Password1")
	secondOrg, secondUser, err := testStore.CreateWorkspaceForUser(ctx, firstUser, "Second")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { cleanupOrg(t, firstOrg); cleanupOrg(t, secondOrg) })
	d1 := seedDomain(t, firstOrg, "first.com")
	d2 := seedDomain(t, secondOrg, "second.com")
	hidden := seedDomain(t, secondOrg, "hidden.com")
	if _, err := testPool.Exec(ctx, `UPDATE domains SET hidden = true WHERE id = $1`, hidden); err != nil {
		t.Fatal(err)
	}

	addThread := func(orgID, userID, domainID string, unread int, labels ...string) {
		var id string
		if err := testPool.QueryRow(ctx,
			`INSERT INTO threads (org_id, user_id, domain_id, subject, unread_count, last_message_at)
			 VALUES ($1, $2, $3, 'x', $4, now()) RETURNING id`, orgID, userID, domainID, unread).Scan(&id); err != nil {
			t.Fatal(err)
		}
		for _, l := range labels {
			if _, err := testPool.Exec(ctx,
				`INSERT INTO thread_labels (thread_id, org_id, label) VALUES ($1, $2, $3)`, id, orgID, l); err != nil {
				t.Fatal(err)
			}
		}
	}
	addThread(firstOrg, firstUser, d1, 2, "inbox")
	addThread(firstOrg, firstUser, d1, 5, "inbox", "trash")
	addThread(firstOrg, firstUser, d1, 7, "archive")
	addThread(secondOrg, secondUser, d2, 3, "inbox", "alias:me@second.com")
	addThread(secondOrg, secondUser, d2, 4, "inbox", "alias:boss@second.com")
	aliasID := seedAlias(t, secondOrg, d2, "me@second.com", "Me")
	if _, err := testPool.Exec(ctx, `INSERT INTO alias_users (alias_id, user_id) VALUES ($1, $2)`, aliasID, secondUser); err != nil {
		t.Fatal(err)
	}

	type workspace struct {
		ID      string `json:"id"`
		UserID  string `json:"user_id"`
		Current bool   `json:"current"`
		Inboxes []struct {
			ID     string `json:"id"`
			Domain string `json:"domain"`
			Status string `json:"status"`
			Unread int    `json:"unread"`
		} `json:"inboxes"`
	}
	list := func() []workspace {
		rows, err := testStore.ListAccountMemberships(ctx, firstUser)
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := json.Marshal(rows)
		var out []workspace
		if err := json.Unmarshal(raw, &out); err != nil {
			t.Fatalf("decode %s: %v", raw, err)
		}
		return out
	}
	check := func(role string, aliases []string) {
		got := list()
		if len(got) != 2 || !got[0].Current || got[1].Current || got[1].UserID != secondUser {
			t.Fatalf("workspaces = %+v", got)
		}
		if len(got[1].Inboxes) != 1 || got[1].Inboxes[0].Domain != "second.com" {
			t.Fatalf("hidden inbox leaked: %+v", got[1].Inboxes)
		}
		c1, _ := testStore.GetUnreadCounts(ctx, firstOrg, "admin", nil)
		c2, _ := testStore.GetUnreadCounts(ctx, secondOrg, role, aliases)
		if got[0].Inboxes[0].Unread != c1[d1] || got[0].Inboxes[0].Unread != 2 {
			t.Fatalf("first unread = %d, counts = %d", got[0].Inboxes[0].Unread, c1[d1])
		}
		if got[1].Inboxes[0].Unread != c2[d2] {
			t.Fatalf("second unread as %s = %d, counts = %d", role, got[1].Inboxes[0].Unread, c2[d2])
		}
	}
	check("admin", nil)
	if _, err := testPool.Exec(ctx, `UPDATE users SET role = 'member' WHERE id = $1`, secondUser); err != nil {
		t.Fatal(err)
	}
	check("member", []string{"me@second.com"})
	if got := list(); got[1].Inboxes[0].Unread != 3 {
		t.Fatalf("member sees %d unread, want only the 3 of its alias", got[1].Inboxes[0].Unread)
	}
}
