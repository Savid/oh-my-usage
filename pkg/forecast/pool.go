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
	// Recent is how its last hours ran (Forecast.Recent).
	Recent Recent
	// Paused seats are drawn on last: omp falls back to them when the
	// others run out.
	Paused bool
	// BlockedUntil is when omp's own block ends, and the seat serves again;
	// zero for none.
	BlockedUntil time.Time
	// Priority is the account's configured priority: higher is drawn on first.
	Priority int
	// Spend is the saved reset planned for it; nil for none.
	Spend *Spend
	// DrainBy is when the gateway wants the window full because a saved reset
	// is about to lapse (the next window, when Spend waits for it); zero for
	// none.
	DrainBy time.Time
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
	// of one window's capacity of the whole pool. A planned saved reset is a
	// window more: what is left when it is spent is wasted, and all of it when
	// it expires unspent.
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

// demandOf is what the pool's seats together ask of each hour ahead, and its
// variance. How busy the last hours were is read from the whole pool first,
// fading to each seat's own: the gateway moves traffic between seats, so one
// seat busy and the rest quiet says little of the pool. The seats serve one
// demand, so their hours vary together, not each by itself.
func demandOf(in PoolInput) (mean, variance []float64) {
	steps := int(math.Ceil(horizonOf(in).Hours()))
	mean, variance = make([]float64, steps), make([]float64, steps)
	level := poolLevel(in.Seats)

	for i := range steps {
		near := math.Exp2(-float64(i) / recentHalfLife.Hours())
		deviation := 0.0

		for _, s := range in.Seats {
			scale := 1.0
			if s.Recent.level > 0 {
				scale = near*level/s.Recent.level + 1 - near
			}

			if i < len(s.Demand) {
				mean[i] += s.Demand[i] * scale
			}

			if i < len(s.Variance) {
				deviation += math.Sqrt(s.Variance[i]) * scale
			}
		}

		variance[i] = deviation * deviation
	}

	return mean, variance
}

// poolLevel is how the last hours of all the seats together ran against what
// their profiles expected.
func poolLevel(seats []Seat) float64 {
	var actual, expected, evidence float64

	quiet := [recentHours]float64{}
	for i := range quiet {
		quiet[i] = 1
	}

	for _, s := range seats {
		actual += s.Recent.actual
		expected += s.Recent.expected

		for i, busy := range s.Recent.busy {
			quiet[i] *= 1 - busy
		}
	}

	for _, q := range quiet {
		evidence += 1 - q
	}

	return levelOf(actual, expected, evidence)
}

// demandBand scales the pool's demand to its p10 and p90 over its horizon,
// its hours moving together in blocks of correlatedHours.
func demandBand(in PoolInput) (low, high float64) {
	mean, variance := demandOf(in)

	var total, spread float64
	for i := range mean {
		total += mean[i]
		spread += variance[i]
	}

	if total <= 0 {
		return 1, 1
	}

	half := z90 * math.Sqrt(spread*correlatedHours)

	return max(0, (total-half)/total), (total + half) / total
}

type seatState struct {
	remaining float64
	next      time.Time // zero: no reset known
	window    time.Duration
	paused    bool
	blocked   time.Time
	priority  int
	spend     *Spend // nil once spent or lost
	waits     bool   // the spend waits for the next reset
	drainBy   time.Time
}

// urgency is omp's required drain: how fast the seat must be used up to waste
// nothing by its reset, or by when a saved reset wants it full.
func (s *seatState) urgency(at time.Time) float64 {
	left := s.window
	if !s.next.IsZero() {
		left = min(left, s.next.Sub(at))
	}

	if !s.drainBy.IsZero() && !s.waits {
		left = min(left, s.drainBy.Sub(at))
	}

	return s.remaining / max(left, time.Minute).Hours()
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

		next, used := s.ResetsAt, s.Used
		if !next.IsZero() && !next.After(in.Now) {
			// The last report is from before its reset: it is a new window now.
			next, used = next.Add((in.Now.Sub(next)/window+1)*window), 0
		}

		p.seats[i] = seatState{
			remaining: min(1, max(0, 1-used)), next: next, window: window, paused: s.Paused, blocked: s.BlockedUntil,
			priority: s.Priority, spend: s.Spend, waits: s.Spend != nil && s.Spend.NextWindow, drainBy: s.DrainBy,
		}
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

// refill empties a seat's window, counting what it had left as wasted, and
// notes where the pool stood before the first.
func (p *pool) refill(s *seatState) {
	if !p.resetsSeen {
		p.out.Ahead = p.used()
		p.resetsSeen = true
	}

	p.wasted += s.remaining
	s.remaining = 1
}

// spend spends every saved reset due by `at`, and drops the lost ones. It
// reports whether it spent any.
func (p *pool) spend(at time.Time) bool {
	spent := false

	for i := range p.seats {
		s := &p.seats[i]

		switch {
		case s.spend == nil || s.waits:
		case s.spend.due(1-s.remaining, at):
			p.refill(s)
			s.spend, s.drainBy, s.blocked = nil, time.Time{}, time.Time{}
			spent = true
		case !at.Before(s.spend.LostBy):
			// One that outlives this window may still be spent in the next:
			// that is not planned yet, so it counts as neither.
			if !s.spend.ExpiresAt.After(s.spend.LostBy) {
				p.wasted++
			}

			s.spend, s.drainBy = nil, time.Time{}
		}
	}

	return spent
}

// reset refills every seat whose reset has come by `at`.
func (p *pool) reset(at time.Time) {
	for i := range p.seats {
		s := &p.seats[i]
		for !s.next.IsZero() && !s.next.After(at) {
			p.refill(s)
			s.next = s.next.Add(s.window)
			s.waits = false
		}
	}
}

// draw takes `demand` from the seats in the order the gateway picks them for a
// new conversation: by configured priority, then the most urgent to use up;
// paused seats last, blocked ones not at all. It returns what none could
// serve. What else moves the gateway's order is not known ahead: a five-hour
// window nearly spent, and conversations that stay where they began.
func (p *pool) draw(demand float64, at time.Time) float64 {
	slices.SortStableFunc(p.order, func(a, b int) int {
		sa, sb := &p.seats[a], &p.seats[b]
		if sa.paused != sb.paused {
			if sa.paused {
				return 1
			}

			return -1
		}

		return cmp.Or(
			cmp.Compare(sb.priority, sa.priority),
			cmp.Compare(sb.urgency(at), sa.urgency(at)),
			cmp.Compare(sb.remaining, sa.remaining),
		)
	})

	for _, i := range p.order {
		if p.seats[i].blocked.After(at) {
			continue
		}

		take := min(p.seats[i].remaining, demand)
		p.seats[i].remaining -= take
		demand -= take
	}

	return demand
}

// simulate runs a pool hour by hour over one window: each hour the seats'
// combined demand is drawn from the seats with capacity left, in the gateway's
// order; at its reset, or when its saved reset is spent, a seat's unused
// capacity is wasted and it refills. When no seat has capacity left the pool
// has run out.
func simulate(in PoolInput, scale float64) Outcome {
	if len(in.Seats) == 0 {
		return Outcome{}
	}

	horizon := horizonOf(in)

	p := newPool(in, horizon)
	mean, _ := demandOf(in)

	for step := range int(math.Ceil(horizon.Hours())) {
		start := in.Now.Add(time.Duration(step) * time.Hour)
		p.reset(start)
		p.spend(start)

		demand := mean[step] * scale
		unmet := p.draw(demand, start)
		if unmet > 0 && p.spend(start) {
			// A seat filled within the hour, and its saved reset brought it back.
			unmet = p.draw(unmet, start)
		}

		if unmet > 1e-12 && p.out.RunOutAt.IsZero() {
			served := (demand - unmet) / demand
			p.out.RunOutAt = start.Add(time.Duration(served * float64(time.Hour)))
		}
	}

	// What resets within the last hour is within the horizon.
	p.reset(in.Now.Add(horizon))

	if !p.resetsSeen {
		p.out.Ahead = p.used()
	}

	p.out.Wasted = p.wasted / float64(len(p.seats))

	return p.out
}
