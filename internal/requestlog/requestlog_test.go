package requestlog_test

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/savid/oh-my-usage/internal/requestlog"
	"github.com/savid/oh-my-usage/internal/store"
	"github.com/savid/oh-my-usage/pkg/requests"
)

var (
	t0     = time.Date(2026, time.December, 1, 9, 0, 0, 0, time.UTC)
	thread = requests.Thread{Source: "amp", ID: "T-1"}
)

// fakeGateway keeps a log as omp's gateway does: a ring of the newest
// records, numbered from 1 on each boot, read by cursor.
type fakeGateway struct {
	mu       sync.Mutex
	boot     string
	capacity int
	latest   int64
	records  []requests.Request
	err      error
	asked    int
}

func newGateway(capacity int) *fakeGateway {
	return &fakeGateway{boot: "boot-1", capacity: capacity}
}

// add appends n requests of thread, the first started at start.
func (g *fakeGateway) add(n int, start time.Time) {
	g.mu.Lock()
	defer g.mu.Unlock()

	for i := range n {
		g.latest++
		at := start.Add(time.Duration(i) * time.Second)
		g.records = append(g.records, requests.Request{
			Seq: g.latest, RequestID: fmt.Sprintf("%s-%d", g.boot, g.latest), StartedAt: at,
			FinishedAt: at.Add(time.Second), Provider: "anthropic", Model: "claude-opus-5",
			SessionFound: requests.SessionByHistory, Thread: thread, Tokens: requests.Tokens{CacheWrite: 10},
		})
	}

	if len(g.records) > g.capacity {
		g.records = g.records[len(g.records)-g.capacity:]
	}
}

func (g *fakeGateway) restart(boot string) {
	g.mu.Lock()
	defer g.mu.Unlock()

	g.boot, g.latest, g.records = boot, 0, nil
}

func (g *fakeGateway) fail(err error) {
	g.mu.Lock()
	defer g.mu.Unlock()

	g.err = err
}

func (g *fakeGateway) Requests(_ context.Context, after int64, limit int) (requests.Page, error) {
	g.mu.Lock()
	defer g.mu.Unlock()

	g.asked++

	if g.err != nil {
		return requests.Page{}, g.err
	}

	page := requests.Page{BootID: g.boot, LatestSeq: g.latest}
	if len(g.records) > 0 {
		page.OldestSeq = g.records[0].Seq
	}

	for _, r := range g.records {
		if r.Seq > after && len(page.Requests) < limit {
			page.Requests = append(page.Requests, r)
		}
	}

	return page, nil
}

func newReader(t *testing.T, g *fakeGateway, now *time.Time) (*requestlog.Reader, *store.Store) {
	t.Helper()

	s, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "usage.db"))
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { _ = s.Close() })

	r := requestlog.New(slog.New(slog.DiscardHandler), requestlog.Config{
		Gateway: g, Record: s, Interval: 5 * time.Second, Retention: 24 * time.Hour,
		Now: func() time.Time { return *now },
	})

	return r, s
}

func storedRequests(t *testing.T, s *store.Store) int64 {
	t.Helper()

	summary, _, _, err := s.Thread(context.Background(), thread, 1)
	if err != nil {
		t.Fatal(err)
	}

	return summary.Requests
}

func TestReaderCatchesUpAndReadsOn(t *testing.T) {
	t.Parallel()

	now := t0
	g := newGateway(10_000)
	g.add(2500, t0.Add(-time.Hour))
	r, s := newReader(t, g, &now)

	r.Collect(context.Background())

	status := r.Status()
	if !status.Checked || !status.Supported || status.Err != "" || !status.UpdatedAt.Equal(t0) {
		t.Fatalf("status = %+v", status)
	}

	// Three pages of 1,000 catch up with 2,500 records.
	if g.asked != 3 || storedRequests(t, s) != 2500 {
		t.Errorf("asked %d times, stored %d", g.asked, storedRequests(t, s))
	}

	g.add(3, t0)
	now = t0.Add(5 * time.Second)
	r.Collect(context.Background())

	if cursor, _ := s.RequestCursor(context.Background()); cursor != (requests.Cursor{BootID: "boot-1", Seq: 2503}) {
		t.Errorf("cursor = %+v", cursor)
	}

	if got := storedRequests(t, s); got != 2503 {
		t.Errorf("stored %d, want 2503", got)
	}
}

func TestReaderCountsWhatTheGatewayDropped(t *testing.T) {
	t.Parallel()

	now := t0
	g := newGateway(5)
	g.add(3, t0)
	r, s := newReader(t, g, &now)
	r.Collect(context.Background())

	// Eight more into a ring of five: three of them are gone unread.
	g.add(8, t0.Add(time.Minute))
	r.Collect(context.Background())

	if status := r.Status(); status.Missed != 3 {
		t.Errorf("missed %d, want 3", status.Missed)
	}

	if got := storedRequests(t, s); got != 8 {
		t.Errorf("stored %d, want 8", got)
	}
}

func TestReaderStartsOverAfterARestart(t *testing.T) {
	t.Parallel()

	now := t0
	g := newGateway(100)
	g.add(20, t0)
	r, s := newReader(t, g, &now)
	r.Collect(context.Background())

	// The new boot numbers from 1 again; its first 20 must not be skipped
	// for sharing numbers with the old boot's.
	g.restart("boot-2")
	g.add(25, t0.Add(time.Hour))
	r.Collect(context.Background())

	if got := storedRequests(t, s); got != 45 {
		t.Errorf("stored %d, want 45", got)
	}

	if cursor, _ := s.RequestCursor(context.Background()); cursor != (requests.Cursor{BootID: "boot-2", Seq: 25}) {
		t.Errorf("cursor = %+v", cursor)
	}

	if status := r.Status(); status.Missed != 0 {
		t.Errorf("missed %d, want 0", status.Missed)
	}
}

func TestReaderOnAStockGateway(t *testing.T) {
	t.Parallel()

	now := t0
	g := newGateway(10)
	g.fail(fmt.Errorf("%w: GET /v1/usage/requests: HTTP 404", requests.ErrUnsupported))
	r, _ := newReader(t, g, &now)

	r.Collect(context.Background())

	if status := r.Status(); !status.Checked || status.Supported || status.Err != "" {
		t.Fatalf("status = %+v, want checked and unsupported, with no error", status)
	}

	// It is not asked again until the recheck is due.
	now = t0.Add(5 * time.Minute)
	r.Collect(context.Background())

	if g.asked != 1 {
		t.Errorf("asked %d times within the recheck, want 1", g.asked)
	}

	// Upgraded since: the next recheck finds the log.
	g.fail(nil)
	g.add(2, t0)
	now = t0.Add(11 * time.Minute)
	r.Collect(context.Background())

	if status := r.Status(); !status.Supported || g.asked != 2 {
		t.Errorf("after the upgrade: status %+v, asked %d", status, g.asked)
	}
}

func TestReaderKeepsWhatItHadWhenAReadFails(t *testing.T) {
	t.Parallel()

	now := t0
	g := newGateway(10)
	g.add(2, t0)
	r, s := newReader(t, g, &now)
	r.Collect(context.Background())

	g.fail(errors.New("connection refused"))

	now = t0.Add(5 * time.Second)
	r.Collect(context.Background())

	status := r.Status()
	if !status.Supported || status.Err != "connection refused" || !status.UpdatedAt.Equal(t0) {
		t.Errorf("status = %+v, want supported, failing, last read at t0", status)
	}

	// The next read picks up from the stored cursor.
	g.fail(nil)
	g.add(1, t0.Add(time.Minute))

	now = t0.Add(10 * time.Second)
	r.Collect(context.Background())

	if got := storedRequests(t, s); got != 3 || r.Status().Err != "" {
		t.Errorf("stored %d, status %+v", got, r.Status())
	}
}

func TestReaderPrunes(t *testing.T) {
	t.Parallel()

	now := t0
	g := newGateway(10)
	g.add(1, t0.Add(-48*time.Hour))
	g.add(1, t0)
	r, s := newReader(t, g, &now)

	r.Collect(context.Background())

	// The store keeps a day: the request from two days ago is pruned.
	if got := storedRequests(t, s); got != 1 {
		t.Errorf("stored %d after pruning, want 1", got)
	}
}

// Once the gateway has served its log, a 404 is something in front of it
// answering while it restarts: an error, not a gateway without the log.
func TestReaderKeepsThreadsOnALater404(t *testing.T) {
	t.Parallel()

	now := t0
	g := newGateway(10)
	g.add(1, t0)
	r, _ := newReader(t, g, &now)
	r.Collect(context.Background())

	g.fail(fmt.Errorf("%w: GET /v1/usage/requests: HTTP 404", requests.ErrUnsupported))

	now = t0.Add(5 * time.Second)
	r.Collect(context.Background())

	if status := r.Status(); !status.Supported || status.Err == "" || !status.UpdatedAt.Equal(t0) {
		t.Errorf("status = %+v, want still supported, failing", status)
	}

	// And it is asked again at once, not after the recheck.
	now = t0.Add(10 * time.Second)
	r.Collect(context.Background())

	if g.asked != 3 {
		t.Errorf("asked %d times, want 3", g.asked)
	}
}

// What a gateway dropped before oh-my-usage first read its log was never
// there to miss.
func TestReaderMissesNothingOnItsFirstRead(t *testing.T) {
	t.Parallel()

	now := t0
	g := newGateway(5)
	g.add(25, t0)
	r, s := newReader(t, g, &now)
	r.Collect(context.Background())

	if status := r.Status(); status.Missed != 0 {
		t.Errorf("missed %d on the first read, want 0", status.Missed)
	}

	if got := storedRequests(t, s); got != 5 {
		t.Errorf("stored %d, want 5", got)
	}
}
