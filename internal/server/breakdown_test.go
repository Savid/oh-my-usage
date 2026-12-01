package server

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/savid/oh-my-usage/api/rest"
	"github.com/savid/oh-my-usage/internal/requestlog"
	"github.com/savid/oh-my-usage/internal/store"
)

func getBreakdown(t *testing.T, srv *testServer, query string) rest.Breakdown {
	t.Helper()

	rec := get(t, srv.Handler(), http.MethodGet, "/api/v1/breakdown"+query)
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rec.Code, rec.Body)
	}

	var out rest.Breakdown
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}

	return out
}

func TestGetBreakdownBySession(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	got := getBreakdown(t, srv, "?by=session&range=hour")

	// The last hour by minute, the newest minute still filling; testNow is on the hour.
	wantStart := testNow.UTC().Add(-59 * time.Minute)
	if !got.Available || got.Steps != 60 || got.StepSeconds != 60 || !got.Start.Equal(wantStart) {
		t.Fatalf("breakdown = %+v", got)
	}

	if srv.threads.cellsBy != store.BySession || srv.threads.cellsStep != time.Minute || !srv.threads.cellsStart.Equal(wantStart) {
		t.Errorf("asked the store for %+v", srv.threads)
	}

	if len(got.Groups) != 3 || len(got.Rows) != 3 {
		t.Fatalf("groups %d, rows %d", len(got.Groups), len(got.Rows))
	}

	first := got.Groups[0]
	if first.Other || first.Key.SessionId.Or("") != ampThread.ID || first.Key.Source.Or("") != "amp" ||
		first.Counts.CostUsd != 1.5 || len(first.Series.CostUsd) != 60 || first.Series.Requests[59] != 2 {
		t.Errorf("first group = %+v", first)
	}

	// Requests that named no session are a group with no key.
	if none := got.Groups[2]; none.Key.SessionId.Set || none.Key.Source.Set || none.Counts.Requests != 1 {
		t.Errorf("unnamed group = %+v", none)
	}
}

func TestGetBreakdownByClient(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	got := getBreakdown(t, srv, "?by=client&range=week")

	if got.Steps != 168 || got.StepSeconds != 3600 || srv.threads.cellsBy != store.ByClient {
		t.Fatalf("breakdown = %+v", got)
	}

	key := got.Rows[0].Key
	if key.InstallId.Or("") != "key:amp" || key.App.Or("") != "amp" || key.Hostname.Or("") != "omp-key-proxy" {
		t.Errorf("client = %+v", key)
	}
}

func TestGetBreakdownRanges(t *testing.T) {
	t.Parallel()

	for query, want := range map[string]struct{ steps, step int }{
		"?by=session&range=live": {120, 5},
		"?by=session&range=day":  {96, 900},
	} {
		got := getBreakdown(t, newTestServer(t), query)
		if got.Steps != want.steps || got.StepSeconds != want.step {
			t.Errorf("%s: %d steps of %ds", query, got.Steps, got.StepSeconds)
		}
	}

	if rec := get(t, newTestServer(t).Handler(), http.MethodGet, "/api/v1/breakdown?by=model&range=live"); rec.Code != http.StatusBadRequest {
		t.Errorf("unknown grouping: status %d", rec.Code)
	}
}

func TestGetBreakdownOnAStockGateway(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	srv.requestLog.set(requestlog.Status{Checked: true})

	got := getBreakdown(t, srv, "?by=session&range=live")
	if got.Available || len(got.Groups) != 0 || len(got.Rows) != 0 || got.Steps != 120 {
		t.Errorf("breakdown = %+v", got)
	}
}

func TestGetBreakdownSpan(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)

	rec := get(t, srv.Handler(), http.MethodGet,
		"/api/v1/breakdown/span?by=session&from=2026-01-01T00:00:00Z&to=2026-01-01T00:00:30Z")
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rec.Code, rec.Body)
	}

	var got rest.BreakdownSpan
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}

	// The whole span is one step, every group in it listed, costliest first.
	from := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	if srv.threads.cellsSteps != 1 || srv.threads.cellsStep != 30*time.Second || !srv.threads.cellsStart.Equal(from) {
		t.Errorf("asked the store for %+v", srv.threads)
	}

	// The fake's second session ended a step before, outside it.
	if !got.Available || !got.From.Equal(from) || len(got.Rows) != 2 {
		t.Fatalf("span = %+v", got)
	}

	if first := got.Rows[0]; first.Key.SessionId.Or("") != ampThread.ID || first.Counts.CostUsd != 1.5 {
		t.Errorf("first row = %+v", first)
	}
}

func TestGetBreakdownSpanRefusesABadStretch(t *testing.T) {
	t.Parallel()

	h := newTestServer(t).Handler()

	for _, query := range []string{
		"?by=session&from=2026-01-01T00:00:30Z&to=2026-01-01T00:00:00Z",
		"?by=session&from=2026-01-01T00:00:00Z&to=2026-01-01T00:00:00Z",
		"?by=session&from=2026-01-01T00:00:00Z&to=2026-01-10T00:00:00Z",
	} {
		if rec := get(t, h, http.MethodGet, "/api/v1/breakdown/span"+query); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: status %d", query, rec.Code)
		}
	}
}

func TestGetBreakdownSpanOnAStockGateway(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	srv.requestLog.set(requestlog.Status{Checked: true})

	rec := get(t, srv.Handler(), http.MethodGet,
		"/api/v1/breakdown/span?by=client&from=2026-01-01T00:00:00Z&to=2026-01-01T00:00:30Z")

	var got rest.BreakdownSpan
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}

	if got.Available || len(got.Rows) != 0 {
		t.Errorf("span = %+v", got)
	}
}

func TestBreakdownAndSessionsKeepToAnAccount(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	h := srv.Handler()

	// The seat's broker credential is 1: only the requests it answered are read.
	getBreakdown(t, srv, "?by=session&range=hour&accountId="+seatID)
	if srv.threads.credential != 1 {
		t.Errorf("breakdown kept to credential %d", srv.threads.credential)
	}

	if rec := get(t, h, http.MethodGet, "/api/v1/sessions?accountId="+seatID); rec.Code != http.StatusOK || srv.threads.credential != 1 {
		t.Errorf("sessions: status %d, credential %d", rec.Code, srv.threads.credential)
	}

	// An account without a broker credential answered nothing.
	getBreakdown(t, srv, "?by=session&range=hour&accountId="+strayID)
	if srv.threads.credential != noCredential {
		t.Errorf("stray account kept to credential %d", srv.threads.credential)
	}

	// Without one named, every request; with one not known, a 404.
	getBreakdown(t, srv, "?by=session&range=hour")
	if srv.threads.credential != 0 {
		t.Errorf("no account kept to credential %d", srv.threads.credential)
	}

	for _, path := range []string{
		"/api/v1/breakdown?by=session&range=hour&accountId=00000000000000ff",
		"/api/v1/breakdown/span?by=session&from=2026-01-01T00:00:00Z&to=2026-01-01T00:00:30Z&accountId=00000000000000ff",
		"/api/v1/sessions?accountId=00000000000000ff",
	} {
		if rec := get(t, h, http.MethodGet, path); rec.Code != http.StatusNotFound {
			t.Errorf("%s: status %d", path, rec.Code)
		}
	}
}

func TestGetBreakdownDrawsAsManyAsAsked(t *testing.T) {
	t.Parallel()

	// Three sessions: drawing one on its own adds the other two up as Other.
	got := getBreakdown(t, newTestServer(t), "?by=session&range=hour&top=1")
	if len(got.Groups) != 2 || got.Groups[0].Other || !got.Groups[1].Other || len(got.Rows) != 3 {
		t.Errorf("breakdown = %d groups, %d rows", len(got.Groups), len(got.Rows))
	}

	if rec := get(t, newTestServer(t).Handler(), http.MethodGet, "/api/v1/breakdown?by=session&range=hour&top=65"); rec.Code != http.StatusBadRequest {
		t.Errorf("top past 64: status %d", rec.Code)
	}
}
