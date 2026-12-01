package forecast

import (
	"math"
	"math/rand/v2"
	"testing"
	"time"
)

// burst burns `amount` in one hour of each day, the hour drawn at random
// (seeded, so the history is the same on every run).
func burst(amount float64, seed uint64) func(time.Time) float64 {
	hours := map[int64]int{}
	r := rand.New(rand.NewPCG(seed, seed)) //nolint:gosec // seeded so the made-up history repeats; nothing here is secret

	return func(t time.Time) float64 {
		d := t.UTC().Unix() / 86_400
		h, ok := hours[d]
		if !ok {
			h = r.IntN(24)
			hours[d] = h
		}

		if t.UTC().Hour() == h {
			return amount
		}

		return 0
	}
}

// sparse burns `amount` in an hour with chance p, drawn hour by hour (seeded).
func sparse(p, amount float64, seed uint64) func(time.Time) float64 {
	busy := map[int64]bool{}
	r := rand.New(rand.NewPCG(seed, seed)) //nolint:gosec // seeded so the made-up history repeats; nothing here is secret

	return func(t time.Time) float64 {
		h := t.UTC().Unix() / 3600
		b, ok := busy[h]
		if !ok {
			b = r.Float64() < p
			busy[h] = b
		}

		if b {
			return amount
		}

		return 0
	}
}

// mondayThursday burns workBurn an hour from nine to five, Mondays and Thursdays.
func mondayThursday(t time.Time) float64 {
	if d := t.UTC().Weekday(); d != time.Monday && d != time.Thursday {
		return 0
	}

	return workday(t)
}

// within checks a week of forecast burn against what the pattern truly burns
// in an average week.
func within(t *testing.T, f Forecast, want, tolerance float64) {
	t.Helper()

	if f.Status != StatusOK {
		t.Fatalf("status %v", f.Status)
	}

	got := sum(f.Demand, 7*24)
	t.Logf("a week burns %.4f, truly %.4f (%.2f×)", got, want, got/want)

	if math.Abs(got-want) > tolerance*want {
		t.Errorf("a week burns %.4f, want %.4f ± %.0f%%", got, want, tolerance*100)
	}
}

func TestProjectBurstyUse(t *testing.T) {
	t.Parallel()

	// A burst of 20 points once a day, at a different hour each day: 1.4 a week.
	within(t, Project(recorded(History, burst(0.2, 7))), 7*0.2, 0.25)
}

func TestProjectSparseUse(t *testing.T) {
	t.Parallel()

	for _, p := range []float64{0.05, 0.1, 0.2} {
		t.Run("", func(t *testing.T) {
			t.Parallel()
			// Two points in an hour that is busy with chance p.
			within(t, Project(recorded(History, sparse(p, 0.02, uint64(p*1000)))), 7*24*p*0.02, 0.25)
		})
	}
}

func TestProjectTwoDaysAWeek(t *testing.T) {
	t.Parallel()

	within(t, Project(recorded(History, mondayThursday)), 2*dailyBurn, 0.25)
}
