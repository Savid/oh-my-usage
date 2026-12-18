package store_test

import (
	"context"
	"fmt"
	"path/filepath"
	"reflect"
	"strings"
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

	// The thread began two days ago, before the window asked for.
	old := chat("r0", ampThread, t0.Add(-48*time.Hour), requests.SessionNew, 9000)
	// Its first request in the window found nothing although r0 is stored: a restart.
	first := chat("r1", ampThread, t0, requests.SessionNew, 500)
	next := chat("r2", ampThread, t0.Add(time.Minute), requests.SessionByHistory, 20)
	// The first request to another model starts that model's state: no restart.
	haiku := chat("r3", ampThread, t0.Add(2*time.Minute), requests.SessionNew, 400000)
	haiku.Model = "claude-haiku-5-5"
	code := chat("r4", codeThread, t0.Add(30*time.Second), requests.SessionByClientKey, 0)
	loose := chat("r5", requests.Thread{}, t0.Add(3*time.Minute), requests.SessionNew, 0)

	batch := []requests.Request{old, first, next, haiku, code, loose}
	if err := s.AddRequests(ctx, batch, requests.Cursor{BootID: "a", Seq: 6}); err != nil {
		t.Fatal(err)
	}

	threads, err := s.Threads(ctx, t0.Add(-time.Hour), 10, 0)
	if err != nil {
		t.Fatal(err)
	}

	want := []store.ThreadSummary{
		{
			Thread: ampThread, App: "amp", Hostname: "proxy", Models: []string{"claude-haiku-5-5", "claude-opus-5"},
			FirstAt: t0, LastAt: t0.Add(2*time.Minute + time.Second), Requests: 3,
			Tokens:  requests.Tokens{Input: 3, Output: 30, CacheRead: 300, CacheWrite: 400520},
			CostUSD: 1.5, Restarts: 1, PeakContext: 400101,
		},
		{
			Thread: codeThread, App: "amp", Hostname: "proxy", Models: []string{"claude-opus-5"},
			FirstAt: t0.Add(30 * time.Second), LastAt: t0.Add(31 * time.Second), Requests: 1,
			Tokens:  requests.Tokens{Input: 1, Output: 10, CacheRead: 100},
			CostUSD: 0.5, PeakContext: 101,
		},
	}

	if !reflect.DeepEqual(threads, want) {
		t.Errorf("Threads() =\n%+v\nwant\n%+v", threads, want)
	}

	if limited, limitErr := s.Threads(ctx, t0.Add(-time.Hour), 1, 0); limitErr != nil || len(limited) != 1 ||
		limited[0].Thread != ampThread {
		t.Errorf("Threads(limit 1) = %+v, %v", limited, limitErr)
	}

	summary, list, found, err := s.Thread(ctx, ampThread, 3)
	if err != nil || !found {
		t.Fatalf("Thread() found %t, %v", found, err)
	}

	// The thread itself counts every stored request; the list is the newest three, oldest first.
	if summary.Requests != 4 || summary.Restarts != 1 || !summary.FirstAt.Equal(old.StartedAt) {
		t.Errorf("summary = %+v", summary)
	}

	wantList := []store.ThreadRequest{{Request: first, Restart: true}, {Request: next}, {Request: haiku}}
	if !reflect.DeepEqual(list, wantList) {
		t.Errorf("Thread() list =\n%+v\nwant\n%+v", list, wantList)
	}

	if _, _, found, err = s.Thread(ctx, requests.Thread{Source: "amp", ID: "T-none"}, 10); err != nil || found {
		t.Errorf("an unknown thread: found %t, %v", found, err)
	}

	// A request without a thread is no thread, whatever is asked for.
	if _, _, found, err = s.Thread(ctx, requests.Thread{}, 10); err != nil || found {
		t.Errorf("the empty thread: found %t, %v", found, err)
	}
}

// A model name with a comma in it stays one model.
func TestThreadModelsKeepCommas(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	s := open(t, filepath.Join(t.TempDir(), "usage.db"))

	odd := chat("r1", ampThread, t0, requests.SessionNew, 0)
	odd.Model = "vendor/model,v2"

	if err := s.AddRequests(ctx, []requests.Request{odd}, requests.Cursor{BootID: "a", Seq: 1}); err != nil {
		t.Fatal(err)
	}

	summary, _, _, err := s.Thread(ctx, ampThread, 10)
	if err != nil || !reflect.DeepEqual(summary.Models, []string{"vendor/model,v2"}) {
		t.Errorf("models = %q, %v", summary.Models, err)
	}
}

// The thread queries read through the indexes, not the whole table: the
// detail page and the panel refetch every few seconds on one connection.
func TestThreadQueriesUseIndexes(t *testing.T) {
	t.Parallel()

	plans, err := store.ExplainThreadQueries(context.Background(), open(t, filepath.Join(t.TempDir(), "usage.db")))
	if err != nil {
		t.Fatal(err)
	}

	// A SCAN of requests, even through an index, reads every row it holds.
	for name, plan := range plans {
		for step := range strings.SplitSeq(plan, "\n") {
			if strings.HasPrefix(step, "SCAN requests") {
				t.Errorf("%s reads all of requests (%s):\n%s", name, step, plan)
			}
		}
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

func TestRequestCells(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	s := open(t, filepath.Join(t.TempDir(), "usage.db"))

	first := chat("r1", ampThread, t0, requests.SessionNew, 0)
	second := chat("r2", ampThread, t0.Add(30*time.Second), requests.SessionByHistory, 0)
	code := chat("r3", codeThread, t0.Add(90*time.Second), requests.SessionByClientKey, 0)
	code.InstallID, code.App, code.Hostname = "install-2", "claude-code", "laptop"
	loose := chat("r4", requests.Thread{}, t0.Add(10*time.Second), requests.SessionNew, 0)
	late := chat("r5", ampThread, t0.Add(10*time.Minute), requests.SessionByHistory, 0)

	batch := []requests.Request{first, second, code, loose, late}
	if err := s.AddRequests(ctx, batch, requests.Cursor{BootID: "a", Seq: 5}); err != nil {
		t.Fatal(err)
	}

	// Two steps of a minute from t0: r1, r2 and r4 end in the first, r3 in the second, r5 after.
	cells, err := s.RequestCells(ctx, store.BySession, t0, time.Minute, 2, 0)
	if err != nil {
		t.Fatal(err)
	}

	got := map[string]int64{}
	for _, c := range cells {
		got[fmt.Sprintf("%d %s/%s", c.Index, c.Key.Source, c.Key.ID)] = c.Requests
	}

	want := map[string]int64{"0 amp/T-1": 2, "0 /": 1, "1 claude-code/s-1": 1}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("by session = %v, want %v", got, want)
	}

	cells, err = s.RequestCells(ctx, store.ByClient, t0, time.Minute, 2, 0)
	if err != nil {
		t.Fatal(err)
	}

	clients := map[string]string{}
	for _, c := range cells {
		clients[fmt.Sprintf("%d %s/%s", c.Index, c.Key.Source, c.Key.ID)] = fmt.Sprintf("%s %d %.1f", c.Hostname, c.Requests, c.CostUSD)
	}

	wantClients := map[string]string{"0 key:amp/amp": "proxy 3 1.5", "1 install-2/claude-code": "laptop 1 0.5"}
	if !reflect.DeepEqual(clients, wantClients) {
		t.Errorf("by client = %v, want %v", clients, wantClients)
	}
}

func TestQueriesKeepToOneCredential(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	s := open(t, filepath.Join(t.TempDir(), "usage.db"))

	first := chat("r1", ampThread, t0, requests.SessionNew, 0)
	first.CredentialID = 7
	second := chat("r2", ampThread, t0.Add(30*time.Second), requests.SessionByHistory, 0)
	second.CredentialID = 9
	code := chat("r3", codeThread, t0.Add(40*time.Second), requests.SessionByClientKey, 0)
	code.CredentialID = 9

	if err := s.AddRequests(ctx, []requests.Request{first, second, code}, requests.Cursor{BootID: "a", Seq: 3}); err != nil {
		t.Fatal(err)
	}

	// Credential 7 answered only the Amp thread's first request.
	cells, err := s.RequestCells(ctx, store.BySession, t0, time.Minute, 1, 7)
	if err != nil {
		t.Fatal(err)
	}

	if len(cells) != 1 || cells[0].Key.ID != ampThread.ID || cells[0].Requests != 1 {
		t.Errorf("cells for credential 7 = %+v", cells)
	}

	threads, err := s.Threads(ctx, t0.Add(-time.Hour), 10, 9)
	if err != nil {
		t.Fatal(err)
	}

	got := map[string]int64{}
	for _, thread := range threads {
		got[thread.ID] = thread.Requests
	}

	if want := map[string]int64{ampThread.ID: 1, codeThread.ID: 1}; !reflect.DeepEqual(got, want) {
		t.Errorf("threads for credential 9 = %v, want %v", got, want)
	}

	// Any credential, when zero.
	if all, allErr := s.Threads(ctx, t0.Add(-time.Hour), 10, 0); allErr != nil || len(all) != 2 || all[1].Requests+all[0].Requests != 3 {
		t.Errorf("all threads = %+v, %v", all, allErr)
	}
}

func TestYearByFinishTime(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	s := open(t, filepath.Join(t.TempDir(), "history.db"))
	zone := time.FixedZone("Brisbane", 10*3600)
	start := time.Date(2024, 1, 1, 0, 0, 0, 0, zone).UTC()
	end := start.AddDate(1, 0, 0)
	batch := []requests.Request{
		chat("before", ampThread, start.Add(-2*time.Second), requests.SessionNew, 900),
		chat("first", ampThread, start.Add(-time.Second), requests.SessionNew, 50),
		chat("second", ampThread, start.Add(5*time.Hour), requests.SessionNew, 0),
		chat("unnamed", requests.Thread{}, start, requests.SessionNew, 0),
		chat("last", codeThread, end.Add(-2*time.Second), requests.SessionNew, 0),
		chat("after", codeThread, end.Add(-time.Second), requests.SessionNew, 1000),
	}
	if err := s.AddRequests(ctx, batch, requests.Cursor{}); err != nil {
		t.Fatal(err)
	}
	r, err := s.Year(ctx, 2024, zone)
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Days) != 366 || r.Days[0] != 3 || r.Days[365] != 1 || r.Hours[0] != 2 || r.Hours[5] != 1 || r.Hours[23] != 1 || r.Sessions != 2 || r.Longest != 2 || r.ToolCalls != 4 || r.PeakContext != 151 || r.Counts.Requests != 4 || r.Counts.CostUSD != 2 || r.Models["claude-opus-5"] != r.Counts || r.Providers["anthropic"] != r.Counts || r.Clients["key:amp"] != r.Counts {
		t.Fatalf("year = %+v", r)
	}
}
