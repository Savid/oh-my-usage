package server

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/savid/oh-my-usage/api/rest"
	"github.com/savid/oh-my-usage/internal/monitor"
	"github.com/savid/oh-my-usage/internal/store"
	"github.com/savid/oh-my-usage/pkg/accounts"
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

// twoSeats is two Claude seats on one plan, each half through its week at a
// point an hour, resetting in four days; with a day of that on record.
func twoSeats(plans ...string) (monitor.State, []store.Sample) {
	var (
		state   monitor.State
		samples []store.Sample
	)

	for i, id := range []string{"00000000000000b1", "00000000000000b2"} {
		plan := "max"
		if i < len(plans) {
			plan = plans[i]
		}

		state.Accounts = append(state.Accounts, accounts.Account{
			ID: id, Provider: "anthropic", Kind: accounts.KindOAuth, Plan: plan, CredentialID: int64(i + 1),
			FetchedAt: testNow.Add(-time.Minute),
			Limits: []accounts.Limit{{
				ID: "anthropic:7d", Label: "Claude 7 Day", UsedFraction: new(0.5),
				ResetsAt: testNow.Add(96 * time.Hour), Window: 7 * 24 * time.Hour,
			}},
		})

		for at := testNow.Add(-24 * time.Hour); at.Before(testNow); at = at.Add(15 * time.Minute) {
			samples = append(samples, store.Sample{
				AccountID: id, LimitID: "anthropic:7d", At: at, UsedFraction: 0.5 - 0.01*testNow.Sub(at).Hours(),
				ResetsAt: testNow.Add(96 * time.Hour),
			})
		}
	}

	return state, samples
}

// Pausing a seat moves its users' demand to the other; it does not vanish.
// Two seats half used at a point an hour each run dry in fifty hours whether
// none, one or both are paused.
func TestListForecastsMovesAHeldSeatsDemand(t *testing.T) {
	t.Parallel()

	for paused := range 3 {
		srv := newTestServer(t)
		state, samples := twoSeats()

		for i := range paused {
			state.Accounts[i].Paused = true
		}

		srv.monitor.state, srv.history.samples = state, samples
		list, _ := listForecasts(t, srv)

		if len(list.Pools) != 1 {
			t.Fatalf("%d paused: pools %+v, skipped %+v", paused, list.Pools, list.Skipped)
		}

		at, ok := list.Pools[0].RunOutAt.Get()
		if want := testNow.Add(50 * time.Hour); !ok || at.Sub(want).Abs() > 2*time.Hour {
			t.Errorf("%d paused: runs out %v (%t), want about %v; wasted %+v", paused, at, ok, want, list.Pools[0].Wasted)
		}
	}
}

// Seats on different plans hold capacities that are not known to compare: no
// verdict, and the reason.
func TestListForecastsSkipsMixedPlans(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	srv.monitor.state, srv.history.samples = twoSeats("max", "pro")

	list, _ := listForecasts(t, srv)

	if len(list.Pools) != 0 || len(list.Skipped) != 1 || list.Skipped[0].Reason != rest.SkippedPoolReasonMixedPlans {
		t.Errorf("pools %+v, skipped %+v", list.Pools, list.Skipped)
	}

	// Each seat still has its own forecast.
	if len(list.Forecasts) != 2 {
		t.Errorf("forecasts = %d, want 2", len(list.Forecasts))
	}
}

// The forecast reads thinned readings, on a context of its own: a caller that
// has gone away does not fail it.
func TestListForecastsReadsOnItsOwnContext(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	srv.history.samples = climbing()

	ctx, cancel := context.WithCancel(t.Context())
	cancel()

	list, err := srv.ops.ListForecasts(ctx)
	if err != nil || len(list.Forecasts) != 1 {
		t.Fatalf("with the caller gone: %v, %+v", err, list)
	}

	if srv.history.step != 5*time.Minute {
		t.Errorf("read in steps of %v, want five minutes", srv.history.step)
	}
}

// A pause, a resume or a block computes the forecast again at once.
func TestListForecastsAgainAfterAPause(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	srv.history.samples = climbing()

	listForecasts(t, srv)
	listForecasts(t, srv)

	if srv.history.reads != 1 {
		t.Fatalf("read %d times, want once within the minute", srv.history.reads)
	}

	if _, err := srv.monitor.SetPaused(t.Context(), seatID, true); err != nil {
		t.Fatal(err)
	}

	list, _ := listForecasts(t, srv)

	if srv.history.reads != 2 {
		t.Errorf("read %d times, want again after the pause", srv.history.reads)
	}

	for _, p := range list.Forecasts[0].Points {
		if p.P50 != 0.76 {
			t.Fatalf("paused point %+v, want level", p)
		}
	}
}

// The plan the gateway serves drops the share when its reset is spent. A held
// one, an old plan, one spent since, or a plan for another limit does not.
func TestListForecastsSpendsPlannedResets(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name   string
		change func(*accounts.Account)
		drops  int
	}{
		{"filling", func(*accounts.Account) {}, 1},
		{"held", func(a *accounts.Account) { a.ResetPlan.State = accounts.ResetHeld }, 0},
		{"old plan", func(a *accounts.Account) { a.ResetPlan.PlannedAt = testNow.Add(-20 * time.Minute) }, 0},
		{"spent since", func(a *accounts.Account) {
			a.ResetSpent = &accounts.ResetSpent{At: a.ResetPlan.PlannedAt.Add(time.Second)}
		}, 0},
		{"spent before", func(a *accounts.Account) {
			a.ResetSpent = &accounts.ResetSpent{At: a.ResetPlan.PlannedAt.Add(-time.Hour)}
		}, 1},
		{"paused, spent all the same", func(a *accounts.Account) { a.Paused = true }, 1},
		{"another limit", func(a *accounts.Account) { a.ResetPlan.LimitID = "anthropic:7d:fable" }, 0},
		{"next window", func(a *accounts.Account) {
			a.ResetPlan.State = accounts.ResetNextWindow
			a.ResetPlan.ResetsAt = a.Limits[0].ResetsAt
			a.ResetPlan.SpendBy = a.Limits[0].ResetsAt.Add(60 * time.Hour)
			a.ResetPlan.LostBy = a.Limits[0].ResetsAt.Add(66 * time.Hour)
		}, 2},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			srv := newTestServer(t)
			state, samples := twoSeats()
			seat := &state.Accounts[0]
			seat.ResetPlan = &accounts.ResetPlan{
				PlannedAt: testNow.Add(-4 * time.Minute),
				State:     "filling", LimitID: "anthropic:7d", ResetsAt: seat.Limits[0].ResetsAt, SpendAtUsed: 0.98, MinUsed: 0.25,
				SpendBy: testNow.Add(60 * time.Hour), LostBy: testNow.Add(66 * time.Hour), ExpiresAt: testNow.Add(66 * time.Hour),
			}
			tt.change(seat)

			srv.monitor.state, srv.history.samples = state, samples
			list, _ := listForecasts(t, srv)

			drops := 0

			points := list.Forecasts[0].Points
			for i := 1; i < len(points); i++ {
				if points[i].P50 < points[i-1].P50-0.1 {
					drops++
				}
			}

			if drops != tt.drops {
				t.Errorf("the share drops %d times, want %d", drops, tt.drops)
			}

			// A reset spent in this window is capacity the pool did not have:
			// without it the two run dry in fifty hours.
			at, ok := list.Pools[0].RunOutAt.Get()
			if more := !ok || at.After(testNow.Add(60*time.Hour)); more != (tt.drops == 1) {
				t.Errorf("the pool runs out %v (%t), want later only with a reset to spend in time", at, ok)
			}
		})
	}
}

// A seat that cannot be simulated is left out and counted; half of them or
// more, and there is no verdict. A plan that is not known is not another plan.
func TestListForecastsLeavesSeatsOut(t *testing.T) {
	t.Parallel()

	srv := newTestServer(t)
	state, samples := twoSeats()
	more, moreSamples := twoSeats("", "max")

	for i := range more.Accounts {
		old := more.Accounts[i].ID
		more.Accounts[i].ID = "c" + old[1:]

		for j := range moreSamples {
			if moreSamples[j].AccountID == old {
				moreSamples[j].AccountID = more.Accounts[i].ID
			}
		}
	}

	state.Accounts = append(state.Accounts, more.Accounts...)
	state.Accounts[3].FetchedAt = testNow.Add(-2 * time.Hour)
	samples = append(samples, moreSamples...)
	srv.monitor.state, srv.history.samples = state, samples

	list, _ := listForecasts(t, srv)
	if len(list.Pools) != 1 || list.Pools[0].Seats != 3 || list.Pools[0].SeatsLeftOut != 1 {
		t.Fatalf("pools %+v, skipped %+v; want three seats and one left out", list.Pools, list.Skipped)
	}

	// The reset plan is part of what is kept: a change computes it again.
	srv.monitor.state.Accounts[2].FetchedAt = testNow.Add(-2 * time.Hour)
	srv.monitor.state.Accounts[0].ResetSpent = &accounts.ResetSpent{At: testNow}

	list, _ = listForecasts(t, srv)
	if len(list.Pools) != 0 || len(list.Skipped) != 1 || list.Skipped[0].Reason != rest.SkippedPoolReasonStaleUsage {
		t.Errorf("pools %+v, skipped %+v; want none with half its seats out", list.Pools, list.Skipped)
	}
}

func TestBlockedUntilReadsTheScope(t *testing.T) {
	t.Parallel()

	until := testNow.Add(time.Hour)
	for _, tt := range []struct {
		scope, limit string
		want         bool
	}{
		{"", "anthropic:7d", true},
		{"tier:fable", "anthropic:7d", false},
		{"tier:fable", "anthropic:7d:fable", true},
		{"service-tier:priority", "anthropic:7d", false},
	} {
		a := accounts.Account{Blocks: []accounts.Block{{Scope: tt.scope, Until: until}}}
		if got := !blockedUntil(a, tt.limit, testNow).IsZero(); got != tt.want {
			t.Errorf("a block on %q holds %s = %t, want %t", tt.scope, tt.limit, got, tt.want)
		}
	}
}
