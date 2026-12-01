package forecast

import (
	"math"
	"testing"
	"time"
)

// now is a Saturday noon, UTC.
var now = time.Date(2026, 9, 26, 12, 0, 0, 0, time.UTC)

const (
	day  = 24 * time.Hour
	week = 7 * day
	// workBurn is the clean cycle's burn in a working hour: 0.4 points.
	workBurn = 0.004
	// dailyBurn is a day of the clean cycle: eight working hours.
	dailyBurn = 8 * workBurn
)

// windowReset is where the history's weekly windows reset: three days ahead.
var windowReset = now.Add(3 * day)

// workday burns workBurn an hour from nine to five, UTC, every day.
func workday(t time.Time) float64 {
	if h := t.UTC().Hour(); h >= 9 && h < 17 {
		return workBurn
	}

	return 0
}

// spikeDay is the clean cycle with one day at ten times its burn, a week
// back: the same hours of the week as the day ahead, where it would bite.
func spikeDay(t time.Time) float64 {
	if !t.Before(now.Add(-week)) && t.Before(now.Add(-week+day)) {
		return 10 * workday(t)
	}

	return workday(t)
}

// heavier is the clean cycle at twice its burn for the last twelve hours.
func heavier(t time.Time) float64 {
	if !t.Before(now.Add(-12 * time.Hour)) {
		return 2 * workday(t)
	}

	return workday(t)
}

func flat(time.Time) float64 { return 0.01 }

func idle(time.Time) float64 { return 0 }

// record builds the samples a limit leaves over `span` before now, one each
// quarter hour, burning rate(t) an hour, in weekly windows that reset at
// windowReset less whole weeks. It returns them and the share used now.
func record(span time.Duration, rate func(time.Time) float64) ([]Sample, float64) {
	return recordUntil(now, span, rate)
}

// recordUntil is record ending at `end` rather than now. Each sample carries
// its window's reset, as a provider reports it.
func recordUntil(end time.Time, span time.Duration, rate func(time.Time) float64) ([]Sample, float64) {
	const step = 15 * time.Minute

	// Which window a moment is in, counted back from windowReset: the reset
	// instant itself starts the next one.
	windowOf := func(t time.Time) int64 {
		return int64(math.Ceil(float64(windowReset.Sub(t))/float64(week))) - 1
	}

	var (
		samples []Sample
		used    float64
	)

	start := end.Add(-span)
	window := windowOf(start)

	for t := start; t.Before(end); t = t.Add(step) {
		if w := windowOf(t); w != window {
			window, used = w, 0
		}

		resets := windowReset.Add(-time.Duration(window) * week)
		samples = append(samples, Sample{At: t, Used: used, ResetsAt: resets})
		used += rate(t) * step.Hours()
	}

	return samples, used
}

// recorded is a limit with `span` of history at `rate`, resetting at windowReset.
func recorded(span time.Duration, rate func(time.Time) float64) Input {
	samples, used := record(span, rate)

	return Input{Now: now, Used: used, ResetsAt: windowReset, Samples: samples, Horizon: week}
}

// sum adds up the first n hours of burn.
func sum(burn []float64, n int) float64 {
	total := 0.0
	for _, b := range burn[:n] {
		total += b
	}

	return total
}

func TestProject(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		in    func() Input
		check func(t *testing.T, f Forecast)
	}{
		{"follows a clean daily cycle", func() Input { return recorded(History, workday) }, followsCycle},
		{"barely moves for one ten-times day", func() Input { return recorded(History, spikeDay) }, ignoresSpike},
		{"follows a heavier last twelve hours, within its clamp", func() Input { return recorded(History, heavier) }, followsLevel},
		{"starts cold from a few hours, at their level", func() Input { return recorded(8*time.Hour, flat) }, startsCold},
		{"makes no forecast from too few hours", func() Input { return recorded(4*time.Hour, flat) }, tooFew},
		{"makes no forecast for an idle account, and burns nothing", func() Input { return recorded(3*day, idle) }, idles},
		{"stops its path at a reset partway", resetPartway, stopsAtReset},
		{"holds a paused account level", paused, holdsLevel},
		{"spreads a rise over a gap in its samples", gapped, bridgesGap},
		{"runs out partway through the day's work", nearlySpent, runsOut},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			tt.check(t, Project(tt.in()))
		})
	}
}

func followsCycle(t *testing.T, f Forecast) {
	t.Helper()

	if f.Status != StatusOK || f.Basis.Kind != "weekly" || f.Basis.Weeks < 3.9 {
		t.Fatalf("status %v basis %+v", f.Status, f.Basis)
	}

	for i := range 48 {
		at := now.Add(time.Duration(i) * time.Hour)
		if want := workday(at); math.Abs(f.Demand[i]-want) > 0.2*workBurn {
			t.Errorf("hour %s burns %.5f, want %.5f", at.Format("Mon 15h"), f.Demand[i], want)
		}
	}

	if sum(f.Variance, 24) <= 0 {
		t.Errorf("no spread to the day ahead")
	}
}

func ignoresSpike(t *testing.T, f Forecast) {
	t.Helper()

	got := sum(f.Demand, 24)
	t.Logf("next day burns %.4f against %.4f", got, dailyBurn)

	if math.Abs(got-dailyBurn) > 0.15*dailyBurn {
		t.Errorf("next day burns %.4f, want about %.4f", got, dailyBurn)
	}
}

func followsLevel(t *testing.T, f Forecast) {
	t.Helper()

	got := sum(f.Demand, 24) / dailyBurn
	t.Logf("next day at %.2f times the profile", got)

	if got < 1.3 || got > levelMax {
		t.Errorf("next day at %.2f times the profile, want between 1.3 and %v", got, levelMax)
	}
}

func startsCold(t *testing.T, f Forecast) {
	t.Helper()

	if f.Status != StatusOK || f.Basis.Kind != "recent" {
		t.Fatalf("status %v basis %+v", f.Status, f.Basis)
	}

	if math.Abs(f.Demand[20]-0.01) > 0.001 {
		t.Errorf("an unseen hour burns %.4f, want the level seen, 0.01", f.Demand[20])
	}
}

func tooFew(t *testing.T, f Forecast) {
	t.Helper()

	if f.Status != StatusInsufficient || f.Points != nil {
		t.Errorf("status %v with %d points", f.Status, len(f.Points))
	}
}

func idles(t *testing.T, f Forecast) {
	t.Helper()

	if f.Status != StatusIdle || f.Points != nil || len(f.Demand) != 168 || sum(f.Demand, 168) != 0 {
		t.Errorf("status %v, %d points, burn %v", f.Status, len(f.Points), sum(f.Demand, len(f.Demand)))
	}
}

// resetAt is half past ten tonight.
var resetAt = now.Add(10*time.Hour + 30*time.Minute)

func resetPartway() Input {
	in := recorded(History, workday)
	in.ResetsAt = resetAt

	return in
}

func stopsAtReset(t *testing.T, f Forecast) {
	t.Helper()

	start, last := f.Points[0], f.Points[len(f.Points)-1]
	if !last.At.Equal(resetAt) || len(f.Points) != 12 || !f.RunOutAt.IsZero() {
		t.Errorf("%d points ending %v, run out %v", len(f.Points), last.At, f.RunOutAt)
	}

	// The day's work to five o'clock: five hours of it.
	if math.Abs(last.P50-start.P50-5*workBurn) > workBurn {
		t.Errorf("at the reset %.4f, want %.4f", last.P50, start.P50+5*workBurn)
	}

	if !(last.P10 <= last.P50 && last.P50 <= last.P90) {
		t.Errorf("band %+v out of order", last)
	}
}

func paused() Input {
	in := recorded(History, workday)
	in.HeldUntil = now.Add(100 * 365 * day)

	return in
}

func holdsLevel(t *testing.T, f Forecast) {
	t.Helper()

	// Its user's demand does not stop; it moves to other seats (the pool's
	// concern). The seat itself holds level and does not run out.
	if sum(f.Demand, 24) <= 0 || !f.RunOutAt.IsZero() || !f.MayRunOutAt.IsZero() {
		t.Errorf("paused demands %v, runs out %v, may %v", sum(f.Demand, 24), f.RunOutAt, f.MayRunOutAt)
	}

	for _, p := range f.Points {
		if p.P50 != f.Points[0].P50 || p.P90 != f.Points[0].P50 {
			t.Fatalf("paused point %+v, want level at %.4f", p, f.Points[0].P50)
		}
	}
}

func gapped() Input {
	in := recorded(History, workday)
	from, to := now.Add(-13*day), now.Add(-10*day)

	var kept []Sample

	for _, s := range in.Samples {
		if s.At.Before(from) || !s.At.Before(to) {
			kept = append(kept, s)
		}
	}

	in.Samples = kept

	return in
}

func bridgesGap(t *testing.T, f Forecast) {
	t.Helper()

	if f.Status != StatusOK {
		t.Fatalf("status %v", f.Status)
	}

	if got := sum(f.Demand, 24); math.Abs(got-dailyBurn) > 0.2*dailyBurn {
		t.Errorf("next day burns %.4f, want about %.4f", got, dailyBurn)
	}
}

// nearlySpent is the clean history with its current window lifted to end at 99%.
func nearlySpent() Input {
	in := recorded(History, workday)
	lift := 0.99 - in.Used

	for i, s := range in.Samples {
		if !s.At.Before(windowReset.Add(-week)) {
			in.Samples[i].Used += lift
		}
	}

	in.Used = 0.99

	return in
}

func runsOut(t *testing.T, f Forecast) {
	t.Helper()

	// A point left at 0.4 points an hour: two and a half hours.
	if want := now.Add(150 * time.Minute); f.RunOutAt.Sub(want).Abs() > 20*time.Minute {
		t.Errorf("runs out %v, want about %v", f.RunOutAt, want)
	}

	if last := f.Points[len(f.Points)-1]; !last.At.Equal(f.RunOutAt) || last.P50 != 1 {
		t.Errorf("path ends %+v", last)
	}

	if !f.MayRunOutAt.IsZero() && !f.MayRunOutAt.Before(f.RunOutAt) {
		t.Errorf("may run out %v after run out %v", f.MayRunOutAt, f.RunOutAt)
	}
}

func TestWeightedQuantile(t *testing.T) {
	t.Parallel()

	if got := weightedQuantile([]float64{3, 1, 2}, []float64{1, 1, 1}, 0.5); got != 2 {
		t.Errorf("median = %v", got)
	}

	if got := weightedQuantile([]float64{1, 10}, []float64{3, 1}, 0.5); got != 1 {
		t.Errorf("weighted median = %v", got)
	}
}
