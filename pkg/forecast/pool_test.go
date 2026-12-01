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
