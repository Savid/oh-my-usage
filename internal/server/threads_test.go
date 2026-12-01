package server

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/savid/oh-my-usage/api/rest"
	"github.com/savid/oh-my-usage/internal/requestlog"
)

func getThreads(t *testing.T, srv *testServer, query string) (rest.ThreadList, string) {
	t.Helper()

	rec := get(t, srv.Handler(), http.MethodGet, "/api/v1/threads"+query)
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rec.Code, rec.Body)
	}

	var out rest.ThreadList
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}

	return out, rec.Body.String()
}

func TestListThreads(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	got, body := getThreads(t, srv, "")

	if !got.Available || got.Error.Set || got.MissedRequests != 4 || len(got.Threads) != 1 {
		t.Fatalf("list = %+v", got)
	}

	// Seven days back by default; testNow is in a local zone, the API answers in UTC.
	if want := testNow.Add(-defaultHistory); !srv.threads.since.Equal(want) {
		t.Errorf("since = %s, want %s", srv.threads.since, want)
	}

	for _, want := range []string{
		`"updatedAt":"2026-09-26T11:59:55Z"`, `"firstAt":"2026-09-26T11:50:00Z"`, `"lastAt":"2026-09-26T11:52:00Z"`,
		`"source":"amp"`, `"threadId":"T-01a22ffc-571c-7628-8229-fd8109e1a25f"`, `"newSessions":2`,
		`"models":["claude-opus-5"]`, `"cacheWriteTokens":480000`, `"costUsd":3.5`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("body lacks %s: %s", want, body)
		}
	}

	since := testNow.Add(-time.Hour).UTC()
	if getThreads(t, srv, "?since="+since.Format(time.RFC3339)); !srv.threads.since.Equal(since) {
		t.Errorf("since = %s, want %s", srv.threads.since, since)
	}
}

func TestListThreadsWithoutTheLog(t *testing.T) {
	t.Parallel()

	cases := []struct {
		name          string
		status        requestlog.Status
		wantAvailable bool
		wantError     string
		wantThreads   int
	}{
		{"a stock gateway", requestlog.Status{Checked: true}, false, "", 0},
		// Not reached yet: what was stored before still shows, with why.
		{"an unreachable gateway", requestlog.Status{Err: "connection refused"}, true, "connection refused", 1},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			srv := newTestServer(t)
			srv.requestLog.set(tc.status)

			got, body := getThreads(t, srv, "")
			if got.Available != tc.wantAvailable || got.Error.Or("") != tc.wantError || len(got.Threads) != tc.wantThreads {
				t.Errorf("list = %+v", got)
			}

			if got.UpdatedAt.Set || !strings.Contains(body, `"threads":[`) {
				t.Errorf("body = %s", body)
			}
		})
	}
}

func TestGetThread(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	rec := get(t, srv.Handler(), http.MethodGet, "/api/v1/threads/amp/"+ampThread.ID)

	if rec.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rec.Code, rec.Body)
	}

	var got rest.Thread
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}

	if got.Summary.ThreadId != ampThread.ID || len(got.Requests) != 2 {
		t.Fatalf("thread = %+v", got)
	}

	first, restart := got.Requests[0], got.Requests[1]
	if first.Session.Found != "history" || first.Session.Appended != 2 || first.CredentialId.Or(0) != 11 ||
		first.Usage.CacheReadTokens != 470000 {
		t.Errorf("first request = %+v", first)
	}

	if restart.Session.Found != "new" || restart.CredentialId.Set || restart.Usage.CacheWriteTokens != 478000 {
		t.Errorf("restart = %+v", restart)
	}

	if body := rec.Body.String(); !strings.Contains(body, `"startedAt":"2026-09-26T11:51:00Z"`) {
		t.Errorf("times not in UTC: %s", body)
	}
}

func TestGetThreadErrors(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)

	cases := []struct {
		path string
		want int
	}{
		{"/api/v1/threads/amp/T-unknown", http.StatusNotFound},
		{"/api/v1/threads/Amp!/T-1", http.StatusBadRequest},
		{"/api/v1/threads/amp/" + strings.Repeat("x", 129), http.StatusBadRequest},
	}

	for _, tc := range cases {
		rec := get(t, srv.Handler(), http.MethodGet, tc.path)
		if rec.Code != tc.want || rec.Header().Get("Content-Type") != "application/problem+json" {
			t.Errorf("%s: status %d (%s), want %d", tc.path, rec.Code, rec.Header().Get("Content-Type"), tc.want)
		}
	}

	srv.threads.err = errors.New("disk on fire")

	if rec := get(t, srv.Handler(), http.MethodGet, "/api/v1/threads"); rec.Code != http.StatusInternalServerError {
		t.Errorf("a failing store: status %d", rec.Code)
	}
}
