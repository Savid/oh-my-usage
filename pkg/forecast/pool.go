package forecast

import (
	"cmp"
	"math"
	"slices"
	"time"
)

// Seat is one account of a pool: where its window stands and the demand
// forecast on it.
type Seat struct {
	// Used is the share used now.
	Used float64
	// ResetsAt is zero when the provider gave no reset time.
	ResetsAt time.Time
	// Window is how long the window lasts; zero when unknown, when the
	// pool's window stands in.
	Window time.Duration
	// Demand is what its user asks of each hour from now (Forecast.Demand),
	// held or not: a held seat's demand moves to the others, it does not
	// vanish. Nil for none.
	Demand []float64
	// Variance is each hour's variance of Demand (Forecast.Variance).
	Variance []float64
	// Paused seats are drawn on last: omp falls back to them when the
	// others run out.
	Paused bool
}

// PoolInput is a pool of seats to simulate.
type PoolInput struct {
	Now time.Time
	// Window is the pool's window, and the horizon: a week's pool is run a
	// week ahead. Zero runs it a week.
	Window time.Duration
	Seats  []Seat
}

// Outcome is one run of a pool.
type Outcome struct {
	// Wasted is the capacity that reset unused over the horizon, as a share
	// of one window's capacity of the whole pool.
	Wasted float64
	// RunOutAt is when no seat had capacity left; zero if never.
	RunOutAt time.Time
	// Ahead is the pool's used share just before capacity first comes back.
	Ahead float64
}

// PoolForecast is a pool run at the p10, p50 and p90 of its demand. More
// demand wastes less: Busy is the p90 run, Quiet the p10.
type PoolForecast struct {
	Quiet, Expected, Busy Outcome
}

// SimulatePool runs a pool at its demand's p10, p50 and p90, the band read
// from the seats' hourly variance over the pool's own horizon.
func SimulatePool(in PoolInput) PoolForecast {
	low, high := demandBand(in)

	return PoolForecast{
		Quiet:    simulate(in, low),
		Expected: simulate(in, 1),
		Busy:     simulate(in, high),
	}
}

// horizonOf is how far a pool is run: its window, or a week.
func horizonOf(in PoolInput) time.Duration {
	if in.Window <= 0 {
		return 7 * 24 * time.Hour
	}

	return in.Window
}

// demandBand scales the pool's demand to its p10 and p90 over its horizon:
// the seats' hours added up, moving together in blocks of correlatedHours.
func demandBand(in PoolInput) (low, high float64) {
	steps := int(math.Ceil(horizonOf(in).Hours()))

	var total, variance float64

	for _, s := range in.Seats {
		for i := range min(steps, len(s.Demand)) {
			total += s.Demand[i]
		}

		for i := range min(steps, len(s.Variance)) {
			variance += s.Variance[i]
		}
	}

	if total <= 0 {
		return 1, 1
	}

	half := z90 * math.Sqrt(variance*correlatedHours)

	return max(0, (total-half)/total), (total + half) / total
}

type seatState struct {
	remaining float64
	next      time.Time // zero: no reset known
	window    time.Duration
	paused    bool
}

// pool is a simulation in progress.
type pool struct {
	seats      []seatState
	order      []int
	wasted     float64
	resetsSeen bool
	out        Outcome
}

func newPool(in PoolInput, horizon time.Duration) *pool {
	p := &pool{seats: make([]seatState, len(in.Seats)), order: make([]int, len(in.Seats))}

	for i, s := range in.Seats {
		window := s.Window
		if window <= 0 {
			window = horizon
		}

		next := s.ResetsAt
		if !next.After(in.Now) {
			next = time.Time{}
		}

		p.seats[i] = seatState{remaining: min(1, max(0, 1-s.Used)), next: next, window: window, paused: s.Paused}
		p.order[i] = i
	}

	return p
}

// used is the pool's used share.
func (p *pool) used() float64 {
	sum := 0.0
	for _, s := range p.seats {
		sum += 1 - s.remaining
	}

	return sum / float64(len(p.seats))
}

// reset refills every seat whose reset has come by `at`, counting what it had
// left as wasted, and notes where the pool stood before the first.
func (p *pool) reset(at time.Time) {
	for i := range p.seats {
		s := &p.seats[i]
		for !s.next.IsZero() && !s.next.After(at) {
			if !p.resetsSeen {
				p.out.Ahead = p.used()
				p.resetsSeen = true
			}

			p.wasted += s.remaining
			s.remaining = 1
			s.next = s.next.Add(s.window)
		}
	}
}

// draw takes `demand` from the seats that reset soonest, paused seats last,
// and returns what none could serve.
func (p *pool) draw(demand float64) float64 {
	slices.SortStableFunc(p.order, func(a, b int) int {
		sa, sb := p.seats[a], p.seats[b]
		if sa.paused != sb.paused {
			if sa.paused {
				return 1
			}

			return -1
		}

		return cmp.Compare(resetKey(sa.next), resetKey(sb.next))
	})

	for _, i := range p.order {
		take := min(p.seats[i].remaining, demand)
		p.seats[i].remaining -= take
		demand -= take
	}

	return demand
}

// simulate runs a pool hour by hour over one window: each hour the seats'
// combined demand is drawn from the seats with capacity left, the one that
// resets soonest first (paused seats last), as the gateway moves traffic off
// a spent seat; at its reset a seat's unused capacity is wasted and it
// refills. When no seat has capacity left the pool has run out.
func simulate(in PoolInput, scale float64) Outcome {
	if len(in.Seats) == 0 {
		return Outcome{}
	}

	horizon := horizonOf(in)

	p := newPool(in, horizon)

	for step := range int(math.Ceil(horizon.Hours())) {
		start := in.Now.Add(time.Duration(step) * time.Hour)
		p.reset(start)

		demand := 0.0
		for _, s := range in.Seats {
			if step < len(s.Demand) {
				demand += s.Demand[step] * scale
			}
		}

		unmet := p.draw(demand)
		if unmet > 1e-12 && p.out.RunOutAt.IsZero() {
			served := (demand - unmet) / demand
			p.out.RunOutAt = start.Add(time.Duration(served * float64(time.Hour)))
		}
	}

	if !p.resetsSeen {
		p.out.Ahead = p.used()
	}

	p.out.Wasted = p.wasted / float64(len(p.seats))

	return p.out
}

// resetKey orders seats by reset, those with none last.
func resetKey(t time.Time) int64 {
	if t.IsZero() {
		return math.MaxInt64
	}

	return t.UnixNano()
}
