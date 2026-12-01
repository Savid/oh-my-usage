package store

import (
	"context"
	"fmt"
	"strings"
)

// ExplainThreadQueries returns SQLite's plan for each thread query, one step
// a line.
func ExplainThreadQueries(ctx context.Context, s *Store) (map[string]string, error) {
	queries := map[string]struct {
		query string
		args  []any
	}{
		"threads":             {threadsQuery, []any{0, 0, 0, 0, 0, 0, 10}},
		"threadsByCredential": {threadsQuery, []any{0, 7, 7, 0, 7, 7, 10}},
		"thread":              {threadQuery, []any{"amp", "T-1"}},
		"threadRequests":      {threadRequestsQuery, []any{"amp", "T-1", 10}},
	}

	out := map[string]string{}

	for name, q := range queries {
		rows, err := s.db.QueryContext(ctx, "EXPLAIN QUERY PLAN "+q.query, q.args...)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}

		var steps []string

		for rows.Next() {
			var (
				id, parent, unused int
				detail             string
			)

			if err = rows.Scan(&id, &parent, &unused, &detail); err != nil {
				_ = rows.Close()

				return nil, fmt.Errorf("%s: %w", name, err)
			}

			steps = append(steps, detail)
		}

		_ = rows.Close()
		out[name] = strings.Join(steps, "\n")
	}

	return out, nil
}
