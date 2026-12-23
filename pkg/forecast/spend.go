package forecast

import (
	"math"
	"time"
)

// sweepEvery is how often the gateway looks whether a saved reset is due.
const sweepEvery = 5 * time.Minute

// Spend is a saved reset the gateway plans to spend on a limit by itself. It
// takes the used share to nothing and leaves the window's own reset where it
// was.
type Spend struct {
	// AtUsed is the used share it is spent at; from SpendBy on, MinUsed is
	// enough.
	AtUsed, MinUsed float64
	SpendBy         time.Time
	// LostBy is when it is no longer worth spending on this window, and
	// ExpiresAt when it is gone.
	LostBy, ExpiresAt time.Time
	// NextWindow says it waits for the window's own reset, and is spent in the
	// window after it.
	NextWindow bool
}

// due reports whether the gateway spends it at a moment, at a used share.
func (s *Spend) due(used float64, at time.Time) bool {
	if !at.Before(s.LostBy) {
		return false
	}

	return used >= s.AtUsed || (!at.Before(s.SpendBy) && used >= s.MinUsed)
}

// run is a window filling at one edge of the demand's band (z standard
// deviations from the expected), until something empties it.
type run struct {
	z, from, cum, variance float64
	spent                  bool
}

func (r *run) used() float64 {
	return clamp(r.from, r.from+r.cum+r.z*math.Sqrt(r.variance*correlatedHours))
}

// burn adds what an hour's mean and variance use from t to end. Spending a
// reset lifts the block of the window it empties, not a pause.
func (r *run) burn(in Input, mean, variance float64, t, end time.Time) {
	if in.HeldUntil.After(t) && (in.Paused || !r.spent) {
		return
	}

	hours := end.Sub(t).Hours()
	r.cum += mean * hours
	r.variance += variance * hours
}

func (r *run) empty() { r.from, r.cum, r.variance = 0, 0, 0 }

// projectSpend fills the path of a limit with a planned spend: up to it, down
// to nothing, and on to the window's reset (the next window's, when the spend
// waits for it). When it is spent depends on demand, so the band's edges are
// run by themselves: the p90 fills and is spent first, the p10 last, and in
// between the band spans both sides of the drop.
//
// The seat fills at its own learnt pace. The gateway sends a seat it wants
// full more than that, how much more depending on every other seat, so the
// spend is more likely early than late.
func (f *Forecast) projectSpend(in Input, p *profile, s *spread, level float64) {
	reset := nextReset(in)

	stop := reset
	if in.Spend.NextWindow {
		stop = reset.Add(in.Window)
	}

	runs := [3]run{{z: -z90, from: in.Used}, {from: in.Used}, {z: z90, from: in.Used}}
	add := func(at time.Time) {
		low, mid, high := runs[0].used(), runs[1].used(), runs[2].used()
		f.Points = append(f.Points, Point{At: at, P10: min(low, mid, high), P50: mid, P90: max(low, mid, high)})
	}
	add(in.Now)

	waits := in.Spend.NextWindow

	for t := in.Now; t.Before(stop); {
		end := minTime(in.Now.Add((t.Sub(in.Now)/sweepEvery+1)*sweepEvery), stop)
		if t.Before(reset) {
			end = minTime(end, reset)
		}

		mean, variance := f.hour(int(t.Sub(in.Now)/time.Hour), in, p, s, level)
		for i := range runs {
			runs[i].burn(in, mean, variance, t, end)
		}

		t = end

		if waits && t.Equal(reset) {
			waits = false

			add(t)

			for i := range runs {
				runs[i].empty()
			}

			add(t)

			continue
		}

		if !waits {
			f.spend(in.Spend, &runs, t, add)
		}

		// Past the reset it waited for, a run-out is the next window's to say.
		if !t.After(reset) && f.runsOut(&runs, t) && !waits {
			f.addOnce(t, add)

			return
		}

		if t.Sub(in.Now)%time.Hour == 0 || t.Equal(stop) {
			f.addOnce(t, add)
		}
	}
}

// addOnce adds a point at a moment that has none yet.
func (f *Forecast) addOnce(t time.Time, add func(time.Time)) {
	if !f.Points[len(f.Points)-1].At.Equal(t) {
		add(t)
	}
}

// spend empties the runs whose reset is due, with a point either side.
func (f *Forecast) spend(plan *Spend, runs *[3]run, t time.Time, add func(time.Time)) {
	before := *runs

	for i := range runs {
		if r := &runs[i]; !r.spent && plan.due(r.used(), t) {
			r.empty()
			r.spent = true
		}
	}

	if after := *runs; after != before {
		*runs = before
		add(t)

		*runs = after
		add(t)
	}
}

// runsOut notes when the expected and the busy run first reach the limit, and
// reports whether the expected one has. A run already full now is not one.
func (f *Forecast) runsOut(runs *[3]run, t time.Time) bool {
	mid, high := &runs[1], &runs[2]
	if high.from < 1 && high.used() >= 1 && f.MayRunOutAt.IsZero() && f.RunOutAt.IsZero() {
		f.MayRunOutAt = t
	}

	if mid.from >= 1 || mid.used() < 1 {
		return false
	}

	if f.Basis.Kind != "recent" && f.RunOutAt.IsZero() {
		f.RunOutAt = t
		if !f.MayRunOutAt.Before(t) {
			f.MayRunOutAt = time.Time{}
		}
	}

	return true
}
