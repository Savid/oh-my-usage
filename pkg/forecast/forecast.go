// Package forecast projects how a usage window fills: from a limit's recorded
// usage it learns the burn of each hour of the week, corrects it by how the
// last hours ran, and projects the window's share to its reset with a p10 to
// p90 band. It also simulates a pool of seats sharing one demand, to say how
// much capacity resets unused and whether the pool runs dry. It is pure:
// callers pass the clock in.
//
// The method follows Taylor's exponentially weighted intraweek and intraday
// profiles (https://users.ox.ac.uk/~mast0315/MultSeasExpWtdMethods.pdf),
// with a robust (winsorised) estimator in place of a plain average so that
// one unusual day cannot drag a profile (Gelper, Fried and Croux on robust
// Holt-Winters), and empirical-Bayes partial pooling of sparse hours towards
// the hour of day and the overall level (as in TSB-HB,
// https://arxiv.org/abs/2511.12749).
package forecast

import (
	"math"
	"slices"
	"time"
)

// Tuning. Each is a judgement about the data omp reports; the tests pin the
// behaviour they buy.
const (
	// History is how far back a limit's samples are read: four weeks gives
	// each hour of the week up to four observations.
	History = 28 * 24 * time.Hour

	// decayHalfLife weights a week of history half as much as the week after
	// it: last week counts most and a month ago fades to a sixteenth.
	decayHalfLife = 7 * 24 * time.Hour

	// resetDrop is a fall in the used share large enough to be the window
	// resetting rather than the provider rounding.
	resetDrop = 0.02

	// minCover is how much of an hour samples must span for it to be an
	// observation of that hour's burn.
	minCover = 0.5

	// minUsableHours is how much observed history a forecast needs at all.
	minUsableHours = 6.0

	// idleBurn is a share per hour below which the history counts as no use.
	idleBurn = 1e-4

	// maxWeightShare caps any one observation's say in a weighted median, so
	// that last week alone never decides an hour.
	maxWeightShare = 0.4

	// winsorK clips an observation this many robust standard deviations from
	// the median: a spike day counts as a busy day, not as ten.
	winsorK = 2.5

	// madScale turns a median absolute deviation into a standard deviation.
	madScale = 1.4826

	// hourOfWeekPrior and hourOfDayPrior are pseudo-observations: an hour of
	// the week with two weeks of evidence is half its own and half its hour of
	// the day; an hour of the day with three days is half its own and half the
	// overall level.
	hourOfWeekPrior = 2.0
	hourOfDayPrior  = 3.0

	// recentWindow and recentHalfLife define the recent level: the last
	// twelve hours, the latest six counting most.
	recentWindow   = 12 * time.Hour
	recentHalfLife = 6 * time.Hour

	// levelPrior is hours of recent evidence that count as much as the
	// profile: four hours move the level halfway to what they show.
	levelPrior = 4.0

	// levelMin and levelMax bound how far the recent level may scale the
	// profile, so one burst cannot swing the forecast.
	levelMin = 0.5
	levelMax = 2.0

	// levelFloor keeps the level's ratio finite when the profile expects
	// almost nothing: a twentieth of a point an hour.
	levelFloor = 0.0005

	// correlatedHours is how many neighbouring hours move together: busy
	// hours come in sessions, so the band widens as if hours were drawn in
	// blocks of this many rather than one by one.
	correlatedHours = 6.0

	// z90 is the standard normal's 90th percentile.
	z90 = 1.2816

	// minResiduals is how many residuals an hour of the day needs for its own
	// spread; with fewer it takes the spread of all hours.
	minResiduals = 5

	hoursPerDay  = 24
	hoursPerWeek = 7 * hoursPerDay
)

// Sample is a limit's used share at a moment.
type Sample struct {
	At   time.Time
	Used float64
}

// Input is one limit to forecast.
type Input struct {
	Now time.Time
	// Used is the share used now.
	Used float64
	// ResetsAt is zero when the provider gave no reset time.
	ResetsAt time.Time
	// Samples are the limit's recorded usage, in any order. Those older than
	// History are ignored.
	Samples []Sample
	// HeldUntil is when the account takes traffic again; zero when it is not
	// held. A pause is a deadline far ahead.
	HeldUntil time.Time
	// Horizon is how far ahead the hourly burn is wanted, for a pool. The path
	// stops at the reset or the horizon, whichever is first.
	Horizon time.Duration
}

// Status says whether a forecast could be made.
type Status int

const (
	// StatusOK is a forecast.
	StatusOK Status = iota
	// StatusIdle is a limit with no use in its history: it is heading
	// nowhere, and its burn is zero.
	StatusIdle
	// StatusInsufficient is too little history to forecast from.
	StatusInsufficient
)

// Basis names what a forecast rests on.
type Basis struct {
	// Kind is "weekly" with a week or more of history (an hour-of-week
	// profile), "daily" with a day or more (mostly the hour of day), else
	// "recent".
	Kind string
	// Weeks is how far back the history reaches, in weeks.
	Weeks float64
	// Hours is how many hours of it were observed.
	Hours float64
}

// Point is the projected share at a moment, with its band.
type Point struct {
	At            time.Time
	P10, P50, P90 float64
}

// Forecast is where a limit is heading.
type Forecast struct {
	Status Status
	Basis  Basis
	// Points run from now to the reset or the horizon, ending early at the
	// moment the p50 reaches 100%. Shares stop at 1.
	Points []Point
	// RunOutAt is when the p50 reaches 100% before the reset; zero if not.
	RunOutAt time.Time
	// MayRunOutAt is when the p90 reaches 100% before the reset, when the p50
	// does not or does later; zero if not.
	MayRunOutAt time.Time
	// Burn is the expected burn, as a share, of each hour from now over the
	// horizon, ignoring the reset and the limit's cap: the demand on it.
	Burn []float64
	// Low and High scale Burn to its p10 and p90 over the horizon.
	Low, High float64
}

// observation is one hour of history: when it started and its burn rate.
type observation struct {
	start  time.Time
	rate   float64
	weight float64
}

// Project forecasts a limit.
func Project(in Input) Forecast {
	from := in.Now.Add(-History)
	obs, hours, first := observe(in.Samples, in.Used, from, in.Now)

	out := Forecast{Status: StatusInsufficient, Basis: basis(in.Now, first, hours)}
	if hours < minUsableHours {
		return out
	}

	total := 0.0
	for _, o := range obs {
		total += o.rate
	}

	if total/float64(len(obs)) < idleBurn {
		out.Status = StatusIdle
		out.Burn = make([]float64, hoursAhead(in.Horizon))

		return out
	}

	profile := buildProfile(obs)
	level := recentLevel(obs, profile, in.Now)
	spread := residualSpread(obs, profile)

	out.Status = StatusOK
	out.project(in, profile, spread, level)

	return out
}

// hoursAhead is how many whole hours cover a horizon.
func hoursAhead(horizon time.Duration) int {
	return max(1, int(math.Ceil(horizon.Hours())))
}

func basis(now, first time.Time, hours float64) Basis {
	b := Basis{Kind: "recent", Hours: math.Round(hours*10) / 10}
	if first.IsZero() {
		return b
	}

	span := now.Sub(first)
	b.Weeks = math.Round(span.Hours()/float64(hoursPerWeek)*10) / 10

	switch {
	case span >= 7*24*time.Hour:
		b.Kind = "weekly"
	case span >= 24*time.Hour:
		b.Kind = "daily"
	}

	return b
}

// observe turns samples into hourly burn: each rise in the used share spread
// evenly over the time between its two samples, a fall that is a reset
// counted as a climb from nothing, and each clock hour that samples span for
// at least minCover an observation of its rate. It returns the
// observations, how many hours they span, and the first sample's time.
func observe(samples []Sample, used float64, from, now time.Time) ([]observation, float64, time.Time) {
	kept := make([]Sample, 0, len(samples)+1)
	for _, s := range samples {
		if !s.At.Before(from) && !s.At.After(now) {
			kept = append(kept, s)
		}
	}

	slices.SortFunc(kept, func(a, b Sample) int { return a.At.Compare(b.At) })

	if len(kept) == 0 || kept[len(kept)-1].At.Before(now) {
		kept = append(kept, Sample{At: now, Used: used})
	}

	if len(kept) < 2 {
		return nil, 0, time.Time{}
	}

	start := kept[0].At.Truncate(time.Hour)
	bins := int(now.Sub(start)/time.Hour) + 1
	burn := make([]float64, bins)
	cover := make([]float64, bins)

	for i := 1; i < len(kept); i++ {
		a, b := kept[i-1], kept[i]

		gap := b.At.Sub(a.At).Hours()
		if gap <= 0 {
			continue
		}

		rise := b.Used - a.Used
		if rise < -resetDrop {
			// The window reset between the two: it climbed from nothing.
			rise = b.Used
		}

		rise = max(0, rise)

		for t := a.At; t.Before(b.At); {
			bin := int(t.Sub(start) / time.Hour)
			end := start.Add(time.Duration(bin+1) * time.Hour)
			end = minTime(end, b.At)
			span := end.Sub(t).Hours()
			burn[bin] += rise * span / gap
			cover[bin] += span
			t = end
		}
	}

	obs := make([]observation, 0, bins)
	hours := 0.0

	for i := range bins {
		hours += cover[i]
		if cover[i] < minCover {
			continue
		}

		at := start.Add(time.Duration(i) * time.Hour)
		age := now.Sub(at.Add(30 * time.Minute))
		obs = append(obs, observation{
			start:  at,
			rate:   burn[i] / cover[i],
			weight: math.Exp2(-age.Hours() / decayHalfLife.Hours()),
		})
	}

	return obs, hours, kept[0].At
}

func minTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}

	return b
}

// hourOfWeek numbers the hours of the week from Sunday midnight UTC.
func hourOfWeek(t time.Time) int {
	t = t.UTC()

	return int(t.Weekday())*hoursPerDay + t.Hour()
}

// profile is the expected burn of each hour of the week.
type profile [hoursPerWeek]float64

func (p *profile) at(t time.Time) float64 { return p[hourOfWeek(t)] }

// buildProfile estimates each hour of the week's burn from the same hour in
// past weeks, robustly and with decaying weight, pulled towards its hour of
// the day in proportion to how little evidence it has; and each hour of the
// day towards the overall level the same way.
func buildProfile(obs []observation) *profile {
	all := make([]float64, len(obs))
	allW := make([]float64, len(obs))

	var (
		byDay   [hoursPerDay][]float64
		byDayW  [hoursPerDay][]float64
		byWeek  [hoursPerWeek][]float64
		byWeekW [hoursPerWeek][]float64
	)

	for i, o := range obs {
		all[i], allW[i] = o.rate, o.weight
		d, w := o.start.UTC().Hour(), hourOfWeek(o.start)
		byDay[d] = append(byDay[d], o.rate)
		byDayW[d] = append(byDayW[d], o.weight)
		byWeek[w] = append(byWeek[w], o.rate)
		byWeekW[w] = append(byWeekW[w], o.weight)
	}

	overall, _ := robustMean(all, allW)

	var day [hoursPerDay]float64

	for d := range hoursPerDay {
		mean, n := robustMean(byDay[d], byDayW[d])
		day[d] = shrink(mean, n, overall, hourOfDayPrior)
	}

	p := new(profile)
	for w := range hoursPerWeek {
		mean, n := robustMean(byWeek[w], byWeekW[w])
		p[w] = shrink(mean, n, day[w%hoursPerDay], hourOfWeekPrior)
	}

	return p
}

// shrink pulls an estimate with n effective observations towards a prior
// worth `prior` observations.
func shrink(estimate, n, toward, prior float64) float64 {
	return (n*estimate + prior*toward) / (n + prior)
}

// robustMean is a weighted mean of values clipped to within winsorK robust
// standard deviations of their weighted median, with the effective number of
// observations (Kish) behind it.
func robustMean(values, weights []float64) (mean, n float64) {
	if len(values) == 0 {
		return 0, 0
	}

	capped := capWeights(weights)
	median := weightedQuantile(values, capped, 0.5)

	deviations := make([]float64, len(values))
	for i, v := range values {
		deviations[i] = math.Abs(v - median)
	}

	limit := winsorK * madScale * weightedQuantile(deviations, capped, 0.5)

	var sum, sumW, sumW2 float64

	for i, v := range values {
		v = min(max(v, median-limit), median+limit)
		sum += capped[i] * v
		sumW += capped[i]
		sumW2 += capped[i] * capped[i]
	}

	if sumW == 0 {
		return 0, 0
	}

	return sum / sumW, sumW * sumW / sumW2
}

// capWeights keeps any one weight to maxWeightShare of the total, when there
// are enough to share it.
func capWeights(weights []float64) []float64 {
	out := slices.Clone(weights)
	if len(out) < 3 {
		return out
	}

	total := 0.0
	for _, w := range out {
		total += w
	}

	for i, w := range out {
		out[i] = min(w, maxWeightShare*total)
	}

	return out
}

// weightedQuantile is the value below which a share q of the weight lies.
func weightedQuantile(values, weights []float64, q float64) float64 {
	order := make([]int, len(values))
	for i := range order {
		order[i] = i
	}

	slices.SortFunc(order, func(a, b int) int {
		switch {
		case values[a] < values[b]:
			return -1
		case values[a] > values[b]:
			return 1
		}

		return 0
	})

	total := 0.0
	for _, w := range weights {
		total += w
	}

	acc := 0.0
	for _, i := range order {
		acc += weights[i]
		if acc >= q*total {
			return values[i]
		}
	}

	return values[order[len(order)-1]]
}

// recentLevel compares the burn of the last recentWindow with what the
// profile expected of those hours, the latest counting most, and returns the
// ratio shrunk towards 1 by how little of it was observed, kept between
// levelMin and levelMax.
func recentLevel(obs []observation, p *profile, now time.Time) float64 {
	var actual, expected, weight, hours float64

	for _, o := range obs {
		age := now.Sub(o.start.Add(30 * time.Minute))
		if age > recentWindow {
			continue
		}

		w := math.Exp2(-age.Hours() / recentHalfLife.Hours())
		actual += w * o.rate
		expected += w * p.at(o.start)
		weight += w
		hours++
	}

	if weight == 0 {
		return 1
	}

	ratio := (actual/weight + levelFloor) / (expected/weight + levelFloor)

	return min(levelMax, max(levelMin, shrink(ratio, hours, 1, levelPrior)))
}

// spread is the standard deviation of each hour of the day's burn about the
// profile.
type spread [hoursPerDay]float64

// residualSpread reads each hour of the day's spread from the 10th and 90th
// percentiles of its residuals, or all hours' when it has few.
func residualSpread(obs []observation, p *profile) *spread {
	var (
		byDay  [hoursPerDay][]float64
		byDayW [hoursPerDay][]float64
		all    []float64
		allW   []float64
	)

	for _, o := range obs {
		r := o.rate - p.at(o.start)
		d := o.start.UTC().Hour()
		byDay[d] = append(byDay[d], r)
		byDayW[d] = append(byDayW[d], o.weight)
		all = append(all, r)
		allW = append(allW, o.weight)
	}

	sigma := func(values, weights []float64) float64 {
		return (weightedQuantile(values, weights, 0.9) - weightedQuantile(values, weights, 0.1)) / (2 * z90)
	}

	global := sigma(all, allW)
	s := new(spread)

	for d := range hoursPerDay {
		s[d] = global
		if len(byDay[d]) >= minResiduals {
			s[d] = sigma(byDay[d], byDayW[d])
		}
	}

	return s
}

// project fills the hourly burn, the path and its band, and the run-out.
func (f *Forecast) project(in Input, p *profile, s *spread, level float64) {
	steps := hoursAhead(in.Horizon)
	f.Burn = make([]float64, steps)
	variance := make([]float64, steps)

	for i := range steps {
		t := in.Now.Add(time.Duration(i) * time.Hour)
		open := 1.0

		if in.HeldUntil.After(t) {
			open = max(0, 1-in.HeldUntil.Sub(t).Hours())
		}

		f.Burn[i] = max(0, p.at(t)*level*open)
		sd := s[t.UTC().Hour()] * level * open
		variance[i] = sd * sd
	}

	stop := in.Now.Add(time.Duration(steps) * time.Hour)
	if !in.ResetsAt.IsZero() && in.ResetsAt.After(in.Now) && in.ResetsAt.Before(stop) {
		stop = in.ResetsAt
	}

	f.Points = []Point{{At: in.Now, P10: in.Used, P50: in.Used, P90: in.Used}}

	var cum, cumVar float64

	for i := range steps {
		t := in.Now.Add(time.Duration(i) * time.Hour)
		if !t.Before(stop) {
			break
		}

		share := min(1.0, stop.Sub(t).Hours())
		before := in.Used + cum
		cum += f.Burn[i] * share
		cumVar += variance[i] * share
		end := t.Add(time.Duration(share * float64(time.Hour)))
		half := z90 * math.Sqrt(cumVar*correlatedHours)

		p90 := in.Used + cum + half
		if f.MayRunOutAt.IsZero() && p90 >= 1 && in.Used < 1 {
			f.MayRunOutAt = crossing(t, end, before+half, p90)
		}

		if in.Used+cum >= 1 && in.Used < 1 {
			f.RunOutAt = crossing(t, end, before, in.Used+cum)
			f.Points = append(f.Points, Point{At: f.RunOutAt, P10: clamp(in.Used, in.Used+cum-half), P50: 1, P90: 1})

			break
		}

		f.Points = append(f.Points, Point{
			At:  end,
			P10: clamp(in.Used, in.Used+cum-half),
			P50: clamp(in.Used, in.Used+cum),
			P90: clamp(in.Used, p90),
		})
	}

	if !f.RunOutAt.IsZero() && !f.MayRunOutAt.Before(f.RunOutAt) {
		f.MayRunOutAt = time.Time{}
	}

	// The pool's scale: the band at the horizon against its middle.
	var total, totalVar float64
	for i := range steps {
		total += f.Burn[i]
		totalVar += variance[i]
	}

	f.Low, f.High = 1, 1
	if total > 0 {
		half := z90 * math.Sqrt(totalVar*correlatedHours)
		f.Low = max(0, (total-half)/total)
		f.High = (total + half) / total
	}
}

// crossing is when a straight climb from `from` at t0 to `to` at t1 reaches 1.
func crossing(t0, t1 time.Time, from, to float64) time.Time {
	if to <= from || from >= 1 {
		return t0
	}

	frac := (1 - from) / (to - from)

	return t0.Add(time.Duration(frac * float64(t1.Sub(t0))))
}

// clamp keeps a projected share between where it stands now and 1.
func clamp(floor, v float64) float64 {
	return min(1, max(floor, v))
}
