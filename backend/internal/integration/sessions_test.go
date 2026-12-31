//go:build integration

package integration

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/inboxes/backend/internal/handler"
	"github.com/inboxes/backend/internal/middleware"
	"github.com/inboxes/backend/internal/service"
)

// browser keeps the session cookie between requests, like a real one.
type browser struct {
	mu     sync.Mutex
	cookie *http.Cookie
}

func (b *browser) do(method, path, body string) int {
	const appURL = "http://localhost:3000"
	orgs := &handler.OrgHandler{Store: testStore, RDB: testRDB, Secret: workspaceTestSecret, AppURL: appURL}
	auth := &handler.AuthHandler{Store: testStore, RDB: testRDB, Secret: workspaceTestSecret, AppURL: appURL}
	h := middleware.AuthMiddleware(workspaceTestSecret, testRDB, testPool, appURL)(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/api/orgs/switch":
				orgs.Switch(w, r)
			case "/api/auth/logout":
				auth.Logout(w, r)
			}
		}))
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("X-Requested-With", "x")
	b.mu.Lock()
	req.AddCookie(b.cookie)
	b.mu.Unlock()
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	for _, c := range w.Result().Cookies() {
		if c.Name == middleware.SessionCookie {
			b.mu.Lock()
			b.cookie = c
			b.mu.Unlock()
		}
	}
	return w.Code
}

// signedIn returns a browser whose session was issued some time ago.
func signedIn(t *testing.T, userID, orgID string, age time.Duration) *browser {
	t.Helper()
	jti := uuid.NewString()
	issued := time.Now().Add(-age)
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, &middleware.Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        jti,
			IssuedAt:  jwt.NewNumericDate(issued),
			ExpiresAt: jwt.NewNumericDate(issued.Add(service.SessionLifetime)),
		},
		UserID: userID, OrgID: orgID, Role: "admin",
	}).SignedString([]byte(workspaceTestSecret))
	if err != nil {
		t.Fatal(err)
	}
	service.NewTokenBlacklist(testRDB).RegisterSession(context.Background(), userID, jti)
	return &browser{cookie: &http.Cookie{Name: middleware.SessionCookie, Value: token}}
}

func TestSession_SurvivesRenewalsAndSwitches(t *testing.T) {
	ctx := context.Background()
	truncateAll(ctx)
	firstOrg, firstUser := seedOrg(t, "First", "owner@example.com", "Password1")
	secondOrg, secondUser, err := testStore.CreateWorkspaceForUser(ctx, firstUser, "Second")
	if err != nil {
		t.Fatal(err)
	}
	bl := service.NewTokenBlacklist(testRDB)
	t.Cleanup(func() {
		bl.ClearSessions(ctx, firstUser)
		bl.ClearSessions(ctx, secondUser)
		cleanupOrg(t, firstOrg)
		cleanupOrg(t, secondOrg)
	})

	laptop := signedIn(t, firstUser, firstOrg, 48*time.Hour)
	phone := signedIn(t, firstUser, firstOrg, time.Hour)

	// Opening the app a day later sends many requests with the same old token.
	var wg sync.WaitGroup
	for range 40 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if code := laptop.do("GET", "/", ""); code != http.StatusOK {
				t.Errorf("parallel renewal: code=%d", code)
			}
		}()
	}
	wg.Wait()

	for i := range 60 {
		org := secondOrg
		if i%2 == 1 {
			org = firstOrg
		}
		if code := laptop.do("POST", "/api/orgs/switch", `{"org_id":"`+org+`"}`); code != http.StatusOK {
			t.Fatalf("switch %d: code=%d", i, code)
		}
	}
	for name, b := range map[string]*browser{"laptop": laptop, "phone": phone} {
		if code := b.do("GET", "/", ""); code != http.StatusOK {
			t.Errorf("%s was signed out: code=%d", name, code)
		}
	}
	if a, b := len(bl.ListSessions(ctx, firstUser)), len(bl.ListSessions(ctx, secondUser)); a != 2 || b != 0 {
		t.Errorf("sessions: first=%d second=%d, want 2 and 0", a, b)
	}

	// Signing out ends every copy of this session and no other.
	stale := &browser{cookie: laptop.cookie}
	if code := laptop.do("POST", "/api/auth/logout", ""); code != http.StatusOK {
		t.Fatalf("logout: code=%d", code)
	}
	if code := stale.do("GET", "/", ""); code != http.StatusUnauthorized {
		t.Errorf("token still valid after logout: code=%d", code)
	}
	if code := phone.do("GET", "/", ""); code != http.StatusOK {
		t.Errorf("logout on the laptop signed out the phone: code=%d", code)
	}
	if n := len(bl.ListSessions(ctx, firstUser)); n != 1 {
		t.Errorf("sessions after logout: %d, want 1", n)
	}
}
