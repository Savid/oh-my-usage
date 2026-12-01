package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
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
	// App and Hostname are who sent it; when that changed, the greatest by
	// name of what it was.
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
	// Restarts counts the requests that started the conversation over: see
	// ThreadRequest.Restart.
	Restarts int64
	// PeakContext is the most context one request sent: its input, cache
	// read and cache write tokens.
	PeakContext int64
}

// ThreadRequest is one request of a conversation.
type ThreadRequest struct {
	requests.Request
	// Restart is whether the request found none of the gateway's state
	// although an earlier request of the conversation, to the same provider
	// and model, is stored: the gateway keeps its state per model, so the
	// first request to each model starts one, and only a later one that
	// finds none started the conversation over.
	Restart bool
}

// flaggedRequests is a conversation's stored requests, each flagged when it
// restarted the conversation; its one parameter-free condition narrows which
// conversations it reads.
const flaggedRequests = `
	SELECT requests.*,
		session_found = 'new' AND ROW_NUMBER() OVER (
			PARTITION BY thread_source, thread_id, provider, model ORDER BY started_at, request_id
		) > 1 AS restart
	FROM requests`

// threadSums adds up the flagged requests of a conversation.
const threadSums = `thread_source, thread_id, MAX(app), MAX(hostname), json_group_array(DISTINCT model),
	MIN(started_at), MAX(finished_at), COUNT(*),
	SUM(input_tokens), SUM(output_tokens), SUM(cache_read_tokens), SUM(cache_write_tokens), SUM(cost_usd),
	SUM(restart), MAX(input_tokens + cache_read_tokens + cache_write_tokens)`

// threadsQuery adds up the conversations with a request that ended at or
// after its first and fourth parameters, answered by the credential its
// second, third, fifth and sixth name (any, when zero), at most its seventh. The recent ones
// are found by when their requests ended, so only the window is read; each
// one's requests are then read whole, so a restart is judged against all of
// them.
const threadsQuery = `
	WITH recent AS (
		-- By when they ended: without statistics SQLite would rather walk
		-- every conversation ever stored for the DISTINCT.
		SELECT DISTINCT thread_source, thread_id FROM requests INDEXED BY requests_thread_recent
		WHERE finished_at >= ? AND thread_id <> '' AND (? = 0 OR credential_id = ?)
	), flagged AS (` + flaggedRequests + `
		WHERE thread_id <> '' AND (thread_source, thread_id) IN (SELECT thread_source, thread_id FROM recent)
	)
	SELECT ` + threadSums + `
	FROM flagged
	WHERE finished_at >= ? AND (? = 0 OR credential_id = ?)
	GROUP BY thread_source, thread_id
	ORDER BY MAX(finished_at) DESC, thread_source, thread_id
	LIMIT ?`

// threadFlagged is one conversation's flagged requests, by source and id.
const threadFlagged = `WITH flagged AS (` + flaggedRequests + `
	WHERE thread_id <> '' AND thread_source = ? AND thread_id = ?
)`

// threadQuery adds up one conversation, by source and id.
const threadQuery = threadFlagged + `
	SELECT ` + threadSums + ` FROM flagged GROUP BY thread_source, thread_id`

// threadRequestsQuery lists one conversation's newest requests, by source,
// id and how many, oldest first.
const threadRequestsQuery = threadFlagged + `
	SELECT * FROM (
		SELECT ` + requestColumns + `, restart FROM flagged
		ORDER BY started_at DESC, finished_at DESC, request_id
		LIMIT ?
	) ORDER BY started_at, finished_at, request_id`

func scanThread(rows interface{ Scan(dest ...any) error }) (ThreadSummary, error) {
	var (
		t               ThreadSummary
		models          string
		firstAt, lastAt int64
	)

	if err := rows.Scan(&t.Source, &t.ID, &t.App, &t.Hostname, &models, &firstAt, &lastAt, &t.Requests,
		&t.Tokens.Input, &t.Tokens.Output, &t.Tokens.CacheRead, &t.Tokens.CacheWrite, &t.CostUSD,
		&t.Restarts, &t.PeakContext); err != nil {
		return ThreadSummary{}, fmt.Errorf("scan thread: %w", err)
	}

	t.FirstAt = time.UnixMilli(firstAt).UTC()
	t.LastAt = time.UnixMilli(lastAt).UTC()

	if err := json.Unmarshal([]byte(models), &t.Models); err != nil {
		return ThreadSummary{}, fmt.Errorf("scan thread models: %w", err)
	}

	slices.Sort(t.Models)

	return t, nil
}

// Threads returns the conversations with a request that ended at or after
// since, the most recent first, at most limit of them. Only their requests
// from since on are added up; whether each restarted the conversation is
// judged against all of its stored requests. A credential other than zero
// keeps to the requests it answered.
func (s *Store) Threads(ctx context.Context, since time.Time, limit int, credential int64) ([]ThreadSummary, error) {
	rows, err := s.db.QueryContext(ctx, threadsQuery,
		since.UnixMilli(), credential, credential, since.UnixMilli(), credential, credential, limit)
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

// Thread returns one conversation's stored requests, all of them added up,
// and the newest limit of them, oldest first. found is false when none is
// stored.
func (s *Store) Thread(
	ctx context.Context, thread requests.Thread, limit int,
) (summary ThreadSummary, list []ThreadRequest, found bool, err error) {
	if thread.ID == "" {
		return ThreadSummary{}, nil, false, nil
	}

	row := s.db.QueryRowContext(ctx, threadQuery, thread.Source, thread.ID)

	if summary, err = scanThread(row); errors.Is(err, sql.ErrNoRows) {
		return ThreadSummary{}, nil, false, nil
	}

	if err != nil {
		return ThreadSummary{}, nil, false, err
	}

	rows, err := s.db.QueryContext(ctx, threadRequestsQuery, thread.Source, thread.ID, limit)
	if err != nil {
		return ThreadSummary{}, nil, false, fmt.Errorf("query thread requests: %w", err)
	}

	defer func() { _ = rows.Close() }()

	list = []ThreadRequest{}

	for rows.Next() {
		var (
			r                     ThreadRequest
			startedAt, finishedAt int64
			sessionFound          string
		)

		if err = rows.Scan(&r.RequestID, &startedAt, &finishedAt, &r.Format, &r.Stream, &r.InstallID, &r.Hostname,
			&r.App, &r.ScopedClient, &r.RequestedModel, &r.Provider, &r.Model, &r.CredentialID, &r.StopReason,
			&r.Tokens.Input, &r.Tokens.Output, &r.Tokens.CacheRead, &r.Tokens.CacheWrite, &r.CostUSD,
			&r.SessionID, &sessionFound, &r.SessionAppended, &r.Thread.Source, &r.Thread.ID, &r.Restart); err != nil {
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
