package forecast

import (
	"math"
	"testing"
	"time"
)

// constant is a burn of `rate` an hour for a week.
func constant(rate float64) []float64 {
	burn := make([]float64, 7*24)
	for i := range burn {
		burn[i] = rate
	}

	return burn
}

func near(a, b float64) bool { return math.Abs(a-b) < 1e-6 }

func TestSimulatePool(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		seats []Seat
		check func(t *testing.T, out Outcome)
	}{
		{
			name: "staggered resets: the seat that resets first is drawn first",
			// Three half-used seats, resetting a day, three days and five days
			// out, with 0.6 points an hour of demand between them.
			seats: []Seat{
				{Used: 0.5, ResetsAt: now.Add(24 * time.Hour), Window: week, Demand: constant(0.006)},
				{Used: 0.5, ResetsAt: now.Add(72 * time.Hour), Window: week},
				{Used: 0.5, ResetsAt: now.Add(120 * time.Hour), Window: week},
			},
			check: func(t *testing.T, out Outcome) {
				t.Helper()

				// The first leaves 0.356 at its reset, the second and third 0.212
				// each; the first, refilled, serves the last two days.
				if want := (0.356 + 0.212 + 0.212) / 3; !near(out.Wasted, want) || !out.RunOutAt.IsZero() {
					t.Errorf("wasted %.4f, want %.4f; ran out %v", out.Wasted, want, out.RunOutAt)
				}

				if !near(out.Ahead, (0.644+0.5+0.5)/3) {
					t.Errorf("ahead %.4f", out.Ahead)
				}
			},
		},
		{
			name: "one seat running dry moves its load to the others",
			seats: []Seat{
				{Used: 0.9, ResetsAt: now.Add(48 * time.Hour), Window: week, Demand: constant(0.01)},
				{Used: 0, ResetsAt: now.Add(96 * time.Hour), Window: week},
			},
			check: func(t *testing.T, out Outcome) {
				t.Helper()

				// The first is dry in ten hours and the second carries on; the
				// first resets with nothing left, the second with 0.14.
				if !out.RunOutAt.IsZero() || !near(out.Wasted, 0.14/2) {
					t.Errorf("wasted %.4f, ran out %v", out.Wasted, out.RunOutAt)
				}
			},
		},
		{
			name: "an idle pool wastes almost everything",
			seats: []Seat{
				{Used: 0.1, ResetsAt: now.Add(24 * time.Hour), Window: week, Demand: constant(0)},
				{Used: 0.1, ResetsAt: now.Add(48 * time.Hour), Window: week, Demand: constant(0)},
			},
			check: func(t *testing.T, out Outcome) {
				t.Helper()

				if !near(out.Wasted, 0.9) || !out.RunOutAt.IsZero() {
					t.Errorf("wasted %.4f, ran out %v", out.Wasted, out.RunOutAt)
				}
			},
		},
		{
			name: "a pool that runs dry wastes nothing and says when",
			seats: []Seat{
				{Used: 0.9, ResetsAt: now.Add(72 * time.Hour), Window: week, Demand: constant(0.05)},
				{Used: 0.9, ResetsAt: now.Add(72 * time.Hour), Window: week, Demand: constant(0.05)},
			},
			check: func(t *testing.T, out Outcome) {
				t.Helper()

				if want := now.Add(2 * time.Hour); !out.RunOutAt.Equal(want) || out.Wasted != 0 {
					t.Errorf("ran out %v, want %v; wasted %.4f", out.RunOutAt, want, out.Wasted)
				}
			},
		},
		{
			name: "a single seat wastes what is left at its reset, then runs dry in its next window",
			seats: []Seat{
				{Used: 0.5, ResetsAt: now.Add(24 * time.Hour), Window: week, Demand: constant(0.01)},
			},
			check: func(t *testing.T, out Outcome) {
				t.Helper()

				if want := now.Add(124 * time.Hour); !near(out.Wasted, 0.26) || out.RunOutAt.Sub(want).Abs() > time.Minute {
					t.Errorf("wasted %.4f, ran out %v, want 0.26 and %v", out.Wasted, out.RunOutAt, want)
				}
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			tt.check(t, simulate(PoolInput{Now: now, Window: week, Seats: tt.seats}, 1))
		})
	}
}

func TestSimulatePoolBand(t *testing.T) {
	t.Parallel()

	in := PoolInput{Now: now, Window: week, Seats: []Seat{
		{Used: 0.2, ResetsAt: now.Add(36 * time.Hour), Window: week, Demand: constant(0.004), Variance: constant(0.00001)},
		{Used: 0.4, ResetsAt: now.Add(100 * time.Hour), Window: week, Demand: constant(0.003), Variance: constant(0.00001)},
	}}

	out := SimulatePool(in)
	// More demand wastes less.
	if !(out.Busy.Wasted <= out.Expected.Wasted && out.Expected.Wasted <= out.Quiet.Wasted) {
		t.Errorf("wasted busy %.3f, expected %.3f, quiet %.3f", out.Busy.Wasted, out.Expected.Wasted, out.Quiet.Wasted)
	}

	// A paused seat is drawn on only when the others are dry.
	paused := PoolInput{Now: now, Window: week, Seats: []Seat{
		{Used: 0, ResetsAt: now.Add(24 * time.Hour), Window: week, Demand: constant(0.01), Paused: true},
		{Used: 0, ResetsAt: now.Add(48 * time.Hour), Window: week},
	}}

	if got := simulate(paused, 1); !near(got.Wasted, (1+0.52)/2) {
		t.Errorf("paused seat drawn on: wasted %.4f", got.Wasted)
	}
}

// The band of a five-hour pool is read over its five hours, not a week: over
// fewer hours the same hourly spread is a wider share of the demand.
func TestPoolBandOverItsOwnHorizon(t *testing.T) {
	t.Parallel()

	seat := Seat{
		Used: 0.2, ResetsAt: now.Add(3 * time.Hour), Window: 5 * time.Hour,
		Demand: constant(0.05), Variance: constant(0.0004),
	}
	low, high := demandBand(PoolInput{Now: now, Window: 5 * time.Hour, Seats: []Seat{seat}})

	// Five hours of 0.05 with a variance of 0.0004 each, in blocks of six.
	half := z90 * math.Sqrt(5*0.0004*correlatedHours) / (5 * 0.05)
	if math.Abs(low-(1-half)) > 1e-9 || math.Abs(high-(1+half)) > 1e-9 {
		t.Errorf("band %.3f–%.3f, want %.3f–%.3f", low, high, 1-half, 1+half)
	}
}

// Every seat paused: its users' demand is still drawn, from the paused seats.
func TestPoolDrawsOnPausedSeats(t *testing.T) {
	t.Parallel()

	out := simulate(PoolInput{Now: now, Window: week, Seats: []Seat{
		{Used: 0.5, ResetsAt: now.Add(96 * time.Hour), Window: week, Demand: constant(0.01), Paused: true},
		{Used: 0.5, ResetsAt: now.Add(96 * time.Hour), Window: week, Demand: constant(0.01), Paused: true},
	}}, 1)

	if want := now.Add(50 * time.Hour); out.RunOutAt.Sub(want).Abs() > time.Minute {
		t.Errorf("ran out %v, want %v: paused seats still serve their users", out.RunOutAt, want)
	}
}

func TestPoolDrawsInTheGatewaysOrder(t *testing.T) {
	t.Parallel()

	served := func(seats ...Seat) []float64 {
		p := newPool(PoolInput{Now: now, Window: week, Seats: seats}, week)
		p.draw(0.1, now)

		out := make([]float64, len(seats))
		for i, s := range seats {
			out[i] = 1 - s.Used - p.seats[i].remaining
		}

		return out
	}
	seat := func(used float64, resetsIn time.Duration) Seat {
		return Seat{Used: used, ResetsAt: now.Add(resetsIn), Window: week}
	}
	with := func(s Seat, change func(*Seat)) Seat {
		change(&s)

		return s
	}

	tests := []struct {
		name  string
		seats []Seat
		first int
	}{
		{"what must burn fastest, not what resets soonest", []Seat{seat(0.8, 24*time.Hour), seat(0.1, 48*time.Hour)}, 1},
		{"configured priority before urgency", []Seat{
			seat(0.1, 24*time.Hour), with(seat(0.5, 96*time.Hour), func(s *Seat) { s.Priority = 1 }),
		}, 1},
		{"a window a saved reset wants full", []Seat{
			seat(0.1, 24*time.Hour), with(seat(0.5, 96*time.Hour), func(s *Seat) { s.DrainBy = now.Add(-time.Hour) }),
		}, 1},
		{"not yet when that is its next window", []Seat{
			seat(0.1, 24*time.Hour), with(seat(0.5, 96*time.Hour), func(s *Seat) {
				s.DrainBy, s.Spend = now, &Spend{NextWindow: true}
			}),
		}, 0},
		{"never a blocked seat", []Seat{
			with(seat(0.1, 24*time.Hour), func(s *Seat) { s.BlockedUntil = now.Add(time.Hour) }), seat(0.5, 96*time.Hour),
		}, 1},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			if got := served(tt.seats...); !near(got[tt.first], 0.1) {
				t.Errorf("served %v, want all of it from seat %d", got, tt.first)
			}
		})
	}
}

func TestPoolSpendsPlannedResets(t *testing.T) {
	t.Parallel()

	// A point an hour on a seat half used, run for four days of its week's five.
	run := func(rate float64, spend *Spend) Outcome {
		return simulate(PoolInput{Now: now, Window: 4 * day, Seats: []Seat{{
			Used: 0.5, ResetsAt: now.Add(5 * day), Window: week, Demand: constant(rate), Spend: spend,
		}}}, 1)
	}
	by := func(hours time.Duration) *Spend {
		return &Spend{
			AtUsed: 0.98, MinUsed: 0.25, SpendBy: now.Add((hours - 6) * time.Hour),
			LostBy: now.Add(hours * time.Hour), ExpiresAt: now.Add(hours * time.Hour),
		}
	}

	if out := run(0.01, nil); out.RunOutAt.Sub(now.Add(50*time.Hour)).Abs() > time.Minute {
		t.Errorf("without a saved reset it runs out %v, want in fifty hours", out.RunOutAt)
	}

	// Spent when full, it carries the rest of the four days.
	if out := run(0.01, by(70)); !out.RunOutAt.IsZero() || out.Wasted > 0.03 || !near(out.Ahead, 0.98) {
		t.Errorf("with one: ran out %v, wasted %.3f, ahead %.3f", out.RunOutAt, out.Wasted, out.Ahead)
	}

	// Spent at its latest moment, what the window had left is wasted.
	if out := run(0.01, by(30)); !near(out.Wasted, 0.26) {
		t.Errorf("spent at 74%% wastes %.3f, want 0.26", out.Wasted)
	}

	// Expired unspent, all of it is.
	low := by(30)
	low.MinUsed = 0.9
	if out := run(0.001, low); !near(out.Wasted, 1) {
		t.Errorf("one that expires unspent wastes %.3f, want 1", out.Wasted)
	}

	// One that outlives this window may be spent in the next.
	low.ExpiresAt = now.Add(5 * day)
	if out := run(0.001, low); out.Wasted != 0 {
		t.Errorf("one kept for the next window wastes %.3f, want 0", out.Wasted)
	}

	// It waits for the reset of the window it is not for.
	next := by(70)
	next.NextWindow = true
	if out := run(0.01, next); out.RunOutAt.Sub(now.Add(50*time.Hour)).Abs() > time.Minute {
		t.Errorf("one for the next window: runs out %v, want in fifty hours", out.RunOutAt)
	}
}

// The gateway moving the pool's demand onto one seat leaves the pool's as it
// was: its last hours are read together, and fade to each seat's own.
func TestPoolReadsTheRecentLevelTogether(t *testing.T) {
	t.Parallel()

	const (
		seats = 6
		usual = 0.004
	)

	var in PoolInput

	for i := range seats {
		// One burnt all six's twelve hours, each expected its own.
		s := Seat{Recent: Recent{level: levelMin, expected: recentHours * usual}}
		if i == 0 {
			s.Recent.level, s.Recent.actual = levelMax, seats*recentHours*usual
		}

		for h := range s.Recent.busy {
			s.Recent.busy[h] = 1
		}

		s.Demand = constant(usual * s.Recent.level)
		in.Seats = append(in.Seats, s)
	}

	mean, _ := demandOf(in)
	if !near(mean[0], seats*usual) {
		t.Errorf("the next hour asks %.4f, want the usual %.4f", mean[0], seats*usual)
	}

	alone := usual * (levelMax + (seats-1)*levelMin)
	if last := mean[len(mean)-1]; !near(last, alone) {
		t.Errorf("a week on asks %.4f, want each seat's own %.4f", last, alone)
	}
}

func TestPoolSeesEveryResetInItsHorizon(t *testing.T) {
	t.Parallel()

	// One in the last hour counts, and one passed since the last report is a new window.
	last := Seat{Used: 0, ResetsAt: now.Add(week - time.Minute), Window: week, Demand: constant(0.002)}
	passed := Seat{Used: 0.95, ResetsAt: now.Add(-5 * time.Minute), Window: week, Demand: constant(0.002)}

	for _, seat := range []Seat{last, passed} {
		out := simulate(PoolInput{Now: now, Window: week, Seats: []Seat{seat}}, 1)
		if want := 1 - 168*0.002; !near(out.Wasted, want) || !out.RunOutAt.IsZero() {
			t.Errorf("resetting at %v: wasted %.3f, want %.3f; ran out %v", seat.ResetsAt, out.Wasted, want, out.RunOutAt)
		}
	}
}
