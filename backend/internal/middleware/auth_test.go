package middleware

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/inboxes/backend/internal/service"
)

const testSecret = "test-secret-key-for-unit-tests"

func TestGenerateToken_Valid(t *testing.T) {
	t.Parallel()
	tokenStr, _, err := GenerateToken(testSecret, "user1", "org1", "admin")
	if err != nil {
		t.Fatalf("GenerateToken: %v", err)
	}

	claims := &Claims{}
	token, err := jwt.ParseWithClaims(tokenStr, claims, func(t *jwt.Token) (interface{}, error) {
		return []byte(testSecret), nil
	})
	if err != nil {
		t.Fatalf("ParseWithClaims: %v", err)
	}
	if !token.Valid {
		t.Error("token.Valid = false, want true")
	}
	if claims.UserID != "user1" {
		t.Errorf("UserID: got %q, want %q", claims.UserID, "user1")
	}
	if claims.OrgID != "org1" {
		t.Errorf("OrgID: got %q, want %q", claims.OrgID, "org1")
	}
	if claims.Role != "admin" {
		t.Errorf("Role: got %q, want %q", claims.Role, "admin")
	}
	// A session lasts SessionLifetime from now
	if claims.ExpiresAt == nil {
		t.Fatal("ExpiresAt is nil")
	}
	expiryDiff := time.Until(claims.ExpiresAt.Time)
	if expiryDiff < service.SessionLifetime-time.Hour || expiryDiff > service.SessionLifetime {
		t.Errorf("ExpiresAt: %v from now, want %v", expiryDiff, service.SessionLifetime)
	}
}

func TestGenerateToken_DifferentSecrets(t *testing.T) {
	t.Parallel()
	tokenStr, _, err := GenerateToken("secret-A", "user1", "org1", "admin")
	if err != nil {
		t.Fatalf("GenerateToken: %v", err)
	}

	claims := &Claims{}
	_, err = jwt.ParseWithClaims(tokenStr, claims, func(t *jwt.Token) (interface{}, error) {
		return []byte("secret-B"), nil
	})
	if err == nil {
		t.Error("ParseWithClaims(wrong secret): expected error, got nil")
	}
}

func TestGetCurrentUser_NoClaimsInContext(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	claims := GetCurrentUser(ctx)
	if claims != nil {
		t.Errorf("GetCurrentUser(empty ctx): got %+v, want nil", claims)
	}
}

func TestGetCurrentUser_WithClaims(t *testing.T) {
	t.Parallel()
	expected := &Claims{UserID: "user1", OrgID: "org1", Role: "admin"}
	ctx := context.WithValue(context.Background(), UserContextKey, expected)
	got := GetCurrentUser(ctx)
	if got == nil {
		t.Fatal("GetCurrentUser: got nil, want claims")
	}
	if got.UserID != expected.UserID || got.OrgID != expected.OrgID || got.Role != expected.Role {
		t.Errorf("GetCurrentUser: got %+v, want %+v", got, expected)
	}
}

func TestAuthMiddleware_NoCookie(t *testing.T) {
	t.Parallel()
	handler := AuthMiddleware(testSecret, nil, nil, "http://localhost:3000")(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("next handler should not be called")
	}))
	req := httptest.NewRequest("GET", "/", nil)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	if w.Code != http.StatusUnauthorized {
		t.Errorf("AuthMiddleware(no cookie): got status %d, want %d", w.Code, http.StatusUnauthorized)
	}
}

func TestAuthMiddleware_InvalidToken(t *testing.T) {
	t.Parallel()
	handler := AuthMiddleware(testSecret, nil, nil, "http://localhost:3000")(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("next handler should not be called")
	}))
	req := httptest.NewRequest("GET", "/", nil)
	req.AddCookie(&http.Cookie{Name: SessionCookie, Value: "garbage-token"})
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	if w.Code != http.StatusUnauthorized {
		t.Errorf("AuthMiddleware(invalid token): got status %d, want %d", w.Code, http.StatusUnauthorized)
	}
}

func TestAuthMiddleware_ValidToken(t *testing.T) {
	t.Parallel()
	tokenStr, _, err := GenerateToken(testSecret, "user1", "org1", "member")
	if err != nil {
		t.Fatalf("GenerateToken: %v", err)
	}

	called := false
	handler := AuthMiddleware(testSecret, nil, nil, "http://localhost:3000")(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
		claims := GetCurrentUser(r.Context())
		if claims == nil {
			t.Error("claims is nil in next handler")
			return
		}
		if claims.UserID != "user1" {
			t.Errorf("claims.UserID: got %q, want %q", claims.UserID, "user1")
		}
		if claims.OrgID != "org1" {
			t.Errorf("claims.OrgID: got %q, want %q", claims.OrgID, "org1")
		}
		w.WriteHeader(http.StatusOK)
	}))

	req := httptest.NewRequest("GET", "/", nil)
	req.AddCookie(&http.Cookie{Name: SessionCookie, Value: tokenStr})
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	if !called {
		t.Error("next handler was not called")
	}
}

func TestAuthMiddleware_ExpiredToken(t *testing.T) {
	t.Parallel()
	// Generate a token that expired in the past
	now := time.Now()
	claims := &Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			IssuedAt:  jwt.NewNumericDate(now.Add(-2 * time.Hour)),
			ExpiresAt: jwt.NewNumericDate(now.Add(-1 * time.Hour)), // expired 1 hour ago
		},
		UserID: "user1",
		OrgID:  "org1",
		Role:   "admin",
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	tokenStr, err := token.SignedString([]byte(testSecret))
	if err != nil {
		t.Fatalf("sign expired token: %v", err)
	}

	handler := AuthMiddleware(testSecret, nil, nil, "http://localhost:3000")(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("next handler should not be called for expired token")
	}))

	req := httptest.NewRequest("GET", "/", nil)
	req.AddCookie(&http.Cookie{Name: SessionCookie, Value: tokenStr})
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	if w.Code != http.StatusUnauthorized {
		t.Errorf("AuthMiddleware(expired): got status %d, want %d", w.Code, http.StatusUnauthorized)
	}
}

func TestRequireAdmin_AdminRole(t *testing.T) {
	t.Parallel()
	called := false
	handler := RequireAdmin(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
		w.WriteHeader(http.StatusOK)
	}))

	req := httptest.NewRequest("GET", "/", nil)
	claims := &Claims{UserID: "user1", OrgID: "org1", Role: "admin"}
	ctx := context.WithValue(req.Context(), UserContextKey, claims)
	req = req.WithContext(ctx)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	if !called {
		t.Error("RequireAdmin(admin): next handler was not called")
	}
}

func TestRequireAdmin_MemberRole(t *testing.T) {
	t.Parallel()
	handler := RequireAdmin(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("next handler should not be called for member")
	}))

	req := httptest.NewRequest("GET", "/", nil)
	claims := &Claims{UserID: "user1", OrgID: "org1", Role: "member"}
	ctx := context.WithValue(req.Context(), UserContextKey, claims)
	req = req.WithContext(ctx)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	if w.Code != http.StatusForbidden {
		t.Errorf("RequireAdmin(member): got status %d, want %d", w.Code, http.StatusForbidden)
	}
}

func TestRequireAdmin_NoClaims(t *testing.T) {
	t.Parallel()
	handler := RequireAdmin(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("next handler should not be called without claims")
	}))

	req := httptest.NewRequest("GET", "/", nil)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	if w.Code != http.StatusForbidden {
		t.Errorf("RequireAdmin(no claims): got status %d, want %d", w.Code, http.StatusForbidden)
	}
}

func TestRequirePlan_NoStripeKey(t *testing.T) {
	t.Parallel()
	called := false
	handler := RequirePlan("", nil)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
		w.WriteHeader(http.StatusOK)
	}))

	req := httptest.NewRequest("GET", "/", nil)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)
	if !called {
		t.Error("RequirePlan(no stripe key): next handler was not called")
	}
}

func TestSetTokenCookie_HTTPS(t *testing.T) {
	t.Parallel()
	w := httptest.NewRecorder()
	SetTokenCookie(w, "test-token", "https://app.example.com")
	cookies := w.Result().Cookies()
	if len(cookies) == 0 {
		t.Fatal("SetTokenCookie(HTTPS): no cookies set")
	}
	cookie := cookies[0]
	if !cookie.Secure {
		t.Error("SetTokenCookie(HTTPS): Secure = false, want true")
	}
	if cookie.Name != SessionCookie {
		t.Errorf("SetTokenCookie(HTTPS): Name = %q, want %q", cookie.Name, SessionCookie)
	}
	if cookie.Domain != "" {
		t.Errorf("SetTokenCookie(HTTPS): Domain = %q, want the app host only", cookie.Domain)
	}
}

func TestSetTokenCookie_HTTP(t *testing.T) {
	t.Parallel()
	w := httptest.NewRecorder()
	SetTokenCookie(w, "test-token", "http://localhost:3000")
	cookies := w.Result().Cookies()
	if len(cookies) == 0 {
		t.Fatal("SetTokenCookie(HTTP): no cookies set")
	}
	cookie := cookies[0]
	if cookie.Secure {
		t.Error("SetTokenCookie(HTTP): Secure = true, want false")
	}
	if cookie.Domain != "" {
		t.Errorf("SetTokenCookie(HTTP): Domain = %q, want empty", cookie.Domain)
	}
}

func TestClearTokenCookie(t *testing.T) {
	t.Parallel()
	w := httptest.NewRecorder()
	ClearTokenCookie(w, "https://app.example.com")
	cookies := w.Result().Cookies()
	if len(cookies) == 0 {
		t.Fatal("ClearTokenCookie: no cookies set")
	}
	cookie := cookies[0]
	if cookie.MaxAge != -1 {
		t.Errorf("ClearTokenCookie: MaxAge = %d, want -1", cookie.MaxAge)
	}
	if cookie.Name != SessionCookie {
		t.Errorf("ClearTokenCookie: Name = %q, want %q", cookie.Name, SessionCookie)
	}
	if cookie.Value != "" {
		t.Errorf("ClearTokenCookie: Value = %q, want empty", cookie.Value)
	}
	if cookie.Domain != "" {
		t.Errorf("ClearTokenCookie: Domain = %q, want the app host only", cookie.Domain)
	}
}

func TestCookieDomain(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name   string
		appURL string
		want   string
	}{
		{"subdomain", "https://app.inboxes.net", "inboxes.net"},
		{"root domain", "https://inboxes.net", "inboxes.net"},
		{"localhost", "http://localhost:3000", ""},
		{"IP address", "http://192.168.1.1:8080", ""},
		{"IPv6", "http://[::1]:8080", ""},
		{"single-label host", "http://myhost:8080", ""},
		{"invalid URL", "://bad", ""},
		{"deep subdomain", "https://a.b.example.com", "example.com"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got := cookieDomain(tt.appURL)
			if got != tt.want {
				t.Errorf("cookieDomain(%q) = %q, want %q", tt.appURL, got, tt.want)
			}
		})
	}
}

// Suppress lint about unused imports
func init() {
	_ = strings.Contains
}

func TestAuthMiddleware_SlidingRenewal(t *testing.T) {
	t.Parallel()
	// A token older than tokenRenewAge gets a fresh cookie.
	now := time.Now()
	oldClaims := &Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        "old-jti",
			IssuedAt:  jwt.NewNumericDate(now.Add(-25 * time.Hour)),
			ExpiresAt: jwt.NewNumericDate(now.Add(6 * 24 * time.Hour)),
		},
		UserID: "user1",
		OrgID:  "org1",
		Role:   "member",
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, oldClaims)
	tokenStr, err := token.SignedString([]byte(testSecret))
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}

	handler := AuthMiddleware(testSecret, nil, nil, "http://localhost:3000")(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	req := httptest.NewRequest("GET", "/", nil)
	req.AddCookie(&http.Cookie{Name: SessionCookie, Value: tokenStr})
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)

	var renewed string
	for _, c := range w.Result().Cookies() {
		if c.Name == SessionCookie {
			renewed = c.Value
		}
	}
	if renewed == "" {
		t.Fatal("expected a renewed token cookie, got none")
	}
	newClaims := &Claims{}
	if _, err := jwt.ParseWithClaims(renewed, newClaims, func(t *jwt.Token) (interface{}, error) {
		return []byte(testSecret), nil
	}); err != nil {
		t.Fatalf("parse renewed token: %v", err)
	}
	if newClaims.UserID != "user1" || newClaims.OrgID != "org1" || newClaims.Role != "member" {
		t.Errorf("renewed claims: got %+v", newClaims)
	}
	if newClaims.ID != "old-jti" {
		t.Errorf("renewal must extend the same session, got a new one: %q", newClaims.ID)
	}
	if time.Until(newClaims.ExpiresAt.Time) < service.SessionLifetime-time.Hour {
		t.Errorf("renewed expiry too short: %v", time.Until(newClaims.ExpiresAt.Time))
	}
}

func TestAuthMiddleware_MovesLegacyCookie(t *testing.T) {
	t.Parallel()
	now := time.Now()
	old, err := jwt.NewWithClaims(jwt.SigningMethodHS256, &Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        "old-jti",
			IssuedAt:  jwt.NewNumericDate(now.Add(-time.Minute)),
			ExpiresAt: jwt.NewNumericDate(now.Add(7 * 24 * time.Hour)),
		},
		UserID: "user1", OrgID: "org1", Role: "member",
	}).SignedString([]byte(testSecret))
	if err != nil {
		t.Fatal(err)
	}
	h := AuthMiddleware(testSecret, nil, nil, "https://mail.example.com")(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	send := func(cookies ...*http.Cookie) (int, map[string]*http.Cookie) {
		req := httptest.NewRequest("GET", "/", nil)
		for _, c := range cookies {
			req.AddCookie(c)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		set := map[string]*http.Cookie{}
		for _, c := range w.Result().Cookies() {
			set[c.Name] = c
		}
		return w.Code, set
	}

	// Another app on the parent domain can own a cookie with the old name.
	foreign := &http.Cookie{Name: "token", Value: "another-app"}
	code, set := send(foreign, &http.Cookie{Name: "token", Value: old})
	if code != http.StatusOK || set[SessionCookie] == nil {
		t.Fatalf("legacy session: code=%d cookies=%v", code, set)
	}
	if c := set["token"]; c == nil || c.MaxAge != -1 || c.Domain != "example.com" {
		t.Errorf("legacy cookie not cleared: %+v", c)
	}
	if code, set = send(foreign, set[SessionCookie]); code != http.StatusOK || len(set) != 0 {
		t.Errorf("moved session: code=%d cookies=%v", code, set)
	}
	if code, set = send(foreign); code != http.StatusUnauthorized || len(set) != 0 {
		t.Errorf("foreign cookie only: code=%d cookies=%v", code, set)
	}
}

func TestAuthMiddleware_NoRenewalForFreshToken(t *testing.T) {
	t.Parallel()
	tokenStr, _, err := GenerateToken(testSecret, "user1", "org1", "member")
	if err != nil {
		t.Fatalf("GenerateToken: %v", err)
	}

	handler := AuthMiddleware(testSecret, nil, nil, "http://localhost:3000")(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	req := httptest.NewRequest("GET", "/", nil)
	req.AddCookie(&http.Cookie{Name: SessionCookie, Value: tokenStr})
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)

	for _, c := range w.Result().Cookies() {
		if c.Name == SessionCookie {
			t.Error("fresh token must not be renewed")
		}
	}
}
