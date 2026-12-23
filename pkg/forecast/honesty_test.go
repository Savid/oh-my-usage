package forecast

import (
	"math"
	"testing"
	"time"
)

// A 5-hour window with no reset reported, or one just passed, never projects
// past one window: it cannot run longer than that.
func TestProjectStopsAtTheWindowWithoutAReset(t *testing.T) {
	t.Parallel()

	const window = 5 * time.Hour

	for _, resetsAt := range []time.Time{{}, now.Add(-time.Minute), now.Add(-12 * time.Hour)} {
		samples, used := record(History, flat)
		in := Input{Now: now, Used: used, ResetsAt: resetsAt, Window: window, Samples: samples, Horizon: week}
		f := Project(in)

		last := f.Points[len(f.Points)-1]
		if last.At.After(now.Add(window)) {
			t.Errorf("reset %v: path runs to %v, past one window", resetsAt, last.At)
		}

		if !f.RunOutAt.IsZero() && f.RunOutAt.After(now.Add(window)) {
			t.Errorf("reset %v: runs out %v, past one window", resetsAt, f.RunOutAt)
		}
	}

	// A reset passed twelve hours ago rolls on to the next one, three hours out.
	samples, used := record(History, flat)
	f := Project(Input{Now: now, Used: used, ResetsAt: now.Add(-12 * time.Hour), Window: window, Samples: samples, Horizon: week})

	if last := f.Points[len(f.Points)-1]; !last.At.Equal(now.Add(3 * time.Hour)) {
		t.Errorf("rolled reset ends the path at %v, want %v", last.At, now.Add(3*time.Hour))
	}
}

// Two samples three weeks apart are not three weeks of history.
func TestProjectDoesNotObserveAGap(t *testing.T) {
	t.Parallel()

	f := Project(Input{
		Now: now, Used: 0.4, ResetsAt: windowReset, Horizon: week,
		Samples: []Sample{{At: now.Add(-21 * day), Used: 0.1}},
	})

	if f.Status != StatusInsufficient || f.Basis.Hours != 0 || f.Basis.Kind != "recent" {
		t.Errorf("status %v, basis %+v; want no forecast from no observed hours", f.Status, f.Basis)
	}
}

// A few hours of steady use is too thin to be sure of a run-out: it may run
// out, and its band shows how unsure.
func TestProjectIsUnsureFromAFewHours(t *testing.T) {
	t.Parallel()

	samples, _ := record(6*time.Hour+30*time.Minute, func(time.Time) float64 { return 0.02 })
	f := Project(Input{Now: now, Used: 0.2, ResetsAt: now.Add(3 * day), Samples: samples, Horizon: week})

	if f.Status != StatusOK || f.Basis.Kind != "recent" {
		t.Fatalf("status %v, basis %+v", f.Status, f.Basis)
	}

	if !f.RunOutAt.IsZero() || f.MayRunOutAt.IsZero() {
		t.Errorf("runs out %v, may %v; want only a may", f.RunOutAt, f.MayRunOutAt)
	}

	if last := f.Points[len(f.Points)-1]; last.P10 >= 1 || last.P90-last.P10 < 0.1 {
		t.Errorf("band at the end %+v; want a wide one, short of certain", last)
	}
}

// At ten to five, the hour ahead is mostly the idle hour after five, not
// the busy one it starts in.
func TestProjectReadsTheHoursAheadOnTheClock(t *testing.T) {
	t.Parallel()

	at := now.Add(4*time.Hour + 50*time.Minute)
	samples, used := recordUntil(at, History, workday)
	f := Project(Input{Now: at, Used: used, ResetsAt: windowReset, Samples: samples, Horizon: week})

	// Ten minutes of work in the hour ahead, blurred a little by samples that
	// straddle five o'clock: far from a working hour's burn.
	if f.Demand[0] > workBurn/3 {
		t.Errorf("the hour from 16:50 burns %.5f, want about %.5f, not a working hour's %.5f", f.Demand[0], workBurn/6, workBurn)
	}
}

// A fall with no new reset is the provider correcting itself, not a new
// window: it is not burn. A real reset counts the climb since it.
func TestProjectReadsResetsFromTheirTimes(t *testing.T) {
	t.Parallel()

	samples, used := record(History, workday)

	// Yesterday at noon the provider marked the share down five points, the reset unchanged.
	corrected := make([]Sample, len(samples))
	for i, s := range samples {
		corrected[i] = s
		if !s.At.Before(now.Add(-day)) {
			corrected[i].Used -= 0.05
		}
	}

	f := Project(Input{Now: now, Used: used - 0.05, ResetsAt: windowReset, Samples: corrected, Horizon: week})
	if got := sum(f.Demand, 24); math.Abs(got-dailyBurn) > 0.15*dailyBurn {
		t.Errorf("after a correction the next day burns %.4f, want about %.4f", got, dailyBurn)
	}

	// A reset an hour ago, its sample already at four points: the climb since
	// the reset is burn.
	reset := now.Add(-time.Hour)
	climb := []Sample{
		{At: reset.Add(-30 * time.Minute), Used: 0.9, ResetsAt: reset},
		{At: reset.Add(30 * time.Minute), Used: 0.04, ResetsAt: reset.Add(week)},
	}
	obs, _ := observe(climb, 0.04, reset.Add(week), now.Add(-History), reset.Add(30*time.Minute))

	total := 0.0
	for _, o := range obs {
		total += o.rate
	}

	if total < 0.03 {
		t.Errorf("the climb after a reset counts %.3f, want the four points since it", total)
	}
}

// A held account's own path is level, but its users' demand is unchanged:
// it moves to other seats.
func TestProjectKeepsAHeldAccountsDemand(t *testing.T) {
	t.Parallel()

	in := recorded(History, workday)
	free := Project(in)
	in.HeldUntil = now.Add(100 * 365 * day)
	held := Project(in)

	if sum(held.Demand, 168) != sum(free.Demand, 168) || sum(held.Demand, 168) == 0 {
		t.Errorf("held demand %.4f, free %.4f; want the same", sum(held.Demand, 168), sum(free.Demand, 168))
	}

	if last := held.Points[len(held.Points)-1]; last.P50 != in.Used {
		t.Errorf("held path ends at %.4f, want level at %.4f", last.P50, in.Used)
	}
}

// Some providers move the reported reset at every read. The share did not
// fall, so no window ended, and what was used before is not burnt again.
func TestProjectReadsAMovingReset(t *testing.T) {
	t.Parallel()

	in := recorded(History, workday)
	want := sum(Project(in).Demand, 24)

	for i := range in.Samples {
		in.Samples[i].ResetsAt = in.Samples[i].ResetsAt.Add(time.Duration(i%3) * 2 * time.Minute)
	}

	if got := sum(Project(in).Demand, 24); math.Abs(got-want) > 0.05*want {
		t.Errorf("the next day burns %.4f, want %.4f as with a still reset", got, want)
	}
}
