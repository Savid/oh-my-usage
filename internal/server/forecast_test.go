package server

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/savid/oh-my-usage/api/rest"
	"github.com/savid/oh-my-usage/internal/store"
)

// climbing is a day of the seat's week at a point an hour, ending where it
// stands now (76%).
func climbing() []store.Sample {
	var samples []store.Sample

	for at := testNow.Add(-24 * time.Hour); at.Before(testNow); at = at.Add(15 * time.Minute) {
		samples = append(samples, store.Sample{
			AccountID: seatID, LimitID: "anthropic:7d", At: at, Provider: "anthropic", Label: "Claude 7 Day",
			UsedFraction: 0.76 - 0.01*testNow.Sub(at).Hours(), Status: "ok",
		})
	}

	return samples
}

func listForecasts(t *testing.T, srv *testServer) (rest.ForecastList, string) {
	t.Helper()

	rec := get(t, srv.Handler(), http.MethodGet, "/api/v1/forecasts")
	if rec.Code != http.StatusOK {
		t.Fatalf("= %d %s", rec.Code, rec.Body.String())
	}

	var list rest.ForecastList
	if err := list.UnmarshalJSON(rec.Body.Bytes()); err != nil {
		t.Fatal(err)
	}

	return list, rec.Body.String()
}

func TestListForecasts(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	srv.history.samples = climbing()

	list, body := listForecasts(t, srv)

	// Four weeks of samples were read.
	if !srv.history.since.Equal(testNow.Add(-28 * 24 * time.Hour)) {
		t.Errorf("read from %v", srv.history.since)
	}

	// The week has a share and a day of history; the session reports none.
	if len(list.Forecasts) != 1 {
		t.Fatalf("forecasts = %+v", list.Forecasts)
	}

	week := list.Forecasts[0]
	if week.AccountId != seatID || week.LimitId != "anthropic:7d" || week.Basis.Kind != rest.ForecastBasisKindDaily {
		t.Errorf("forecast = %+v", week)
	}

	first, last := week.Points[0], week.Points[len(week.Points)-1]
	if first.P50 != 0.76 || !first.At.Equal(testNow) {
		t.Errorf("starts %+v", first)
	}

	// A point an hour for 21 hours, to the reset, short of the limit.
	if !last.At.Equal(testNow.Add(21*time.Hour)) || last.P50 < 0.9 || last.P50 >= 1 || week.RunOutAt.Set {
		t.Errorf("ends %+v, runs out %v", last, week.RunOutAt)
	}

	if !(last.P10 <= last.P50 && last.P50 <= last.P90) {
		t.Errorf("band %+v out of order", last)
	}

	if !strings.Contains(body, `"at":"2026-09-26T12:00:00Z"`) {
		t.Errorf("times are not in UTC: %s", body[:min(len(body), 300)])
	}

	if len(list.Pools) != 1 {
		t.Fatalf("pools = %+v", list.Pools)
	}

	pool := list.Pools[0]
	if pool.Provider != "anthropic" || pool.LimitId != "anthropic:7d" || pool.Seats != 1 || pool.HorizonSeconds != 7*24*3600 {
		t.Errorf("pool = %+v", pool)
	}

	if !(pool.Wasted.P10 <= pool.Wasted.P50 && pool.Wasted.P50 <= pool.Wasted.P90) {
		t.Errorf("waste %+v out of order", pool.Wasted)
	}
}

func TestListForecastsHoldsAPausedAccount(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	srv.history.samples = climbing()
	srv.monitor.state.Accounts[0].Paused = true

	list, _ := listForecasts(t, srv)

	for _, p := range list.Forecasts[0].Points {
		if p.P50 != 0.76 || p.P90 != 0.76 {
			t.Fatalf("paused point %+v, want level at 0.76", p)
		}
	}
}

func TestListForecastsLeavesOutOldUsage(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	srv.history.samples = climbing()
	srv.monitor.state.Accounts[0].FetchedAt = testNow.Add(-time.Hour)

	if list, _ := listForecasts(t, srv); len(list.Forecasts) != 0 || len(list.Pools) != 0 {
		t.Errorf("old usage forecast: %+v", list)
	}
}

func TestListForecastsWithTooLittleHistory(t *testing.T) {
	t.Parallel()

	// The default fakes hold an hour of the week: too little to project.
	if list, body := listForecasts(t, newTestServer(t)); len(list.Forecasts) != 0 || len(list.Pools) != 0 {
		t.Errorf("= %s", body)
	}
}

func TestListForecastsStoreFailure(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	srv.history.err = errBoom

	if rec := get(t, srv.Handler(), http.MethodGet, "/api/v1/forecasts"); rec.Code != http.StatusInternalServerError {
		t.Errorf("store failure = %d", rec.Code)
	}
}
