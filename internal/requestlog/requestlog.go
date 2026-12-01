// Package requestlog keeps the gateway's chat requests up to date from its
// request log, when the gateway serves one.
//
// A stock omp gateway does not: it answers the log's path with 404, and the
// reader then only asks again now and then, in case the gateway is upgraded.
package requestlog

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/savid/oh-my-usage/pkg/requests"
)

const (
	// pageSize is how many records one read asks for: the gateway answers
	// up to 5,000.
	pageSize = 1000
	// maxPages bounds one collection. The gateway holds 10,000 records, so
	// a reader that starts behind catches up in one collection.
	maxPages = 20
	// collectTimeout bounds one collection.
	collectTimeout = time.Minute
	// recheckUnsupported is how often a gateway without the log is asked
	// again.
	recheckUnsupported = 10 * time.Minute
	// pruneEvery is how often old requests are deleted.
	pruneEvery = time.Hour
)

// Gateway is what the reader asks an omp auth gateway.
type Gateway interface {
	// Requests returns the log's records after the record `after`, at most
	// limit of them; requests.ErrUnsupported when the gateway has no log.
	Requests(ctx context.Context, after int64, limit int) (requests.Page, error)
}

// Record is where the reader keeps the requests.
type Record interface {
	RequestCursor(ctx context.Context) (requests.Cursor, error)
	AddRequests(ctx context.Context, batch []requests.Request, cursor requests.Cursor) error
	PruneRequests(ctx context.Context, before time.Time) (int64, error)
}

// Config holds what a Reader needs.
type Config struct {
	Gateway Gateway
	Record  Record
	// Interval is the time between reads.
	Interval time.Duration
	// Retention is how long requests are kept; zero keeps them forever.
	Retention time.Duration
	// Now returns the current time; nil takes time.Now. Tests set it.
	Now func() time.Time
}

// Status is how reading the log goes.
type Status struct {
	// Checked is whether the gateway has answered whether it serves the log.
	Checked bool
	// Supported is whether it does.
	Supported bool
	// UpdatedAt is the last successful read; zero before the first.
	UpdatedAt time.Time
	// Err is why the last read failed; empty when it succeeded.
	Err string
	// Missed counts the records the gateway dropped before they were read,
	// since the daemon started.
	Missed int64
}

// Reader owns the read loop.
type Reader struct {
	log *slog.Logger
	cfg Config

	// reading serialises reads.
	reading   sync.Mutex
	prunedAt  time.Time
	checkedAt time.Time

	mu     sync.Mutex
	status Status
}

// New returns a Reader that has not read yet.
func New(log *slog.Logger, cfg Config) *Reader {
	if cfg.Now == nil {
		cfg.Now = time.Now
	}

	return &Reader{log: log, cfg: cfg}
}

// Run reads once, then every Interval, until ctx is cancelled.
func (r *Reader) Run(ctx context.Context) {
	r.Collect(ctx)

	ticker := time.NewTicker(r.cfg.Interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			r.Collect(ctx)
		}
	}
}

// Status returns how reading the log goes.
func (r *Reader) Status() Status {
	r.mu.Lock()
	defer r.mu.Unlock()

	return r.status
}

// Collect reads what the log added since the last read. A gateway known not
// to serve the log is only asked again after recheckUnsupported.
func (r *Reader) Collect(ctx context.Context) {
	r.reading.Lock()
	defer r.reading.Unlock()

	now := r.cfg.Now()

	previous := r.Status()
	if previous.Checked && !previous.Supported && now.Sub(r.checkedAt) < recheckUnsupported {
		return
	}

	ctx, cancel := context.WithTimeout(ctx, collectTimeout)
	defer cancel()

	missed, err := r.collect(ctx)
	// Only a gateway not yet seen serving the log is judged by a 404: once
	// it has, a 404 is a proxy answering for it while it restarts, say.
	unsupported := errors.Is(err, requests.ErrUnsupported) && !previous.Supported

	r.mu.Lock()

	switch {
	case unsupported:
		r.checkedAt = now
		r.status = Status{Checked: true, Missed: previous.Missed}
	case err != nil:
		// Pages read before the failure are stored, and so is what they lost.
		r.status.Err = err.Error()
		r.status.Missed += missed
	default:
		r.status = Status{Checked: true, Supported: true, UpdatedAt: now.UTC(), Missed: previous.Missed + missed}
	}

	current := r.status
	r.mu.Unlock()

	r.report(ctx, previous, current, missed, err)

	if err == nil {
		r.prune(ctx, now)
	}
}

// report logs only when the outcome changes, and every loss.
func (r *Reader) report(ctx context.Context, previous, current Status, missed int64, err error) {
	switch {
	case current.Checked && !current.Supported && (!previous.Checked || previous.Supported):
		r.log.InfoContext(ctx, "the gateway serves no request log; threads are off")
	case err != nil && (!current.Checked || current.Supported) && previous.Err != err.Error():
		r.log.WarnContext(ctx, "requests not read", "error", err)
	case err == nil && previous.Err != "":
		r.log.InfoContext(ctx, "reading requests again")
	case err == nil && (!previous.Checked || !previous.Supported):
		r.log.InfoContext(ctx, "reading the gateway's request log")
	}

	if missed > 0 {
		r.log.WarnContext(ctx, "the gateway dropped requests before they were read", "missed", missed)
	}
}

// collect reads pages until it has caught up, storing each with the cursor
// after it, and returns how many records were lost.
func (r *Reader) collect(ctx context.Context) (int64, error) {
	cursor, err := r.cfg.Record.RequestCursor(ctx)
	if err != nil {
		return 0, err
	}

	var lost int64

	for range maxPages {
		page, readErr := r.cfg.Gateway.Requests(ctx, cursor.Seq, pageSize)
		if readErr != nil {
			return lost, readErr
		}

		after, reread := requests.Start(cursor, page)
		if reread {
			r.log.InfoContext(ctx, "the gateway restarted; reading its request log from the start")

			if page, readErr = r.cfg.Gateway.Requests(ctx, after, pageSize); readErr != nil {
				return lost, readErr
			}
		}

		next, missed := requests.Advance(after, page)
		if err = r.cfg.Record.AddRequests(ctx, page.Requests, next); err != nil {
			return lost, fmt.Errorf("store requests: %w", err)
		}

		// Before the first read, what the gateway dropped was never ours to miss.
		if cursor.BootID != "" {
			lost += missed
		}
		cursor = next

		if requests.Caught(cursor, page) || len(page.Requests) == 0 {
			return lost, nil
		}
	}

	return lost, nil
}

func (r *Reader) prune(ctx context.Context, now time.Time) {
	if r.cfg.Retention <= 0 || now.Sub(r.prunedAt) < pruneEvery {
		return
	}

	r.prunedAt = now

	if _, err := r.cfg.Record.PruneRequests(ctx, now.Add(-r.cfg.Retention)); err != nil {
		r.log.WarnContext(ctx, "prune requests", "error", err)
	}
}
