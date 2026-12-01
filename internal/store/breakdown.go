package store

import (
	"context"
	"fmt"
	"time"

	"github.com/savid/oh-my-usage/pkg/requests"
)

// BreakdownBy is how RequestCells groups requests.
type BreakdownBy int

// The groupings of requests.
const (
	// BySession groups by the session the client named: its source and id.
	BySession BreakdownBy = iota
	// ByClient groups by the client installation and its application.
	ByClient
)

// breakdownColumns are each grouping's key columns, and the host they came
// from (none for a session).
var breakdownColumns = map[BreakdownBy]struct{ key, host string }{
	BySession: {"thread_source, thread_id", "''"},
	ByClient:  {"install_id, app", "MAX(hostname)"},
}

// RequestCells adds up the requests that ended from start, in steps of step,
// for steps steps, by group and step. Requests are placed by when they ended.
// A credential other than zero counts only the requests it answered.
func (s *Store) RequestCells(
	ctx context.Context, by BreakdownBy, start time.Time, step time.Duration, steps int, credential int64,
) ([]requests.Cell, error) {
	columns, ok := breakdownColumns[by]
	if !ok {
		return nil, fmt.Errorf("unknown breakdown %d", by)
	}

	from, width := start.UnixMilli(), max(1, step.Milliseconds())

	// The keys and the bucket are this file's own constants, never input.
	//nolint:gosec // G202: the concatenated parts are the constants above.
	rows, err := s.db.QueryContext(ctx, `
		SELECT (finished_at - ?) / ?, `+columns.key+`, `+columns.host+`, `+trafficSums+`
		FROM (
			SELECT finished_at, thread_source, thread_id, install_id, app, hostname,
				1 AS requests, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd
			FROM requests
			WHERE finished_at >= ? AND finished_at < ? AND (? = 0 OR credential_id = ?)
		)
		GROUP BY 1, `+columns.key,
		from, width, from, from+width*int64(steps), credential, credential)
	if err != nil {
		return nil, fmt.Errorf("query request cells: %w", err)
	}

	defer func() { _ = rows.Close() }()

	cells := []requests.Cell{}

	for rows.Next() {
		var c requests.Cell
		if err = rows.Scan(append([]any{&c.Index, &c.Key.Source, &c.Key.ID, &c.Hostname}, countTargets(&c.Counts)...)...); err != nil {
			return nil, fmt.Errorf("scan request cell: %w", err)
		}

		cells = append(cells, c)
	}

	if err = rows.Err(); err != nil {
		return nil, fmt.Errorf("read request cells: %w", err)
	}

	return cells, nil
}
