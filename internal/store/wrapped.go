package store

import (
	"context"
	"fmt"
	"time"

	"github.com/savid/oh-my-usage/pkg/requests"
	"github.com/savid/oh-my-usage/pkg/traffic"
)

// Recap holds only aggregates. A day is a civil date in the reader's zone.
type Recap struct {
	Counts                       traffic.Counts
	Days                         []int
	Hours                        [24]int
	Models, Providers, Clients   map[string]traffic.Counts
	Sessions, Longest, ToolCalls int
	PeakContext                  int64
}

// Year reads only the fields used by Wrapped in one snapshot. Keep one
// counter per named thread rather than loading its requests into memory.
func (s *Store) Year(ctx context.Context, year int, zone *time.Location) (Recap, error) {
	start := time.Date(year, time.January, 1, 0, 0, 0, 0, zone)
	end := start.AddDate(1, 0, 0)
	rows, err := s.db.QueryContext(ctx, `
		SELECT finished_at, model, provider, coalesce(nullif(install_id, ''), app),
			thread_source, thread_id, stop_reason, input_tokens, output_tokens,
			cache_read_tokens, cache_write_tokens, cost_usd
		FROM requests WHERE finished_at >= ? AND finished_at < ?`, start.UnixMilli(), end.UnixMilli())
	if err != nil {
		return Recap{}, fmt.Errorf("query year: %w", err)
	}
	defer func() { _ = rows.Close() }()
	r := Recap{
		Days:   make([]int, end.AddDate(0, 0, -1).YearDay()),
		Models: map[string]traffic.Counts{}, Providers: map[string]traffic.Counts{}, Clients: map[string]traffic.Counts{},
	}
	threads := map[requests.Thread]int{}
	for rows.Next() {
		var finished int64
		var model, provider, client, stop string
		var thread requests.Thread
		c := traffic.Counts{Requests: 1}
		if err = rows.Scan(&finished, &model, &provider, &client, &thread.Source, &thread.ID, &stop,
			&c.InputTokens, &c.OutputTokens, &c.CacheReadTokens, &c.CacheWriteTokens, &c.CostUSD); err != nil {
			return Recap{}, fmt.Errorf("scan year: %w", err)
		}
		at := time.UnixMilli(finished).In(zone)
		r.Days[at.YearDay()-1]++
		r.Hours[at.Hour()]++
		r.Counts = r.Counts.Add(c)
		r.Models[model] = r.Models[model].Add(c)
		r.Providers[provider] = r.Providers[provider].Add(c)
		r.Clients[client] = r.Clients[client].Add(c)
		r.PeakContext = max(r.PeakContext, c.InputTokens+c.CacheReadTokens+c.CacheWriteTokens)
		if stop == "toolUse" {
			r.ToolCalls++
		}
		if thread.ID != "" {
			threads[thread]++
			r.Longest = max(r.Longest, threads[thread])
		}
	}
	if err = rows.Err(); err != nil {
		return Recap{}, fmt.Errorf("read year: %w", err)
	}
	r.Sessions = len(threads)
	return r, nil
}
