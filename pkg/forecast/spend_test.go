package forecast

import (
	"math"
	"testing"
	"time"
)

// planned is a limit at `used` burning a point an hour, its window resetting
// at windowReset, with a saved reset to spend at 98%.
func planned(used float64, spend Spend) Input {
	in := recorded(History, flat)
	// The window so far is moved to end where the limit stands: its pace stays.
	for i, s := range in.Samples {
		if s.ResetsAt.Equal(windowReset) {
			in.Samples[i].Used += used - in.Used
		}
	}

	in.Used, in.Window = used, week

	spend.AtUsed, spend.MinUsed = 0.98, 0.25
	in.Spend = &spend

	return in
}

// drops are the moments the p50 falls.
func drops(f Forecast) []time.Time {
	var out []time.Time

	for i := 1; i < len(f.Points); i++ {
		if f.Points[i].P50 < f.Points[i-1].P50-0.01 {
			out = append(out, f.Points[i].At)
		}
	}

	return out
}

func inOrder(t *testing.T, f Forecast) {
	t.Helper()

	for i, p := range f.Points {
		if p.P10 > p.P50 || p.P50 > p.P90 {
			t.Fatalf("band out of order at %v: %+v", p.At, p)
		}

		if i > 0 && p.At.Before(f.Points[i-1].At) {
			t.Fatalf("point %d at %v is before the one before it", i, p.At)
		}
	}
}

func TestProjectSpendsAPlannedReset(t *testing.T) {
	t.Parallel()

	late := Spend{SpendBy: now.Add(60 * time.Hour), LostBy: now.Add(66 * time.Hour), ExpiresAt: now.Add(66 * time.Hour)}
	early := Spend{SpendBy: now.Add(20 * time.Hour), LostBy: now.Add(26 * time.Hour), ExpiresAt: now.Add(26 * time.Hour)}

	tests := []struct {
		name  string
		used  float64
		spend Spend
		// at is when the p50 drops; zero for never.
		at time.Duration
	}{
		{"when it is full", 0.78, late, 20 * time.Hour},
		{"at the next sweep when it is full already", 1, late, sweepEvery},
		{"by its latest moment, though not full", 0.4, early, 20 * time.Hour},
		{"once it is used enough, past its latest moment", 0.02, early, 23 * time.Hour},
		{"never when it is not used enough in time", 0, Spend{
			SpendBy: now.Add(5 * time.Hour), LostBy: now.Add(11 * time.Hour), ExpiresAt: now.Add(11 * time.Hour),
		}, 0},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			f := Project(planned(tt.used, tt.spend))
			inOrder(t, f)

			got := drops(f)
			if tt.at == 0 {
				if len(got) != 0 {
					t.Errorf("drops at %v, want never", got)
				}

				return
			}

			if len(got) != 1 || got[0].Sub(now.Add(tt.at)).Abs() > time.Hour {
				t.Fatalf("drops at %v, want once about %v", got, now.Add(tt.at))
			}

			// The window's own reset stays where it was, and it fills until then.
			last := f.Points[len(f.Points)-1]
			if want := windowReset.Sub(got[0]).Hours() * 0.01; !last.At.Equal(windowReset) || math.Abs(last.P50-want) > 0.05 {
				t.Errorf("ends at %.3f at %v, want %.3f at %v", last.P50, last.At, want, windowReset)
			}

			if !f.RunOutAt.IsZero() || !f.MayRunOutAt.IsZero() {
				t.Errorf("runs out %v, may %v: the reset is spent first", f.RunOutAt, f.MayRunOutAt)
			}
		})
	}
}

// While busy demand would have spent the reset and quiet demand would not, the
// band spans both: the drop is no exact moment.
func TestProjectSpendKeepsABand(t *testing.T) {
	t.Parallel()

	f := Project(planned(0.78, Spend{SpendBy: now.Add(60 * time.Hour), LostBy: now.Add(66 * time.Hour)}))
	at := drops(f)[0]

	var wide time.Duration

	for i := 1; i < len(f.Points); i++ {
		if a, b := f.Points[i-1], f.Points[i]; b.P90-b.P10 > 0.5 && a.P90-a.P10 > 0.5 {
			wide += b.At.Sub(a.At)
		}
	}

	if wide < 2*time.Hour {
		t.Errorf("the band spans the drop at %v for %v, want hours", at, wide)
	}
}

func TestProjectWaitsForTheWindowsOwnReset(t *testing.T) {
	t.Parallel()

	in := planned(1, Spend{
		SpendBy: windowReset.Add(40 * time.Hour), LostBy: windowReset.Add(46 * time.Hour), NextWindow: true,
	})
	in.HeldUntil = windowReset

	f := Project(in)
	inOrder(t, f)

	got := drops(f)
	if len(got) != 2 || !got[0].Equal(windowReset) || !got[1].Equal(windowReset.Add(40*time.Hour)) {
		t.Fatalf("drops at %v, want at the reset and forty hours after", got)
	}

	if last := f.Points[len(f.Points)-1]; !last.At.Equal(windowReset.Add(week)) {
		t.Errorf("ends at %v, want at the next window's reset", last.At)
	}

	// Run out before the reset it waits for, it says so and still goes on.
	in = planned(0.8, *in.Spend)
	if f = Project(in); f.RunOutAt.Sub(now.Add(20*time.Hour)).Abs() > time.Hour || len(drops(f)) != 2 {
		t.Errorf("runs out %v with drops %v, want in twenty hours and both drops", f.RunOutAt, drops(f))
	}
}

// Spending a reset lifts the block of the window it empties.
func TestProjectSpendLiftsABlock(t *testing.T) {
	t.Parallel()

	in := planned(1, Spend{SpendBy: now.Add(time.Hour), LostBy: now.Add(7 * time.Hour)})
	in.HeldUntil = windowReset

	if last := Project(in).Points; last[len(last)-1].P50 < 0.5 {
		t.Errorf("ends at %.3f, want it filling again", last[len(last)-1].P50)
	}
}

// A saved reset spent leaves the window's reset where it was. It is a new
// start, not burn taken back, and does not bend what is learnt.
func TestProjectReadsASpentResetInTheHistory(t *testing.T) {
	t.Parallel()

	in := recorded(History, workday)
	want := sum(Project(in).Demand, 24)

	spentAt, fall := now.Add(-20*time.Hour), 0.0
	for i, s := range in.Samples {
		if s.At.Before(spentAt) {
			fall = s.Used

			continue
		}

		in.Samples[i].Used -= fall
	}

	// A window as full as the gateway fills it before it spends one.
	for i, s := range in.Samples {
		if s.At.Before(spentAt) && s.ResetsAt.Equal(windowReset) {
			in.Samples[i].Used += 0.9 - fall
		}
	}

	in.Used -= fall
	if got := sum(Project(in).Demand, 24); math.Abs(got-want) > 0.1*want {
		t.Errorf("the next day burns %.4f, want %.4f as without the spend", got, want)
	}

	obs, _ := observe([]Sample{
		{At: now.Add(-time.Hour), Used: 0.98, ResetsAt: windowReset},
		{At: now, Used: 0.03, ResetsAt: windowReset},
	}, 0.03, windowReset, now.Add(-day), now)
	if len(obs) != 1 || !near(obs[0].rate, 0.03) {
		t.Errorf("observed %+v, want the three points since the spend", obs)
	}
}

// A pause stops traffic, not the sweep: what is used is spent by the latest
// moment, and nothing is used after.
func TestProjectSpendsAPausedAccountsReset(t *testing.T) {
	t.Parallel()

	in := planned(0.4, Spend{SpendBy: now.Add(20 * time.Hour), LostBy: now.Add(26 * time.Hour)})
	in.HeldUntil, in.Paused = now.Add(100*365*day), true

	f := Project(in)
	if got := drops(f); len(got) != 1 || !got[0].Equal(now.Add(20*time.Hour)) {
		t.Fatalf("drops at %v, want in twenty hours", got)
	}

	if last := f.Points[len(f.Points)-1]; last.P90 != 0 {
		t.Errorf("ends at %+v, want nothing used while paused", last)
	}
}
