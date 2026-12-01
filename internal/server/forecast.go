package server

import (
	"context"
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
	// projected from.
	forecastStale = 15 * time.Minute

	// forecastHorizon is how far ahead a pool is run when its window is
	// unknown or shorter, and forecastMaxHorizon how far at most: a month.
	forecastHorizon    = 7 * 24 * time.Hour
	forecastMaxHorizon = 31 * 24 * time.Hour

	// forecastTTL is how long a computed forecast is served again: reading
	// four weeks of samples is the cost, and the forecast moves slowly.
	forecastTTL = time.Minute
)

// forecasts holds the last forecast list for forecastTTL.
type forecasts struct {
	mu  sync.Mutex
	at  time.Time
	out *rest.ForecastList
}

func (a *operations) ListForecasts(ctx context.Context) (*rest.ForecastList, error) {
	now := a.now()

	a.forecasts.mu.Lock()
	defer a.forecasts.mu.Unlock()

	if a.forecasts.out != nil && now.Sub(a.forecasts.at) >= 0 && now.Sub(a.forecasts.at) < forecastTTL {
		return a.forecasts.out, nil
	}

	samples, err := a.history.Samples(ctx, now.Add(-forecast.History))
	if err != nil {
		return nil, err
	}

	out := forecastList(a.monitor.State(), samples, now)
	a.forecasts.at, a.forecasts.out = now, out

	return out, nil
}

type seriesKey struct{ account, limit string }

type poolKey struct{ provider, limit string }

// poolSeats gathers a pool's seats; a seat with no forecast that is not idle
// spoils it.
type poolSeats struct {
	key     poolKey
	window  time.Duration
	seats   []forecast.Seat
	spoiled bool
}

// horizonFor is how far ahead a window is projected: a week, or its own
// length when longer, up to a month.
func horizonFor(window time.Duration) time.Duration {
	return min(forecastMaxHorizon, max(forecastHorizon, window))
}

// heldUntil is when an account takes traffic again: never while paused,
// after omp's own block, or now.
func heldUntil(a accounts.Account, now time.Time) time.Time {
	switch {
	case a.Paused:
		return accounts.PausedUntil()
	case a.BlockedUntil.After(now):
		return a.BlockedUntil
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

func (f *forecaster) pool(k poolKey) *poolSeats {
	for _, p := range f.pools {
		if p.key == k {
			return p
		}
	}

	p := &poolSeats{key: k}
	f.pools = append(f.pools, p)

	return p
}

// account projects each of an account's limits that has a share, and adds it
// to its pool: as a seat when it has a forecast or is idle, else spoiling it.
func (f *forecaster) account(acct accounts.Account) {
	stale := acct.FetchedAt.IsZero() || f.now.Sub(acct.FetchedAt) > forecastStale
	held := heldUntil(acct, f.now)

	for _, limit := range acct.Limits {
		if limit.UsedFraction == nil {
			continue
		}

		projected := forecast.Project(forecast.Input{
			Now: f.now, Used: *limit.UsedFraction, ResetsAt: limit.ResetsAt, HeldUntil: held,
			Samples: f.series[seriesKey{acct.ID, limit.ID}], Horizon: horizonFor(limit.Window),
		})

		pool := f.pool(poolKey{acct.Provider, limit.ID})
		pool.window = max(pool.window, limit.Window)

		if stale || projected.Status == forecast.StatusInsufficient {
			pool.spoiled = true

			continue
		}

		pool.seats = append(pool.seats, forecast.Seat{
			Used: *limit.UsedFraction, ResetsAt: limit.ResetsAt, Window: limit.Window,
			Burn: projected.Burn, Low: projected.Low, High: projected.High, Paused: acct.Paused,
		})

		if projected.Status == forecast.StatusOK {
			f.out.Forecasts = append(f.out.Forecasts, limitForecast(acct.ID, limit.ID, projected))
		}
	}
}

// forecastList projects every limit with a share and simulates every pool.
func forecastList(state monitor.State, samples []store.Sample, now time.Time) *rest.ForecastList {
	f := &forecaster{
		now:    now,
		series: make(map[seriesKey][]forecast.Sample),
		out:    &rest.ForecastList{Forecasts: []rest.LimitForecast{}, Pools: []rest.PoolForecast{}},
	}

	for _, s := range samples {
		k := seriesKey{s.AccountID, s.LimitID}
		f.series[k] = append(f.series[k], forecast.Sample{At: s.At, Used: s.UsedFraction})
	}

	for _, acct := range state.Accounts {
		f.account(acct)
	}

	for _, p := range f.pools {
		if !p.spoiled && len(p.seats) > 0 {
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
