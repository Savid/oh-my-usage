package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/savid/oh-my-usage/pkg/requests"
)

// requestColumns are a request's columns, in the order every request
// statement reads and writes them.
const requestColumns = `request_id, started_at, finished_at, format, stream, install_id, hostname, app,
	scoped_client, requested_model, provider, model, credential_id, stop_reason,
	input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd,
	session_id, session_found, session_appended, thread_source, thread_id`

// RequestCursor returns how far the gateway's request log has been read; the
// zero Cursor before the first read.
func (s *Store) RequestCursor(ctx context.Context) (requests.Cursor, error) {
	var cursor requests.Cursor

	err := s.db.QueryRowContext(ctx, "SELECT boot_id, seq FROM request_cursor WHERE id = 1").
		Scan(&cursor.BootID, &cursor.Seq)
	if errors.Is(err, sql.ErrNoRows) {
		return requests.Cursor{}, nil
	}

	if err != nil {
		return requests.Cursor{}, fmt.Errorf("read request cursor: %w", err)
	}

	return cursor, nil
}

// AddRequests stores requests and moves the cursor, as one change: a page is
// stored whole or not at all. A request already stored is kept as it was.
func (s *Store) AddRequests(ctx context.Context, batch []requests.Request, cursor requests.Cursor) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}

	defer func() { _ = tx.Rollback() }()

	if len(batch) > 0 {
		stmt, prepareErr := tx.PrepareContext(ctx, "INSERT OR IGNORE INTO requests ("+requestColumns+`)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
		if prepareErr != nil {
			return fmt.Errorf("prepare: %w", prepareErr)
		}

		defer func() { _ = stmt.Close() }()

		for _, r := range batch {
			if _, err = stmt.ExecContext(ctx, r.RequestID, r.StartedAt.UnixMilli(), r.FinishedAt.UnixMilli(), r.Format,
				r.Stream, r.InstallID, r.Hostname, r.App, r.ScopedClient, r.RequestedModel, r.Provider, r.Model,
				r.CredentialID, r.StopReason, r.Tokens.Input, r.Tokens.Output, r.Tokens.CacheRead, r.Tokens.CacheWrite,
				r.CostUSD, r.SessionID, string(r.SessionFound), r.SessionAppended, r.Thread.Source, r.Thread.ID); err != nil {
				return fmt.Errorf("add request: %w", err)
			}
		}
	}

	if _, err = tx.ExecContext(ctx, `
		INSERT INTO request_cursor (id, boot_id, seq) VALUES (1, ?, ?)
		ON CONFLICT (id) DO UPDATE SET boot_id = excluded.boot_id, seq = excluded.seq`,
		cursor.BootID, cursor.Seq); err != nil {
		return fmt.Errorf("store request cursor: %w", err)
	}

	if err = tx.Commit(); err != nil {
		return fmt.Errorf("commit: %w", err)
	}

	return nil
}

// ThreadSummary is one conversation's requests added up.
type ThreadSummary struct {
	requests.Thread
	// App and Hostname are who sent it: the last seen, when it changed.
	App      string
	Hostname string
	// Models are the models that answered it, in name order.
	Models []string
	// FirstAt is when its first request started; LastAt when its last ended.
	FirstAt  time.Time
	LastAt   time.Time
	Requests int64
	Tokens   requests.Tokens
	CostUSD  float64
	// NewSessions counts requests that found no session state, so started
	// the conversation over at the provider: its first, and every restart.
	NewSessions int64
}

// threadSums adds up a thread's requests.
const threadSums = `thread_source, thread_id, MAX(app), MAX(hostname), GROUP_CONCAT(DISTINCT model),
	MIN(started_at), MAX(finished_at), COUNT(*),
	SUM(input_tokens), SUM(output_tokens), SUM(cache_read_tokens), SUM(cache_write_tokens), SUM(cost_usd),
	SUM(session_found = 'new')`

func scanThread(rows interface{ Scan(dest ...any) error }) (ThreadSummary, error) {
	var (
		t               ThreadSummary
		models          sql.NullString
		firstAt, lastAt int64
	)

	if err := rows.Scan(&t.Source, &t.ID, &t.App, &t.Hostname, &models, &firstAt, &lastAt, &t.Requests,
		&t.Tokens.Input, &t.Tokens.Output, &t.Tokens.CacheRead, &t.Tokens.CacheWrite, &t.CostUSD,
		&t.NewSessions); err != nil {
		return ThreadSummary{}, fmt.Errorf("scan thread: %w", err)
	}

	t.FirstAt = time.UnixMilli(firstAt).UTC()
	t.LastAt = time.UnixMilli(lastAt).UTC()
	t.Models = []string{}

	if models.Valid && models.String != "" {
		t.Models = strings.Split(models.String, ",")
		slices.Sort(t.Models)
	}

	return t, nil
}

// Threads returns the conversations with a request that ended at or after
// since, the most recent first, at most limit of them. Only their requests
// from since on are added up.
func (s *Store) Threads(ctx context.Context, since time.Time, limit int) ([]ThreadSummary, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT `+threadSums+`
		FROM requests
		WHERE thread_id <> '' AND finished_at >= ?
		GROUP BY thread_source, thread_id
		ORDER BY MAX(finished_at) DESC, thread_source, thread_id
		LIMIT ?`, since.UnixMilli(), limit)
	if err != nil {
		return nil, fmt.Errorf("query threads: %w", err)
	}

	defer func() { _ = rows.Close() }()

	out := []ThreadSummary{}

	for rows.Next() {
		thread, scanErr := scanThread(rows)
		if scanErr != nil {
			return nil, scanErr
		}

		out = append(out, thread)
	}

	if err = rows.Err(); err != nil {
		return nil, fmt.Errorf("read threads: %w", err)
	}

	return out, nil
}

// Thread returns one conversation's requests, all of them added up, and the
// newest limit of them, oldest first. found is false when none is stored.
func (s *Store) Thread(
	ctx context.Context, thread requests.Thread, limit int,
) (summary ThreadSummary, list []requests.Request, found bool, err error) {
	row := s.db.QueryRowContext(ctx, `
		SELECT `+threadSums+`
		FROM requests
		WHERE thread_source = ? AND thread_id = ? AND thread_id <> ''
		GROUP BY thread_source, thread_id`, thread.Source, thread.ID)

	if summary, err = scanThread(row); errors.Is(err, sql.ErrNoRows) {
		return ThreadSummary{}, nil, false, nil
	}

	if err != nil {
		return ThreadSummary{}, nil, false, err
	}

	rows, err := s.db.QueryContext(ctx, `
		SELECT * FROM (
			SELECT `+requestColumns+`
			FROM requests
			WHERE thread_source = ? AND thread_id = ?
			ORDER BY started_at DESC, finished_at DESC, request_id
			LIMIT ?
		) ORDER BY started_at, finished_at, request_id`, thread.Source, thread.ID, limit)
	if err != nil {
		return ThreadSummary{}, nil, false, fmt.Errorf("query thread requests: %w", err)
	}

	defer func() { _ = rows.Close() }()

	list = []requests.Request{}

	for rows.Next() {
		var (
			r                     requests.Request
			startedAt, finishedAt int64
			sessionFound          string
		)

		if err = rows.Scan(&r.RequestID, &startedAt, &finishedAt, &r.Format, &r.Stream, &r.InstallID, &r.Hostname,
			&r.App, &r.ScopedClient, &r.RequestedModel, &r.Provider, &r.Model, &r.CredentialID, &r.StopReason,
			&r.Tokens.Input, &r.Tokens.Output, &r.Tokens.CacheRead, &r.Tokens.CacheWrite, &r.CostUSD,
			&r.SessionID, &sessionFound, &r.SessionAppended, &r.Thread.Source, &r.Thread.ID); err != nil {
			return ThreadSummary{}, nil, false, fmt.Errorf("scan thread request: %w", err)
		}

		r.StartedAt = time.UnixMilli(startedAt).UTC()
		r.FinishedAt = time.UnixMilli(finishedAt).UTC()
		r.SessionFound = requests.SessionFound(sessionFound)
		list = append(list, r)
	}

	if err = rows.Err(); err != nil {
		return ThreadSummary{}, nil, false, fmt.Errorf("read thread requests: %w", err)
	}

	return summary, list, true, nil
}

// PruneRequests deletes the requests that ended earlier than before and reports how many.
func (s *Store) PruneRequests(ctx context.Context, before time.Time) (int64, error) {
	res, err := s.db.ExecContext(ctx, "DELETE FROM requests WHERE finished_at < ?", before.UnixMilli())
	if err != nil {
		return 0, fmt.Errorf("prune requests: %w", err)
	}

	n, err := res.RowsAffected()
	if err != nil {
		return 0, fmt.Errorf("prune requests: %w", err)
	}

	return n, nil
}
