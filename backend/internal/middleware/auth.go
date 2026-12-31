package middleware

import (
	"context"
	"encoding/json"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/inboxes/backend/internal/service"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

type contextKey string

const UserContextKey contextKey = "user"

type Claims struct {
	jwt.RegisteredClaims
	UserID string `json:"user_id"`
	OrgID  string `json:"org_id"`
	Role   string `json:"role"`
}

// SessionCookie holds the session token. It is sent only to the app's own host.
const SessionCookie = "inboxes_session"

// legacyCookie is the previous session cookie. It was shared with every
// subdomain of the parent domain, where another app may use the same name.
const legacyCookie = "token"

// tokenRenewAge is the token age after which the middleware reissues the
// cookie, so a session in use never expires.
const tokenRenewAge = 24 * time.Hour

func AuthMiddleware(secret string, rdb *redis.Client, db *pgxpool.Pool, appURL string) func(http.Handler) http.Handler {
	blacklist := service.NewTokenBlacklist(rdb)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			claims, legacy := SessionClaims(r, secret)
			if claims == nil {
				http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
				return
			}

			// Check token revocation (fail open if Redis is down)
			issuedAt := time.Time{}
			if claims.IssuedAt != nil {
				issuedAt = claims.IssuedAt.Time
			}
			if blacklist.IsRevoked(r.Context(), claims.ID, claims.UserID, issuedAt) {
				http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
				return
			}

			// Check user is still active (cached in Redis, 2-min TTL)
			if db != nil {
				statusKey := "user:status:" + claims.UserID + ":" + claims.OrgID
				var status string
				var role string
				var cached bool
				if rdb != nil {
					val, redisErr := rdb.Get(r.Context(), statusKey).Result()
					if redisErr == nil {
						status, role, cached = strings.Cut(val, "|")
						cached = cached && status != "" && role != ""
					}
				}
				if !cached {
					var dbStatus string
					var dbRole string
					var orgDeletedAt *time.Time
					dbErr := db.QueryRow(r.Context(),
						`SELECT u.status, u.role::text, o.deleted_at
						 FROM users u JOIN orgs o ON o.id = u.org_id
						 WHERE u.id = $1 AND u.org_id = $2`,
						claims.UserID, claims.OrgID,
					).Scan(&dbStatus, &dbRole, &orgDeletedAt)
					if dbErr != nil || dbStatus != "active" || orgDeletedAt != nil {
						http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
						return
					}
					status = dbStatus
					role = dbRole
					if rdb != nil {
						rdb.Set(r.Context(), statusKey, status+"|"+role, 2*time.Minute)
					}
				}
				if status != "active" {
					http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
					return
				}
				claims.Role = role
			}

			// CSRF defense-in-depth: require X-Requested-With on state-changing methods.
			// SameSite=Lax cookies + this header check prevents cross-origin form submissions.
			if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions {
				if r.Header.Get("X-Requested-With") == "" {
					http.Error(w, `{"error":"forbidden"}`, http.StatusForbidden)
					return
				}
			}

			// Sliding renewal: reissue the cookie once the token is older
			// than tokenRenewAge, or was issued with a shorter lifetime. The
			// session keeps its ID, so requests that renew at the same time
			// all extend one session. The role comes fresh from the DB so a
			// role change does not persist in renewed tokens.
			short := claims.ExpiresAt != nil && claims.ExpiresAt.Sub(issuedAt) < service.SessionLifetime
			if !issuedAt.IsZero() && (legacy || short || time.Since(issuedAt) > tokenRenewAge) {
				role := claims.Role
				if db != nil {
					var dbRole string
					if qErr := db.QueryRow(r.Context(),
						"SELECT role FROM users WHERE id = $1", claims.UserID,
					).Scan(&dbRole); qErr == nil {
						role = dbRole
					}
				}
				if newToken, jti, genErr := GenerateSessionToken(secret, claims.UserID, claims.OrgID, role, claims.ID); genErr == nil {
					SetTokenCookie(w, newToken, appURL)
					if legacy {
						clearLegacyCookie(w, appURL)
					}
					blacklist.RegisterSession(r.Context(), claims.UserID, jti)
				}
			}

			// The request may target another workspace of the same account.
			// This runs after renewal, so the cookie keeps its own workspace.
			if target := RequestedWorkspace(r); target != "" && target != claims.OrgID {
				member, ok := resolveWorkspace(r.Context(), db, claims, target)
				if !ok {
					http.Error(w, `{"error":"workspace not available","code":"workspace_unavailable"}`, http.StatusForbidden)
					return
				}
				claims = member
			}

			ctx := context.WithValue(r.Context(), UserContextKey, claims)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// SessionClaims returns the claims of the first valid session cookie, and
// whether it came from the legacy one.
func SessionClaims(r *http.Request, secret string) (claims *Claims, legacy bool) {
	for _, name := range []string{SessionCookie, legacyCookie} {
		for _, cookie := range r.CookiesNamed(name) {
			c := &Claims{}
			token, err := jwt.ParseWithClaims(cookie.Value, c, func(t *jwt.Token) (interface{}, error) {
				if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
					return nil, jwt.ErrSignatureInvalid
				}
				return []byte(secret), nil
			})
			if err == nil && token.Valid {
				return c, name == legacyCookie
			}
		}
	}
	return nil, false
}

// WorkspaceHeader names the workspace a request is meant for. Without it, the
// request runs in the workspace of the session cookie.
const WorkspaceHeader = "X-Workspace-ID"

// RequestedWorkspace reads the target workspace of a request. Plain links and
// WebSocket upgrades cannot set headers, so GET also accepts ?workspace_id=.
func RequestedWorkspace(r *http.Request) string {
	if id := r.Header.Get(WorkspaceHeader); id != "" {
		return id
	}
	if r.Method == http.MethodGet {
		return r.URL.Query().Get("workspace_id")
	}
	return ""
}

// resolveWorkspace returns the claims of the same account in another
// workspace. It is read from the DB every time, so a removed or disabled
// membership loses access at once.
func resolveWorkspace(ctx context.Context, db *pgxpool.Pool, claims *Claims, orgID string) (*Claims, bool) {
	if db == nil || uuid.Validate(orgID) != nil {
		return nil, false
	}
	member := &Claims{RegisteredClaims: claims.RegisteredClaims, OrgID: orgID}
	err := db.QueryRow(ctx,
		`SELECT member.id, member.role::text
		 FROM users current
		 JOIN users member ON member.account_id = current.account_id
		 JOIN orgs org ON org.id = member.org_id
		 WHERE current.id = $1 AND member.org_id = $2
		   AND member.status = 'active' AND org.deleted_at IS NULL`,
		claims.UserID, orgID,
	).Scan(&member.UserID, &member.Role)
	return member, err == nil
}

func GetCurrentUser(ctx context.Context) *Claims {
	claims, _ := ctx.Value(UserContextKey).(*Claims)
	return claims
}

func RequireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		claims := GetCurrentUser(r.Context())
		if claims == nil || claims.Role != "admin" {
			http.Error(w, `{"error":"forbidden"}`, http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// GenerateToken starts a new session.
func GenerateToken(secret, userID, orgID, role string) (tokenStr string, jti string, err error) {
	return GenerateSessionToken(secret, userID, orgID, role, "")
}

// GenerateSessionToken issues a token for an existing session: the same
// browser after a renewal or a workspace switch. An empty sessionID starts a
// new session.
func GenerateSessionToken(secret, userID, orgID, role, sessionID string) (tokenStr string, jti string, err error) {
	now := time.Now()
	jti = sessionID
	if jti == "" {
		jti = uuid.NewString()
	}
	claims := &Claims{
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        jti,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(service.SessionLifetime)),
		},
		UserID: userID,
		OrgID:  orgID,
		Role:   role,
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	tokenStr, err = token.SignedString([]byte(secret))
	return
}

// cookieDomain derives a cross-subdomain cookie domain from appURL.
// For "https://app.inboxes.net" it returns ".inboxes.net".
// For localhost, IPs, or single-label hosts it returns "" (browser default).
func cookieDomain(appURL string) string {
	u, err := url.Parse(appURL)
	if err != nil {
		return ""
	}
	host := u.Hostname()
	if host == "" || host == "localhost" {
		return ""
	}
	// IP address — no domain attribute
	if net.ParseIP(host) != nil {
		return ""
	}
	// Single-label host (no dots) — no domain attribute
	parts := strings.Split(host, ".")
	if len(parts) < 2 {
		return ""
	}
	// Return parent domain (browsers treat Domain=x.com as .x.com per RFC 6265)
	return strings.Join(parts[len(parts)-2:], ".")
}

func SetTokenCookie(w http.ResponseWriter, token, appURL string) {
	secure := strings.HasPrefix(appURL, "https")
	c := &http.Cookie{
		Name:     SessionCookie,
		Value:    token,
		Path:     "/",
		MaxAge:   int(service.SessionLifetime / time.Second),
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	}
	http.SetCookie(w, c)

	// Marker cookie for the marketing site. It carries no secret; it only
	// signals "a session exists" so inboxes.net can redirect signed-in
	// visitors to the app. Not HttpOnly on purpose: the marketing page
	// reads it from document.cookie. Lifetime tracks the token cookie,
	// including sliding renewal.
	m := &http.Cookie{
		Name:     "inboxes_user",
		Value:    "1",
		Path:     "/",
		MaxAge:   int(service.SessionLifetime / time.Second),
		HttpOnly: false,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	}
	if d := cookieDomain(appURL); d != "" {
		m.Domain = d
	}
	http.SetCookie(w, m)
}

func ClearTokenCookie(w http.ResponseWriter, appURL string) {
	secure := strings.HasPrefix(appURL, "https")
	c := &http.Cookie{
		Name:     SessionCookie,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	}
	http.SetCookie(w, c)

	m := &http.Cookie{
		Name:     "inboxes_user",
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: false,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	}
	if d := cookieDomain(appURL); d != "" {
		m.Domain = d
	}
	http.SetCookie(w, m)
}

func clearLegacyCookie(w http.ResponseWriter, appURL string) {
	http.SetCookie(w, &http.Cookie{
		Name:     legacyCookie,
		Path:     "/",
		Domain:   cookieDomain(appURL),
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   strings.HasPrefix(appURL, "https"),
		SameSite: http.SameSiteLaxMode,
	})
}

// RequireOwner restricts access to the instance owner (is_owner = true).
func RequireOwner(db *pgxpool.Pool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			claims := GetCurrentUser(r.Context())
			if claims == nil {
				http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
				return
			}

			var isOwner bool
			err := db.QueryRow(r.Context(),
				"SELECT is_owner FROM users WHERE id = $1", claims.UserID,
			).Scan(&isOwner)
			if err != nil || !isOwner {
				http.Error(w, `{"error":"forbidden"}`, http.StatusForbidden)
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

// RequirePlan enforces an active subscription when Stripe is configured.
// When stripeKey is empty (self-hosted), all requests pass through.
// Lapsed orgs (downgraded after a grace period) keep read-only access:
// GET and HEAD requests pass, all other methods get a 402.
func RequirePlan(stripeKey string, db *pgxpool.Pool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if stripeKey == "" {
				next.ServeHTTP(w, r)
				return
			}

			claims := GetCurrentUser(r.Context())
			if claims == nil {
				http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
				return
			}

			var plan string
			var planExpiresAt, lapsedAt *time.Time
			err := db.QueryRow(r.Context(),
				"SELECT plan, plan_expires_at, lapsed_at FROM orgs WHERE id = $1 AND deleted_at IS NULL", claims.OrgID,
			).Scan(&plan, &planExpiresAt, &lapsedAt)
			if err != nil {
				writePlanRequired(w, "", nil, false)
				return
			}

			if plan == "pro" {
				next.ServeHTTP(w, r)
				return
			}
			// past_due keeps access until the grace period ends. A past_due
			// org without an expiry (for example a paused subscription) also
			// keeps access. cancelled keeps access only until the expiry.
			inGrace := planExpiresAt == nil || planExpiresAt.After(time.Now())
			if plan == "past_due" && inGrace {
				next.ServeHTTP(w, r)
				return
			}
			if plan == "cancelled" && planExpiresAt != nil && planExpiresAt.After(time.Now()) {
				next.ServeHTTP(w, r)
				return
			}

			// Read-only mode for orgs that had a plan before. A cancelled org
			// past its grace period counts as lapsed even before the grace
			// period worker downgrades it.
			lapsed := lapsedAt != nil || plan == "cancelled" || plan == "past_due"
			if lapsed && (r.Method == http.MethodGet || r.Method == http.MethodHead) {
				next.ServeHTTP(w, r)
				return
			}

			writePlanRequired(w, plan, planExpiresAt, lapsed)
		})
	}
}

// writePlanRequired writes a 402 with enough detail for the frontend to route
// the user to the correct billing state.
func writePlanRequired(w http.ResponseWriter, plan string, planExpiresAt *time.Time, readOnly bool) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusPaymentRequired)
	resp := map[string]interface{}{
		"error":           "subscription_required",
		"plan":            plan,
		"plan_expires_at": planExpiresAt,
		"read_only":       readOnly,
	}
	if err := json.NewEncoder(w).Encode(resp); err != nil {
		slog.Warn("middleware: write 402 response failed", "error", err)
	}
}
