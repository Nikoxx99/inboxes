package ws

import (
	"context"
	"log/slog"
	"net/http"
	"net/url"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/gorilla/websocket"
	"github.com/inboxes/backend/internal/middleware"
	"github.com/inboxes/backend/internal/service"
	"github.com/inboxes/backend/internal/store"
	"github.com/inboxes/backend/internal/util"
)

const (
	writeWait  = 10 * time.Second
	pongWait   = 60 * time.Second
	pingPeriod = 30 * time.Second
	maxMsgSize = 512
)

type Client struct {
	hub            *Hub
	conn           *websocket.Conn
	send           chan []byte
	sessionUserID  string
	UserID         string
	OrgID          string
	Role           string
	JTI            string
	IssuedAt       time.Time
	TokenExp       time.Time
	AliasAddresses []string
}

func ServeWS(hub *Hub, secret string, appURL string, w http.ResponseWriter, r *http.Request) {
	// Auth from cookie
	cookie, err := r.Cookie("token")
	if err != nil {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	claims := &middleware.Claims{}
	token, err := jwt.ParseWithClaims(cookie.Value, claims, func(t *jwt.Token) (interface{}, error) {
		return []byte(secret), nil
	}, jwt.WithValidMethods([]string{"HS256"}))
	if err != nil || !token.Valid {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	// The session belongs to the original sign-in even when the socket follows a different membership.
	sessionUserID := claims.UserID
	target := middleware.RequestedWorkspace(r)
	if target == "" {
		target = claims.OrgID
	}
	if hub.store != nil {
		member, err := hub.store.GetAccountMembership(r.Context(), sessionUserID, target)
		if err != nil || member.Status != "active" {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		claims.UserID, claims.OrgID, claims.Role = member.UserID, member.OrgID, member.Role
	} else if target != claims.OrgID {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	// Per-call upgrader that validates WebSocket origin against configured app URL
	allowedHost := ""
	if parsed, err := url.Parse(appURL); err == nil {
		allowedHost = parsed.Host
	}
	upgrader := websocket.Upgrader{
		ReadBufferSize:  1024,
		WriteBufferSize: 1024,
		CheckOrigin: func(r *http.Request) bool {
			origin := r.Header.Get("Origin")
			if origin == "" {
				return true // Non-browser clients
			}
			parsed, err := url.Parse(origin)
			if err != nil {
				return false
			}
			return parsed.Host == allowedHost
		},
	}

	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		slog.Error("ws: upgrade failed", "error", err)
		return
	}

	issuedAt := time.Time{}
	if claims.IssuedAt != nil {
		issuedAt = claims.IssuedAt.Time
	}
	tokenExp := time.Time{}
	if claims.ExpiresAt != nil {
		tokenExp = claims.ExpiresAt.Time
	}

	// Load alias addresses for non-admin filtering
	var aliasAddrs []string
	if hub.store != nil && claims.Role != "admin" {
		aliasAddrs = loadUserAliases(r.Context(), hub.store, claims.UserID)
	}

	client := &Client{
		hub:            hub,
		sessionUserID:  sessionUserID,
		conn:           conn,
		send:           make(chan []byte, 256),
		UserID:         claims.UserID,
		OrgID:          claims.OrgID,
		Role:           claims.Role,
		JTI:            claims.ID,
		IssuedAt:       issuedAt,
		TokenExp:       tokenExp,
		AliasAddresses: aliasAddrs,
	}
	hub.Register(client)

	util.SafeGo("ws-write-pump", client.writePump)
	util.SafeGo("ws-read-pump", client.readPump)
}

// loadUserAliases queries the DB for all alias addresses assigned to a user.
func loadUserAliases(parent context.Context, st store.Store, userID string) []string {
	queryCtx, queryCancel := context.WithTimeout(parent, 5*time.Second)
	defer queryCancel()
	addrs, err := st.GetUserAliasAddresses(queryCtx, userID)
	if err != nil {
		return nil
	}
	return addrs
}

// Only the hub that removed this client from the registry closes its queue.
// WriteControl is safe while the write pump is sending a message.
func (c *Client) stop(code int, reason string) {
	c.conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, reason), time.Now().Add(writeWait))
	close(c.send)
}

func (c *Client) readPump() {
	defer func() {
		c.hub.Unregister(c)
		c.conn.Close()
	}()

	c.conn.SetReadLimit(maxMsgSize)
	c.conn.SetReadDeadline(time.Now().Add(pongWait))
	c.conn.SetPongHandler(func(string) error {
		c.conn.SetReadDeadline(time.Now().Add(pongWait))
		return nil
	})

	for {
		_, _, err := c.conn.ReadMessage()
		if err != nil {
			break
		}
	}
}

func (c *Client) writePump() {
	ticker := time.NewTicker(pingPeriod)
	validationTicker := time.NewTicker(c.hub.tokenCheckInterval)
	defer func() {
		ticker.Stop()
		validationTicker.Stop()
		c.conn.Close()
	}()

	blacklist := service.NewTokenBlacklist(c.hub.rdb)

	for {
		select {
		case message, ok := <-c.send:
			c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if !ok {
				c.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			if err := c.conn.WriteMessage(websocket.TextMessage, message); err != nil {
				return
			}

		case <-ticker.C:
			c.conn.SetWriteDeadline(time.Now().Add(writeWait))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}

		case <-validationTicker.C:
			// Check if token has expired
			if time.Now().After(c.TokenExp) {
				slog.Info("ws: closing connection — token expired", "user_id", c.UserID)
				c.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			// Check if token has been revoked
			revokeCtx, revokeCancel := context.WithTimeout(context.Background(), 5*time.Second)
			revoked := blacklist.IsRevoked(revokeCtx, c.JTI, c.sessionUserID, c.IssuedAt)
			revokeCancel()
			if revoked {
				slog.Info("ws: closing connection — token revoked", "user_id", c.UserID)
				c.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			if c.hub.store != nil {
				ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
				member, err := c.hub.store.GetAccountMembership(ctx, c.sessionUserID, c.OrgID)
				cancel()
				if err != nil || member.Status != "active" || member.UserID != c.UserID || member.Role != c.Role {
					return
				}
				if c.Role != "admin" {
					aliases := loadUserAliases(context.Background(), c.hub.store, c.UserID)
					c.hub.mu.Lock()
					c.AliasAddresses = aliases
					c.hub.mu.Unlock()
				}
			}
		}
	}
}
