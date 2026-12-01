package store_test

import (
	"context"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"github.com/savid/oh-my-usage/internal/store"
	"github.com/savid/oh-my-usage/pkg/requests"
)

var (
	ampThread  = requests.Thread{Source: "amp", ID: "T-1"}
	codeThread = requests.Thread{Source: "claude-code", ID: "s-1"}
)

// chat is a request of thread that started at start and took a second.
func chat(id string, thread requests.Thread, start time.Time, found requests.SessionFound, cacheWrite int64) requests.Request {
	return requests.Request{
		RequestID: id, StartedAt: start, FinishedAt: start.Add(time.Second), Format: "anthropic-messages",
		Stream: true, InstallID: "key:amp", Hostname: "proxy", App: "amp", RequestedModel: "claude-opus-5",
		Provider: "anthropic", Model: "claude-opus-5", CredentialID: 11, StopReason: "toolUse",
		Tokens:  requests.Tokens{Input: 1, Output: 10, CacheRead: 100, CacheWrite: cacheWrite},
		CostUSD: 0.5, SessionID: "session-" + id, SessionFound: found, Thread: thread,
	}
}

func TestRequestCursor(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	s := open(t, filepath.Join(t.TempDir(), "usage.db"))

	if cursor, err := s.RequestCursor(ctx); err != nil || cursor != (requests.Cursor{}) {
		t.Fatalf("cursor before the first read = %+v, %v", cursor, err)
	}

	first := chat("r1", ampThread, t0, requests.SessionNew, 500)
	if err := s.AddRequests(ctx, []requests.Request{first}, requests.Cursor{BootID: "a", Seq: 1}); err != nil {
		t.Fatal(err)
	}

	// Read again (after a restart, say): stored once, and the cursor moves.
	if err := s.AddRequests(ctx, []requests.Request{first}, requests.Cursor{BootID: "b", Seq: 1}); err != nil {
		t.Fatal(err)
	}

	if cursor, err := s.RequestCursor(ctx); err != nil || cursor != (requests.Cursor{BootID: "b", Seq: 1}) {
		t.Errorf("cursor = %+v, %v", cursor, err)
	}

	if _, list, _, err := s.Thread(ctx, ampThread, 10); err != nil || len(list) != 1 {
		t.Errorf("thread requests = %d, %v; want 1", len(list), err)
	}
}

func TestThreads(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	s := open(t, filepath.Join(t.TempDir(), "usage.db"))

	old := chat("r0", ampThread, t0.Add(-48*time.Hour), requests.SessionNew, 9000)
	first := chat("r1", ampThread, t0, requests.SessionNew, 500)
	next := chat("r2", ampThread, t0.Add(time.Minute), requests.SessionByHistory, 20)
	restart := chat("r3", ampThread, t0.Add(2*time.Minute), requests.SessionNew, 400000)
	restart.Model = "claude-haiku-5-5"
	code := chat("r4", codeThread, t0.Add(30*time.Second), requests.SessionByClientKey, 0)
	loose := chat("r5", requests.Thread{}, t0.Add(3*time.Minute), requests.SessionNew, 0)

	batch := []requests.Request{old, first, next, restart, code, loose}
	if err := s.AddRequests(ctx, batch, requests.Cursor{BootID: "a", Seq: 6}); err != nil {
		t.Fatal(err)
	}

	threads, err := s.Threads(ctx, t0.Add(-time.Hour), 10)
	if err != nil {
		t.Fatal(err)
	}

	want := []store.ThreadSummary{
		{
			Thread: ampThread, App: "amp", Hostname: "proxy", Models: []string{"claude-haiku-5-5", "claude-opus-5"},
			FirstAt: t0, LastAt: t0.Add(2*time.Minute + time.Second), Requests: 3,
			Tokens:  requests.Tokens{Input: 3, Output: 30, CacheRead: 300, CacheWrite: 400520},
			CostUSD: 1.5, NewSessions: 2,
		},
		{
			Thread: codeThread, App: "amp", Hostname: "proxy", Models: []string{"claude-opus-5"},
			FirstAt: t0.Add(30 * time.Second), LastAt: t0.Add(31 * time.Second), Requests: 1,
			Tokens:  requests.Tokens{Input: 1, Output: 10, CacheRead: 100},
			CostUSD: 0.5,
		},
	}

	if !reflect.DeepEqual(threads, want) {
		t.Errorf("Threads() =\n%+v\nwant\n%+v", threads, want)
	}

	if limited, limitErr := s.Threads(ctx, t0.Add(-time.Hour), 1); limitErr != nil || len(limited) != 1 ||
		limited[0].Thread != ampThread {
		t.Errorf("Threads(limit 1) = %+v, %v", limited, limitErr)
	}

	summary, list, found, err := s.Thread(ctx, ampThread, 2)
	if err != nil || !found {
		t.Fatalf("Thread() found %t, %v", found, err)
	}

	// The thread itself counts every request, the old one too; the list is the newest two, oldest first.
	if summary.Requests != 4 || summary.NewSessions != 3 || !summary.FirstAt.Equal(old.StartedAt) {
		t.Errorf("summary = %+v", summary)
	}

	if !reflect.DeepEqual(list, []requests.Request{next, restart}) {
		t.Errorf("Thread() list =\n%+v\nwant\n%+v", list, []requests.Request{next, restart})
	}

	if _, _, found, err = s.Thread(ctx, requests.Thread{Source: "amp", ID: "T-none"}, 10); err != nil || found {
		t.Errorf("an unknown thread: found %t, %v", found, err)
	}

	// A request without a thread is no thread, whatever is asked for.
	if _, _, found, err = s.Thread(ctx, requests.Thread{}, 10); err != nil || found {
		t.Errorf("the empty thread: found %t, %v", found, err)
	}
}

func TestPruneRequests(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	s := open(t, filepath.Join(t.TempDir(), "usage.db"))

	batch := []requests.Request{
		chat("r1", ampThread, t0.Add(-2*time.Hour), requests.SessionNew, 0),
		chat("r2", ampThread, t0, requests.SessionByHistory, 0),
	}
	if err := s.AddRequests(ctx, batch, requests.Cursor{BootID: "a", Seq: 2}); err != nil {
		t.Fatal(err)
	}

	if n, err := s.PruneRequests(ctx, t0.Add(-time.Hour)); err != nil || n != 1 {
		t.Errorf("PruneRequests() = %d, %v; want 1", n, err)
	}

	if summary, _, _, err := s.Thread(ctx, ampThread, 10); err != nil || summary.Requests != 1 {
		t.Errorf("after pruning: %+v, %v", summary, err)
	}
}
