package store

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
)

// labelsSubquery is a SQL fragment that aggregates labels for a thread.
const labelsSubquery = `(SELECT COALESCE(array_agg(tl2.label ORDER BY tl2.label), ARRAY[]::text[]) FROM thread_labels tl2 WHERE tl2.thread_id = t.id)`

func (s *PgStore) GetUserAliasAddresses(ctx context.Context, userID string) ([]string, error) {
	rows, err := s.q.Query(ctx,
		`SELECT a.address FROM aliases a
		 JOIN alias_users au ON au.alias_id = a.id
		 WHERE au.user_id = $1 AND a.deleted_at IS NULL`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var addrs []string
	for rows.Next() {
		var addr string
		if rows.Scan(&addr) == nil {
			addrs = append(addrs, addr)
		}
	}
	return addrs, rows.Err()
}

func (s *PgStore) BatchFetchLabels(ctx context.Context, threadIDs []string) (map[string][]string, error) {
	labelMap := make(map[string][]string, len(threadIDs))
	rows, err := s.q.Query(ctx,
		`SELECT thread_id, COALESCE(array_agg(label ORDER BY label), ARRAY[]::text[])
		 FROM thread_labels WHERE thread_id = ANY($1::uuid[]) GROUP BY thread_id`, threadIDs)
	if err != nil {
		return labelMap, err
	}
	defer rows.Close()
	for rows.Next() {
		var tid string
		var labels []string
		if rows.Scan(&tid, &labels) == nil {
			labelMap[tid] = labels
		}
	}
	return labelMap, rows.Err()
}

func aliasLabels(addresses []string) []string {
	labels := make([]string, len(addresses))
	for i, addr := range addresses {
		labels[i] = "alias:" + addr
	}
	return labels
}

// An empty label searches all mail. Folder lists and select-all pass an explicit label.
func threadFilter(orgID, label, domainID, role string, aliasAddrs []string) (string, []any) {
	args := []any{orgID}
	base := ` FROM threads t WHERE t.org_id=$1 AND t.deleted_at IS NULL`
	const visible = ` AND NOT EXISTS (SELECT 1 FROM thread_labels x WHERE x.thread_id=t.id AND x.label IN ('trash','spam'))`
	switch label {
	case "":
	case "failed":
		base += ` AND EXISTS (SELECT 1 FROM emails fe WHERE fe.thread_id=t.id AND fe.org_id=t.org_id
		 AND fe.direction='outbound' AND fe.status IN ('failed','bounced') AND fe.dismissed_at IS NULL)`
	case "snoozed":
		base += ` AND t.snoozed_until > now()` + visible
	case "archive":
		base += ` AND NOT EXISTS (SELECT 1 FROM thread_labels x WHERE x.thread_id=t.id AND x.label='inbox')` + visible
	default:
		args = append(args, label)
		base += ` AND EXISTS (SELECT 1 FROM thread_labels tl WHERE tl.thread_id=t.id AND tl.org_id=$1 AND tl.label=$2)`
		if label != "trash" && label != "spam" {
			base += visible
		}
		if label == "inbox" {
			base += ` AND (t.snoozed_until IS NULL OR t.snoozed_until<=now())`
		}
	}
	if domainID != "" {
		args = append(args, domainID)
		base += " AND t.domain_id=$" + strconv.Itoa(len(args))
	}
	if role != "admin" {
		args = append(args, aliasLabels(aliasAddrs))
		base += ` AND EXISTS (SELECT 1 FROM thread_labels al WHERE al.thread_id=t.id AND al.org_id=$1 AND al.label=ANY($` + strconv.Itoa(len(args)) + `::text[]))`
	}
	return base, args
}

func (s *PgStore) ListThreads(ctx context.Context, orgID, label, domainID, role string, aliasAddrs []string, page, limit int) ([]map[string]any, int, error) {
	base, args := threadFilter(orgID, label, domainID, role, aliasAddrs)
	return s.threadPage(ctx, base, args, page, limit, true)
}

func (s *PgStore) threadPage(ctx context.Context, base string, args []any, page, limit int, withDates bool) ([]map[string]any, int, error) {
	var total int
	if err := s.q.QueryRow(ctx, "SELECT COUNT(*)"+base, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	if limit <= 0 || page < 1 || total == 0 || page-1 > (total-1)/limit {
		return []map[string]any{}, total, nil
	}
	query := `SELECT t.id,t.domain_id,t.subject,t.participant_emails,t.last_message_at,t.message_count,
		 t.unread_count,t.snippet,t.last_sender,t.original_to,t.created_at,t.trash_expires_at,t.snoozed_until,
		 ` + labelsSubquery + base + ` ORDER BY t.last_message_at DESC,t.id DESC LIMIT $` + strconv.Itoa(len(args)+1) + " OFFSET $" + strconv.Itoa(len(args)+2)
	args = append(args, limit, (page-1)*limit)
	rows, err := s.q.Query(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	threads := make([]map[string]any, 0, limit)
	for rows.Next() {
		var id, dID, subject, snippet, lastSender string
		var labels []string
		var originalTo *string
		var trashExpiresAt, snoozedUntil *time.Time
		var participants json.RawMessage
		var lastMessageAt, createdAt time.Time
		var messageCount, unreadCount int

		err := rows.Scan(&id, &dID, &subject, &participants,
			&lastMessageAt, &messageCount, &unreadCount, &snippet, &lastSender, &originalTo, &createdAt, &trashExpiresAt, &snoozedUntil, &labels)
		if err != nil {
			return nil, 0, err
		}
		t := map[string]any{
			"id":                 id,
			"labels":             labels,
			"domain_id":          dID,
			"subject":            subject,
			"participant_emails": participants,
			"last_message_at":    lastMessageAt,
			"message_count":      messageCount,
			"unread_count":       unreadCount,
			"snippet":            snippet,
			"last_sender":        lastSender,
			"created_at":         createdAt,
		}
		if originalTo != nil {
			t["original_to"] = *originalTo
		}
		if withDates && trashExpiresAt != nil {
			t["trash_expires_at"] = *trashExpiresAt
		}
		if withDates && snoozedUntil != nil {
			t["snoozed_until"] = *snoozedUntil
		}
		threads = append(threads, t)
	}
	return threads, total, rows.Err()
}

func (s *PgStore) GetThread(ctx context.Context, threadID, orgID string) (map[string]any, error) {
	var id, oID, userID, domainID, subject, snippet, lastSender string
	var participants json.RawMessage
	var trashExpiresAt *time.Time
	var lastMessageAt, createdAt time.Time
	var messageCount, unreadCount int
	var labels []string

	err := s.q.QueryRow(ctx,
		`SELECT t.id, t.org_id, t.user_id, t.domain_id, t.subject, t.participant_emails,
		 t.last_message_at, t.message_count, t.unread_count, t.snippet, t.last_sender, t.created_at,
		 t.trash_expires_at,
		 `+labelsSubquery+` as labels
		 FROM threads t WHERE t.id = $1 AND t.org_id = $2`,
		threadID, orgID,
	).Scan(&id, &oID, &userID, &domainID, &subject, &participants,
		&lastMessageAt, &messageCount, &unreadCount, &snippet, &lastSender, &createdAt, &trashExpiresAt, &labels)
	if err != nil {
		return nil, err
	}
	if labels == nil {
		labels = []string{}
	}

	t := map[string]any{
		"id":                 id,
		"domain_id":          domainID,
		"subject":            subject,
		"participant_emails": participants,
		"last_message_at":    lastMessageAt,
		"message_count":      messageCount,
		"unread_count":       unreadCount,
		"labels":             labels,
		"snippet":            snippet,
		"last_sender":        lastSender,
		"created_at":         createdAt,
	}
	if trashExpiresAt != nil {
		t["trash_expires_at"] = *trashExpiresAt
	}
	return t, nil
}

func (s *PgStore) GetThreadEmails(ctx context.Context, threadID, orgID string) ([]map[string]any, error) {
	emailRows, err := s.q.Query(ctx,
		`SELECT id, direction, from_address, to_addresses, cc_addresses, bcc_addresses, reply_to_addresses, subject,
		 body_html, body_plain, status, attachments, message_id, in_reply_to, references_header,
		 delivered_via_alias, sent_as_alias, is_read, dismissed_at, attachment_ids, created_at
		 FROM emails WHERE thread_id = $1 AND org_id = $2 ORDER BY created_at ASC`, threadID, orgID,
	)
	if err != nil {
		return nil, err
	}
	defer emailRows.Close()

	var emails []map[string]any
	for emailRows.Next() {
		var eID, dir, from, eSubject, eStatus string
		var eTo, eCC, eBCC, eReplyTo json.RawMessage
		var bodyHTML, bodyPlain, messageID, inReplyTo *string
		var deliveredViaAlias, sentAsAlias *string
		var attachments, refsHeader json.RawMessage
		var isRead bool
		var dismissedAt *time.Time
		var attachmentIDs json.RawMessage
		var eCreatedAt time.Time

		if err := emailRows.Scan(&eID, &dir, &from, &eTo, &eCC, &eBCC, &eReplyTo, &eSubject,
			&bodyHTML, &bodyPlain, &eStatus, &attachments, &messageID, &inReplyTo, &refsHeader,
			&deliveredViaAlias, &sentAsAlias, &isRead, &dismissedAt, &attachmentIDs, &eCreatedAt); err != nil {
			return nil, err
		}

		email := map[string]any{
			"id":                 eID,
			"direction":          dir,
			"from_address":       from,
			"to_addresses":       eTo,
			"cc_addresses":       eCC,
			"bcc_addresses":      eBCC,
			"reply_to_addresses": eReplyTo,
			"subject":            eSubject,
			"status":             eStatus,
			"attachments":        attachments,
			"is_read":            isRead,
			"created_at":         eCreatedAt,
		}
		if bodyHTML != nil {
			email["body_html"] = *bodyHTML
		}
		if bodyPlain != nil {
			email["body_plain"] = *bodyPlain
		}
		if messageID != nil {
			email["message_id"] = *messageID
		}
		if inReplyTo != nil {
			email["in_reply_to"] = *inReplyTo
		}
		if refsHeader != nil {
			email["references"] = refsHeader
		}
		if deliveredViaAlias != nil {
			email["delivered_via_alias"] = *deliveredViaAlias
		}
		if sentAsAlias != nil {
			email["sent_as_alias"] = *sentAsAlias
		}
		if dismissedAt != nil {
			email["dismissed_at"] = *dismissedAt
		}
		if attachmentIDs != nil {
			email["attachment_ids"] = attachmentIDs
		}
		emails = append(emails, email)
	}
	if emails == nil {
		emails = []map[string]any{}
	}
	return emails, emailRows.Err()
}

func (s *PgStore) VisibleThreadIDs(ctx context.Context, orgID, userID string, threadIDs []string) ([]string, error) {
	rows, err := s.q.Query(ctx, `SELECT t.id FROM threads t
		 WHERE t.org_id=$1 AND t.id=ANY($3::uuid[]) AND t.deleted_at IS NULL AND EXISTS (
		 SELECT 1 FROM aliases a
		 JOIN alias_users au ON au.alias_id=a.id
		 JOIN thread_labels l ON l.label='alias:'||a.address AND l.org_id=t.org_id AND l.thread_id=t.id
		 WHERE a.org_id=$1 AND a.deleted_at IS NULL AND au.user_id=$2
		 )`, orgID, userID, threadIDs)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

func (s *PgStore) CheckThreadVisibility(ctx context.Context, threadID string, aliasLabels []string) (bool, error) {
	var visible bool
	err := s.q.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM thread_labels al WHERE al.thread_id = $1 AND al.label = ANY($2::text[]))`,
		threadID, aliasLabels,
	).Scan(&visible)
	return visible, err
}

func (s *PgStore) GetThreadDomainID(ctx context.Context, threadID, orgID string) (string, error) {
	var domainID string
	err := s.q.QueryRow(ctx,
		"SELECT domain_id FROM threads WHERE id = $1 AND org_id = $2",
		threadID, orgID,
	).Scan(&domainID)
	return domainID, err
}

func (s *PgStore) FetchThreadSummary(ctx context.Context, threadID, orgID string) (map[string]any, error) {
	var id, dID, subject, snippet, lastSender string
	var originalTo *string
	var participants json.RawMessage
	var lastMessageAt, createdAt time.Time
	var messageCount, unreadCount int
	var labels []string

	err := s.q.QueryRow(ctx,
		`SELECT t.id, t.domain_id, t.subject, t.participant_emails,
		 t.last_message_at, t.message_count, t.unread_count, t.snippet, t.last_sender, t.original_to, t.created_at,
		 `+labelsSubquery+` as labels
		 FROM threads t WHERE t.id = $1 AND t.org_id = $2`,
		threadID, orgID,
	).Scan(&id, &dID, &subject, &participants,
		&lastMessageAt, &messageCount, &unreadCount, &snippet, &lastSender, &originalTo, &createdAt, &labels)
	if err != nil {
		return nil, err
	}
	if labels == nil {
		labels = []string{}
	}
	t := map[string]any{
		"id":                 id,
		"domain_id":          dID,
		"subject":            subject,
		"participant_emails": participants,
		"last_message_at":    lastMessageAt,
		"message_count":      messageCount,
		"unread_count":       unreadCount,
		"labels":             labels,
		"snippet":            snippet,
		"last_sender":        lastSender,
		"created_at":         createdAt,
	}
	if originalTo != nil {
		t["original_to"] = *originalTo
	}
	return t, nil
}

func (s *PgStore) UpdateThreadUnread(ctx context.Context, threadID, orgID string, unreadCount int) (int64, error) {
	tag, err := s.q.Exec(ctx,
		"UPDATE threads SET unread_count = $3, updated_at = now() WHERE id = $1 AND org_id = $2",
		threadID, orgID, unreadCount,
	)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

func (s *PgStore) MarkAllEmailsRead(ctx context.Context, threadID, orgID string) error {
	_, err := s.q.Exec(ctx,
		"UPDATE emails SET is_read = true WHERE thread_id = $1 AND org_id = $2",
		threadID, orgID,
	)
	return err
}

func (s *PgStore) MarkLatestEmailUnread(ctx context.Context, threadID, orgID string) error {
	_, err := s.q.Exec(ctx,
		`UPDATE emails SET is_read = false WHERE id = (
		  SELECT id FROM emails WHERE thread_id = $1 AND org_id = $2 ORDER BY created_at DESC LIMIT 1
		)`, threadID, orgID)
	return err
}

func (s *PgStore) SoftDeleteThread(ctx context.Context, threadID, orgID string) (int64, error) {
	tag, err := s.q.Exec(ctx,
		"UPDATE threads SET deleted_at = now(), updated_at = now() WHERE id = $1 AND org_id = $2",
		threadID, orgID,
	)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

func (s *PgStore) SetTrashExpiry(ctx context.Context, threadIDs []string, orgID string) error {
	_, err := s.q.Exec(ctx,
		`UPDATE threads SET trash_expires_at = now() + interval '30 days', updated_at = now()
		 WHERE id = ANY($1::uuid[]) AND org_id = $2`, threadIDs, orgID)
	return err
}

func (s *PgStore) BulkUpdateUnread(ctx context.Context, threadIDs []string, orgID string, unreadCount int) (int64, error) {
	tag, err := s.q.Exec(ctx, `WITH targets AS (
		 SELECT t.id, CASE WHEN $3::int = 1 THEN (
		   SELECT e.id FROM emails e WHERE e.thread_id=t.id AND e.org_id=$2
		   ORDER BY e.created_at DESC, e.id DESC LIMIT 1
		 ) END AS latest
		 FROM threads t WHERE t.id=ANY($1::uuid[]) AND t.org_id=$2 AND t.deleted_at IS NULL
		 FOR UPDATE
		 ), marked AS (
		 UPDATE emails e SET is_read = (e.id IS DISTINCT FROM t.latest)
		 FROM targets t WHERE e.thread_id=t.id AND e.org_id=$2
		 AND e.is_read <> (e.id IS DISTINCT FROM t.latest)
		 )
		 UPDATE threads t SET unread_count=$3, updated_at=now() FROM targets WHERE t.id=targets.id`, threadIDs, orgID, unreadCount)
	return tag.RowsAffected(), err
}

func (s *PgStore) FilterTrashThreadIDs(ctx context.Context, threadIDs []string, orgID string) ([]string, error) {
	// Permanent delete is allowed from trash and spam.
	rows, err := s.q.Query(ctx,
		`SELECT DISTINCT thread_id FROM thread_labels
		 WHERE thread_id = ANY($1::uuid[]) AND org_id = $2 AND label IN ('trash', 'spam')`,
		threadIDs, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var trashIDs []string
	for rows.Next() {
		var tid string
		if rows.Scan(&tid) == nil {
			trashIDs = append(trashIDs, tid)
		}
	}
	return trashIDs, rows.Err()
}

func (s *PgStore) BulkSoftDelete(ctx context.Context, threadIDs []string, orgID string) (int64, error) {
	tag, err := s.q.Exec(ctx,
		`UPDATE threads SET deleted_at = now(), updated_at = now()
		 WHERE id = ANY($1::uuid[]) AND org_id = $2`,
		threadIDs, orgID)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

func (s *PgStore) ResolveFilteredThreadIDs(ctx context.Context, orgID, label, domainID, role string, aliasAddrs []string) ([]string, error) {
	base, args := threadFilter(orgID, label, domainID, role, aliasAddrs)
	query := "SELECT t.id" + base + " LIMIT 10001"
	rows, err := s.q.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	if len(ids) > 10000 {
		return nil, fmt.Errorf("too many threads selected; please narrow your filter")
	}
	return ids, rows.Err()
}

func (s *PgStore) CreateThread(ctx context.Context, orgID, userID, domainID, subject string, participantsJSON []byte, snippet, lastSender string) (string, error) {
	var threadID string
	err := s.q.QueryRow(ctx,
		`INSERT INTO threads (org_id, user_id, domain_id, subject, participant_emails, snippet, last_sender)
		 VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
		orgID, userID, domainID, subject, participantsJSON, snippet, lastSender,
	).Scan(&threadID)
	return threadID, err
}

// ---- Label operations ----

func (s *PgStore) AddLabel(ctx context.Context, threadID, orgID, label string) error {
	// Insert only when the thread belongs to the org, so a client-supplied
	// thread ID cannot attach labels to another org's thread.
	_, err := s.q.Exec(ctx,
		`INSERT INTO thread_labels (thread_id, org_id, label)
		 SELECT t.id, $2, $3 FROM threads t WHERE t.id = $1 AND t.org_id = $2
		 ON CONFLICT DO NOTHING`,
		threadID, orgID, label)
	return err
}

func (s *PgStore) RemoveLabel(ctx context.Context, threadID, orgID, label string) error {
	_, err := s.q.Exec(ctx,
		`DELETE FROM thread_labels WHERE thread_id = $1 AND org_id = $2 AND label = $3`,
		threadID, orgID, label)
	return err
}

func (s *PgStore) RemoveAllLabels(ctx context.Context, threadID, orgID string) error {
	_, err := s.q.Exec(ctx,
		`DELETE FROM thread_labels WHERE thread_id = $1 AND org_id = $2`,
		threadID, orgID)
	return err
}

func (s *PgStore) HasLabel(ctx context.Context, threadID, orgID, label string) bool {
	var exists bool
	if err := s.q.QueryRow(ctx,
		`SELECT EXISTS(SELECT 1 FROM thread_labels WHERE thread_id = $1 AND org_id = $2 AND label = $3)`,
		threadID, orgID, label).Scan(&exists); err != nil {
		slog.Warn("HasLabel: query failed", "thread_id", threadID, "label", label, "error", err)
		return false
	}
	return exists
}

func (s *PgStore) GetLabels(ctx context.Context, threadID string) []string {
	rows, err := s.q.Query(ctx,
		`SELECT label FROM thread_labels WHERE thread_id = $1 ORDER BY label`, threadID)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var labels []string
	for rows.Next() {
		var l string
		if rows.Scan(&l) == nil {
			labels = append(labels, l)
		}
	}
	if labels == nil {
		labels = []string{}
	}
	return labels
}

func (s *PgStore) BulkAddLabel(ctx context.Context, threadIDs []string, orgID, label string) error {
	// Insert only for threads that belong to the org (see AddLabel).
	_, err := s.q.Exec(ctx,
		`INSERT INTO thread_labels (thread_id, org_id, label)
		 SELECT t.id, $2, $3 FROM threads t WHERE t.id = ANY($1::uuid[]) AND t.org_id = $2
		 ON CONFLICT DO NOTHING`,
		threadIDs, orgID, label)
	return err
}

func (s *PgStore) BulkRemoveLabel(ctx context.Context, threadIDs []string, orgID, label string) error {
	_, err := s.q.Exec(ctx,
		`DELETE FROM thread_labels WHERE thread_id = ANY($1::uuid[]) AND org_id = $2 AND label = $3`,
		threadIDs, orgID, label)
	return err
}

// GetLabelCounts returns sidebar counts for one domain: total drafts for the
// user, unread spam, unread failed sends, and unread counts per custom label.
func (s *PgStore) GetLabelCounts(ctx context.Context, orgID, domainID, userID, role string, aliasAddrs []string) (map[string]any, error) {
	result := map[string]any{}

	var draftCount int
	if err := s.q.QueryRow(ctx,
		`SELECT COUNT(*) FROM drafts WHERE org_id = $1 AND domain_id = $2 AND user_id = $3`,
		orgID, domainID, userID,
	).Scan(&draftCount); err != nil {
		return nil, err
	}
	result["drafts"] = draftCount

	aliasFilter := ""
	baseArgs := []interface{}{orgID, domainID}
	if role != "admin" {
		labels := aliasLabels(aliasAddrs)
		aliasFilter = ` AND EXISTS (SELECT 1 FROM thread_labels al WHERE al.thread_id = t.id AND al.label = ANY($3::text[]))`
		baseArgs = append(baseArgs, labels)
	}

	var spamUnread int
	if err := s.q.QueryRow(ctx,
		`SELECT COALESCE(SUM(t.unread_count), 0) FROM threads t
		 JOIN thread_labels tl ON tl.thread_id = t.id
		 WHERE t.org_id = $1 AND t.domain_id = $2 AND tl.label = 'spam' AND t.deleted_at IS NULL`+aliasFilter,
		baseArgs...,
	).Scan(&spamUnread); err != nil {
		return nil, err
	}
	result["spam"] = spamUnread

	var snoozedCount int
	if err := s.q.QueryRow(ctx,
		`SELECT COUNT(DISTINCT t.id) FROM threads t
		 WHERE t.org_id = $1 AND t.domain_id = $2 AND t.deleted_at IS NULL
		 AND t.snoozed_until IS NOT NULL AND t.snoozed_until > now()
		 AND NOT EXISTS (SELECT 1 FROM thread_labels tex WHERE tex.thread_id = t.id AND tex.label IN ('trash','spam'))`+aliasFilter,
		baseArgs...,
	).Scan(&snoozedCount); err != nil {
		return nil, err
	}
	result["snoozed"] = snoozedCount

	var failedCount int
	if err := s.q.QueryRow(ctx,
		`SELECT COUNT(DISTINCT t.id) FROM threads t
		 WHERE t.org_id = $1 AND t.domain_id = $2 AND t.deleted_at IS NULL
		 AND EXISTS (SELECT 1 FROM emails fe WHERE fe.thread_id = t.id
			AND fe.direction = 'outbound' AND fe.status IN ('failed', 'bounced')
			AND fe.dismissed_at IS NULL)`+aliasFilter,
		baseArgs...,
	).Scan(&failedCount); err != nil {
		return nil, err
	}
	result["failed"] = failedCount

	customCounts := map[string]int{}
	rows, err := s.q.Query(ctx,
		`SELECT tl.label, COALESCE(SUM(t.unread_count), 0) FROM threads t
		 JOIN thread_labels tl ON tl.thread_id = t.id
		 WHERE t.org_id = $1 AND t.domain_id = $2 AND t.deleted_at IS NULL
		 AND tl.label NOT IN ('inbox', 'sent', 'archive', 'starred', 'trash', 'spam', 'muted')
		 AND tl.label NOT LIKE 'alias:%'
		 AND NOT EXISTS (SELECT 1 FROM thread_labels tex WHERE tex.thread_id = t.id AND tex.label IN ('trash', 'spam'))`+aliasFilter+`
		 GROUP BY tl.label`,
		baseArgs...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var label string
		var count int
		if rows.Scan(&label, &count) == nil {
			customCounts[label] = count
		}
	}
	result["labels"] = customCounts
	return result, rows.Err()
}
