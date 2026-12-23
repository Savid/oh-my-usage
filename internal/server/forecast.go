package server

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/savid/oh-my-usage/api/rest"
	"github.com/savid/oh-my-usage/internal/monitor"
	"github.com/savid/oh-my-usage/internal/store"
	"github.com/savid/oh-my-usage/pkg/accounts"
	"github.com/savid/oh-my-usage/pkg/forecast"
)

const (
	// forecastStale is how old an account's usage may be and still be
	// projected from. The gateway reads an idle account every 15 to 20 minutes.
	forecastStale = 30 * time.Minute

	// planStale is how old the gateway's saved-reset plan may be and still be
	// projected from; it plans every five minutes.
	planStale = 15 * time.Minute

	// forecastHorizon is how far ahead a pool is run when its window is
	// unknown or shorter, and forecastMaxHorizon how far at most: a month.
	forecastHorizon    = 7 * 24 * time.Hour
	forecastMaxHorizon = 31 * 24 * time.Hour

	// forecastTTL is how long a computed forecast is served again: reading
	// four weeks of samples is the cost, and the forecast moves slowly. A
	// pause, a resume or a block computes it again at once.
	forecastTTL = time.Minute

	// forecastStep thins the samples read to the last in each five minutes:
	// the forecast works in hours, and a minute's poll would read twelve
	// times as many rows for nothing.
	forecastStep = 5 * time.Minute

	// forecastTimeout bounds a computation, which runs on its own context so
	// that a request that goes away does not fail the one it shares.
	forecastTimeout = 30 * time.Second
)

// forecasts holds the last forecast list, for forecastTTL and while the
// accounts' pauses and blocks stand as they did.
type forecasts struct {
	mu    sync.Mutex
	at    time.Time
	state string
	out   *rest.ForecastList
}

// heldState is what of the accounts a forecast depends on beyond time: which
// are paused or blocked, and until when, and what is planned or was spent of
// their saved resets.
func heldState(state monitor.State) string {
	var b strings.Builder
	for _, a := range state.Accounts {
		fmt.Fprintf(&b, "%s:%t:%d", a.ID, a.Paused, a.BlockedUntil.UnixMilli())

		if a.ResetPlan != nil {
			fmt.Fprintf(&b, ":%s:%s", a.ResetPlan.State, a.ResetPlan.CreditID)
		}

		if a.ResetSpent != nil {
			fmt.Fprintf(&b, ":%d", a.ResetSpent.At.UnixMilli())
		}

		b.WriteByte(';')
	}

	return b.String()
}

func (a *operations) ListForecasts(ctx context.Context) (*rest.ForecastList, error) {
	now := a.now()
	state := a.monitor.State()
	held := heldState(state)

	a.forecasts.mu.Lock()
	defer a.forecasts.mu.Unlock()

	if age := now.Sub(a.forecasts.at); a.forecasts.out != nil && age >= 0 && age < forecastTTL && a.forecasts.state == held {
		return a.forecasts.out, nil
	}

	// Its own context: requests waiting on the lock share this computation,
	// and the one that started it going away must not fail it for the rest.
	compute, cancel := context.WithTimeout(context.WithoutCancel(ctx), forecastTimeout)
	defer cancel()

	series := make(map[seriesKey][]forecast.Sample)

	err := a.history.EachReading(compute, now.Add(-forecast.History), forecastStep, func(r store.Reading) {
		k := seriesKey{r.AccountID, r.LimitID}
		series[k] = append(series[k], forecast.Sample{At: r.At, Used: r.Used, ResetsAt: r.ResetsAt})
	})
	if err != nil {
		return nil, err
	}

	out := forecastList(state, series, now)
	a.forecasts.at, a.forecasts.state, a.forecasts.out = now, held, out

	return out, nil
}

type seriesKey struct{ account, limit string }

type poolKey struct{ provider, limit string }

// poolSeats gathers a pool's seats and the plans known of them. A seat with
// old usage, or no forecast though it is not idle, is left out.
type poolSeats struct {
	key    poolKey
	window time.Duration
	seats  []forecast.Seat
	plans  map[string]bool
	left   int
	reason rest.SkippedPoolReason // why the first was left out
}

// horizonFor is how far ahead a window is projected: a week, or its own
// length when longer, up to a month.
func horizonFor(window time.Duration) time.Duration {
	return min(forecastMaxHorizon, max(forecastHorizon, window))
}

// heldUntil is when an account takes traffic again: never while paused,
// after omp's own block, or now.
func heldUntil(a accounts.Account, limitID string, now time.Time) time.Time {
	if a.Paused {
		return accounts.PausedUntil()
	}

	return blockedUntil(a, limitID, now)
}

// blockedUntil is when omp's own longest block on a limit ends; zero when none.
// A block on a model ("tier:fable") or service tier leaves the account's other
// limits serving.
func blockedUntil(a accounts.Account, limitID string, now time.Time) time.Time {
	for _, b := range a.Blocks {
		_, tier, tiered := strings.Cut(b.Scope, "tier:")
		if b.Until.After(now) && (!tiered || strings.HasSuffix(limitID, ":"+tier)) {
			return b.Until
		}
	}

	return time.Time{}
}

// plannedSpend is the saved reset the gateway is on its way to spend on a
// limit; nil when it plans none for it, or holds it. A paused account's is
// spent too: a pause stops traffic, not the sweep. One on an old plan, or spent
// since the plan, is no plan.
func plannedSpend(a accounts.Account, limitID string, now time.Time) *forecast.Spend {
	p := a.ResetPlan
	if p == nil || p.State == accounts.ResetHeld || p.LimitID != limitID || p.SpendBy.IsZero() ||
		now.Sub(p.PlannedAt) > planStale || (a.ResetSpent != nil && !a.ResetSpent.At.Before(p.PlannedAt)) {
		return nil
	}

	return &forecast.Spend{
		AtUsed: p.SpendAtUsed, MinUsed: p.MinUsed, SpendBy: p.SpendBy, LostBy: p.LostBy, ExpiresAt: p.ExpiresAt,
		NextWindow: p.State == accounts.ResetNextWindow && p.ResetsAt.After(now),
	}
}

// drainBy is when the gateway wants a limit full because a saved reset is
// about to lapse: by its plan, else (a held one still counts) by its ranking.
func drainBy(a accounts.Account, limitID string, spend *forecast.Spend) time.Time {
	switch {
	case spend != nil:
		return a.ResetPlan.FillBy
	case a.ResetPlan != nil && a.ResetPlan.LimitID == limitID && a.Priority != nil:
		return a.Priority.SecondaryDeadline
	}

	return time.Time{}
}

// forecaster gathers the forecasts of every limit and the seats of every pool.
type forecaster struct {
	now    time.Time
	series map[seriesKey][]forecast.Sample
	out    *rest.ForecastList
	pools  []*poolSeats
}

// leaveOut counts a seat that cannot be simulated, keeping the first reason.
func (p *poolSeats) leaveOut(reason rest.SkippedPoolReason) {
	if p.left == 0 {
		p.reason = reason
	}

	p.left++
}

func (f *forecaster) pool(k poolKey) *poolSeats {
	for _, p := range f.pools {
		if p.key == k {
			return p
		}
	}

	p := &poolSeats{key: k, plans: map[string]bool{}}
	f.pools = append(f.pools, p)

	return p
}

// account projects each of an account's limits that has a share, and adds it
// to its pool: as a seat when it has a forecast or is idle, else as one left out.
// A held account's own path stays level; the pool takes its users' demand,
// which moves to the other seats.
func (f *forecaster) account(acct accounts.Account) {
	stale := acct.FetchedAt.IsZero() || f.now.Sub(acct.FetchedAt) > forecastStale

	for _, limit := range acct.Limits {
		if limit.UsedFraction == nil {
			continue
		}

		spend := plannedSpend(acct, limit.ID, f.now)
		projected := forecast.Project(forecast.Input{
			Now: f.now, Used: *limit.UsedFraction, ResetsAt: limit.ResetsAt, Window: limit.Window,
			HeldUntil: heldUntil(acct, limit.ID, f.now), Paused: acct.Paused,
			Samples: f.series[seriesKey{acct.ID, limit.ID}], Horizon: horizonFor(limit.Window), Spend: spend,
		})

		pool := f.pool(poolKey{acct.Provider, limit.ID})
		pool.window = max(pool.window, limit.Window)

		switch {
		case stale:
			pool.leaveOut(rest.SkippedPoolReasonStaleUsage)

			continue
		case projected.Status == forecast.StatusInsufficient:
			pool.leaveOut(rest.SkippedPoolReasonInsufficientHistory)

			continue
		}

		seat := forecast.Seat{
			Used: *limit.UsedFraction, ResetsAt: limit.ResetsAt, Window: limit.Window,
			Demand: projected.Demand, Variance: projected.Variance, Recent: projected.Recent, Paused: acct.Paused,
			BlockedUntil: blockedUntil(acct, limit.ID, f.now), Spend: spend, DrainBy: drainBy(acct, limit.ID, spend),
		}
		if acct.Priority != nil {
			seat.Priority = acct.Priority.AccountPriority
		}

		pool.seats = append(pool.seats, seat)
		if acct.Plan != "" {
			pool.plans[acct.Plan] = true
		}

		if projected.Status == forecast.StatusOK {
			f.out.Forecasts = append(f.out.Forecasts, limitForecast(acct.ID, limit.ID, projected))
		}
	}
}

// forecastList projects every limit with a share and simulates every pool
// whose seats can be compared: one plan, as far as is known, and most of them
// with a forecast or idle.
func forecastList(state monitor.State, series map[seriesKey][]forecast.Sample, now time.Time) *rest.ForecastList {
	f := &forecaster{
		now:    now,
		series: series,
		out: &rest.ForecastList{
			Forecasts: []rest.LimitForecast{}, Pools: []rest.PoolForecast{}, Skipped: []rest.SkippedPool{},
		},
	}

	for _, acct := range state.Accounts {
		f.account(acct)
	}

	for _, p := range f.pools {
		switch {
		case len(p.plans) > 1:
			// Seats on different plans hold different capacities, which are not known.
			f.out.Skipped = append(f.out.Skipped, rest.SkippedPool{
				Provider: p.key.provider, LimitId: p.key.limit, Reason: rest.SkippedPoolReasonMixedPlans,
			})
		case p.left > 0 && p.left >= len(p.seats):
			f.out.Skipped = append(f.out.Skipped, rest.SkippedPool{Provider: p.key.provider, LimitId: p.key.limit, Reason: p.reason})
		case len(p.seats) > 0:
			f.out.Pools = append(f.out.Pools, poolForecast(p, now))
		}
	}

	return f.out
}

func limitForecast(accountID, limitID string, f forecast.Forecast) rest.LimitForecast {
	lf := rest.LimitForecast{
		AccountId: accountID,
		LimitId:   limitID,
		Basis: rest.ForecastBasis{
			Kind: rest.ForecastBasisKind(f.Basis.Kind), Weeks: f.Basis.Weeks, Hours: f.Basis.Hours,
		},
		Points: make([]rest.ForecastPoint, 0, len(f.Points)),
	}

	for _, p := range f.Points {
		lf.Points = append(lf.Points, rest.ForecastPoint{At: p.At.UTC(), P10: p.P10, P50: p.P50, P90: p.P90})
	}

	if !f.RunOutAt.IsZero() {
		lf.RunOutAt = rest.NewOptDateTime(f.RunOutAt.UTC())
	}

	if !f.MayRunOutAt.IsZero() {
		lf.MayRunOutAt = rest.NewOptDateTime(f.MayRunOutAt.UTC())
	}

	return lf
}

func poolForecast(p *poolSeats, now time.Time) rest.PoolForecast {
	horizon := horizonFor(p.window)
	if p.window > 0 {
		horizon = min(forecastMaxHorizon, p.window)
	}

	run := forecast.SimulatePool(forecast.PoolInput{Now: now, Window: horizon, Seats: p.seats})
	pf := rest.PoolForecast{
		Provider:       p.key.provider,
		LimitId:        p.key.limit,
		Seats:          len(p.seats),
		HorizonSeconds: int(horizon / time.Second),
		SeatsLeftOut:   p.left,
		Ahead:          run.Expected.Ahead,
		// Busy demand wastes least: it is the low end of the waste.
		Wasted: rest.WasteRange{P10: run.Busy.Wasted, P50: run.Expected.Wasted, P90: run.Quiet.Wasted},
	}

	if !run.Expected.RunOutAt.IsZero() {
		pf.RunOutAt = rest.NewOptDateTime(run.Expected.RunOutAt.UTC())
	} else if !run.Busy.RunOutAt.IsZero() {
		pf.MayRunOutAt = rest.NewOptDateTime(run.Busy.RunOutAt.UTC())
	}

	return pf
}
