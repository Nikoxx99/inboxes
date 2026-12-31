package store

import (
	"context"
	"encoding/json"
	"fmt"
)

func (s *PgStore) ListDomains(ctx context.Context, orgID string, includeHidden bool) ([]map[string]any, error) {
	var query string
	if includeHidden {
		query = `SELECT id, org_id, domain, resend_domain_id, status,
				display_order, dns_records, hidden, created_at
		 FROM domains WHERE org_id = $1 ORDER BY display_order, created_at`
	} else {
		query = `SELECT id, org_id, domain, resend_domain_id, status,
				display_order, dns_records, created_at
		 FROM domains WHERE org_id = $1 AND hidden = false ORDER BY display_order, created_at`
	}
	rows, err := s.q.Query(ctx, query, orgID)
	if err != nil {
		return nil, err
	}
	return scanMaps(rows)
}

func (s *PgStore) InsertDomain(ctx context.Context, orgID, domain, resendDomainID, status string, dnsRecords json.RawMessage) (string, error) {
	var id string
	err := s.q.QueryRow(ctx,
		`INSERT INTO domains (org_id, domain, resend_domain_id, status, dns_records)
		 VALUES ($1, $2, $3, $4, $5) RETURNING id`,
		orgID, domain, resendDomainID, status, dnsRecords,
	).Scan(&id)
	return id, err
}

func (s *PgStore) GetResendDomainID(ctx context.Context, domainID, orgID string) (string, error) {
	var resendID string
	err := s.q.QueryRow(ctx,
		`SELECT resend_domain_id FROM domains WHERE id = $1 AND org_id = $2`,
		domainID, orgID).Scan(&resendID)
	return resendID, err
}

func (s *PgStore) UpdateDomainStatus(ctx context.Context, domainID, status string, dnsRecords json.RawMessage) error {
	_, err := s.q.Exec(ctx,
		`UPDATE domains SET status = $1, dns_records = $2, updated_at = now() WHERE id = $3`,
		status, dnsRecords, domainID)
	return err
}

func (s *PgStore) ReorderDomains(ctx context.Context, orgID string, order []DomainOrder) error {
	return s.reorder(ctx, orgID, order, `UPDATE domains SET display_order = items.position, updated_at = now()`)
}

func (s *PgStore) reorder(ctx context.Context, orgID string, order []DomainOrder, update string) error {
	// Duplicate IDs keep the last position in the request.
	positions := make(map[string]int, len(order))
	for _, item := range order {
		positions[item.ID] = item.Order
	}
	ids := make([]string, 0, len(positions))
	ranks := make([]int, 0, len(positions))
	for id, pos := range positions {
		ids = append(ids, id)
		ranks = append(ranks, pos)
	}
	_, err := s.q.Exec(ctx, update+` FROM unnest($1::uuid[], $2::int[]) AS items(item_id,position)
		 WHERE id = items.item_id AND org_id = $3`, ids, ranks, orgID)
	return err
}

func (s *PgStore) GetUnreadCounts(ctx context.Context, orgID string, role string, aliasAddrs []string) (map[string]int, error) {
	query := `SELECT t.domain_id, COALESCE(SUM(t.unread_count), 0)
		 FROM threads t
		 JOIN thread_labels tl ON tl.thread_id = t.id
		 JOIN domains d ON d.id = t.domain_id
		 WHERE d.org_id = $1 AND tl.label = 'inbox' AND t.deleted_at IS NULL
		 AND (t.snoozed_until IS NULL OR t.snoozed_until <= now())
		 AND NOT EXISTS (SELECT 1 FROM thread_labels tex WHERE tex.thread_id = t.id AND tex.label IN ('trash','spam'))`
	args := []interface{}{orgID}

	// Non-admins: filter by alias visibility (same as ListThreads)
	if role != "admin" {
		if aliasAddrs == nil {
			aliasAddrs = []string{}
		}
		labels := make([]string, len(aliasAddrs))
		for i, addr := range aliasAddrs {
			labels[i] = "alias:" + addr
		}
		query += ` AND EXISTS (SELECT 1 FROM thread_labels al WHERE al.thread_id = t.id AND al.label = ANY($2::text[]))`
		args = append(args, labels)
	}

	query += ` GROUP BY t.domain_id`

	rows, err := s.q.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	counts := map[string]int{}
	for rows.Next() {
		var domainID string
		var count int
		if rows.Scan(&domainID, &count) == nil {
			counts[domainID] = count
		}
	}
	return counts, nil
}

func (s *PgStore) UpdateDomainVisibility(ctx context.Context, orgID string, visibleIDs []string) error {
	_, err := s.q.Exec(ctx, `UPDATE domains SET hidden = NOT (id = ANY(COALESCE($2::uuid[],ARRAY[]::uuid[]))), updated_at = now()
		 WHERE org_id = $1 AND status <> 'deleted'`, orgID, visibleIDs)
	return err
}

func (s *PgStore) SyncDomains(ctx context.Context, orgID string, resendDomains []ResendDomainInfo) error {
	names, ids, statuses := make([]string, len(resendDomains)), make([]string, len(resendDomains)), make([]string, len(resendDomains))
	for i, d := range resendDomains {
		names[i], ids[i], statuses[i] = d.Name, d.ID, d.Status
	}
	_, err := s.q.Exec(ctx, `WITH remote AS (
		 SELECT DISTINCT ON (name) name, remote_id, state FROM unnest($2::text[], $3::text[], $4::text[])
		 WITH ORDINALITY AS r(name, remote_id, state, ord) ORDER BY name, ord DESC
		 ), synced AS (
		 INSERT INTO domains (org_id, domain, resend_domain_id, status, hidden)
		 SELECT $1, name, remote_id, state::domain_status, true FROM remote
		 ON CONFLICT (domain) WHERE status NOT IN ('deleted') DO UPDATE
		 SET status = EXCLUDED.status, updated_at = now() WHERE domains.org_id = EXCLUDED.org_id
		 )
		 UPDATE domains SET status = 'disconnected', updated_at = now()
		 WHERE org_id = $1 AND status NOT IN ('deleted','disconnected')
		 AND NOT EXISTS (SELECT 1 FROM remote WHERE remote.name = domains.domain)`, orgID, names, ids, statuses)
	return err
}

func (s *PgStore) SoftDeleteDomain(ctx context.Context, domainID, orgID string) (int64, error) {
	tag, err := s.q.Exec(ctx,
		`UPDATE domains SET status = 'deleted', hidden = true, updated_at = now() WHERE id = $1 AND org_id = $2`,
		domainID, orgID)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

func (s *PgStore) CascadeDeleteDomain(ctx context.Context, domainID string) error {
	// Runs inside the delete transaction — any failure must roll back the
	// whole delete, so errors are returned, not swallowed.
	if _, err := s.q.Exec(ctx, `DELETE FROM alias_users WHERE alias_id IN (SELECT id FROM aliases WHERE domain_id = $1)`, domainID); err != nil {
		return fmt.Errorf("cascade delete alias_users: %w", err)
	}
	if _, err := s.q.Exec(ctx, `UPDATE aliases SET deleted_at = now() WHERE domain_id = $1 AND deleted_at IS NULL`, domainID); err != nil {
		return fmt.Errorf("cascade delete aliases: %w", err)
	}
	if _, err := s.q.Exec(ctx, `UPDATE threads SET deleted_at = now(), updated_at = now() WHERE domain_id = $1 AND deleted_at IS NULL`, domainID); err != nil {
		return fmt.Errorf("cascade delete threads: %w", err)
	}
	if _, err := s.q.Exec(ctx, `DELETE FROM discovered_addresses WHERE domain_id = $1`, domainID); err != nil {
		return fmt.Errorf("cascade delete discovered_addresses: %w", err)
	}
	return nil
}

func (s *PgStore) ListDiscoveredDomains(ctx context.Context, orgID string) ([]map[string]any, error) {
	rows, err := s.q.Query(ctx,
		`SELECT id, domain, first_seen_at
		 FROM discovered_domains
		 WHERE org_id = $1 AND dismissed = false
		 ORDER BY first_seen_at DESC`,
		orgID,
	)
	if err != nil {
		return nil, err
	}
	return scanMaps(rows)
}

func (s *PgStore) DismissDiscoveredDomainByName(ctx context.Context, orgID, domain string) error {
	_, err := s.q.Exec(ctx,
		`UPDATE discovered_domains SET dismissed = true WHERE org_id = $1 AND lower(domain) = lower($2)`,
		orgID, domain,
	)
	return err
}

func (s *PgStore) DismissDiscoveredDomain(ctx context.Context, id, orgID string) error {
	_, err := s.q.Exec(ctx,
		`UPDATE discovered_domains SET dismissed = true WHERE id = $1 AND org_id = $2`,
		id, orgID,
	)
	return err
}

func (s *PgStore) UpdateWebhookConfig(ctx context.Context, orgID, webhookID string, encSecret, encIV, encTag string) error {
	_, err := s.q.Exec(ctx,
		`UPDATE orgs SET resend_webhook_id = $1,
		 resend_webhook_secret = NULL,
		 resend_webhook_secret_encrypted = $2, resend_webhook_secret_iv = $3, resend_webhook_secret_tag = $4,
		 updated_at = now() WHERE id = $5`,
		webhookID, encSecret, encIV, encTag, orgID,
	)
	return err
}
