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
// https://arxiv.org/abs/2511.12749). Each hour is a hurdle: how often it is
// busy, times how much it burns when it is, so use that comes in bursts is
// neither averaged away nor overstated.
//
// Hours are UTC: the daemon does not know its user's time zone, so where the
// user's clocks change for daylight saving, their week shifts by an hour
// against the profile until the older weeks fade.
package forecast

import (
	"cmp"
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

	// resetSlack is how far a reported reset time may move without being a
	// new window: providers report a week's reset a second or two apart.
	resetSlack = time.Minute

	// spentFall is a fall of the used share that is a saved reset spent, though
	// the window's reset stays where it was. The gateway spends none on a
	// window under a quarter used; the provider's own corrections are small.
	spentFall = 0.2

	// maxGap is the longest stretch between two samples whose rise is spread
	// over it as observed use. Over a longer gap the daemon was not watching:
	// the rise is real but when it happened is not known, so those hours are
	// not observations.
	maxGap = 2 * time.Hour

	// minCover is how much of an hour samples must span for it to be an
	// observation of that hour's burn.
	minCover = 0.5

	// minUsableHours is how much observed history a forecast needs at all.
	minUsableHours = 6.0

	// busyBurn is a share per hour above which an hour counts as busy; below
	// it is the provider rounding. idleBurn is a mean below which a limit's
	// history counts as no use at all.
	busyBurn = 1e-4
	idleBurn = 1e-5

	// maxWeightShare caps any one observation's say in a weighted median, so
	// that last week alone never decides an hour.
	maxWeightShare = 0.4

	// winsorK clips a busy hour this many robust standard deviations from the
	// median busy hour: a spike day counts as a busy day, not as ten.
	winsorK = 2.5

	// madScale turns a median absolute deviation into a standard deviation.
	madScale = 1.4826

	// hourOfWeekPrior and hourOfDayPrior are pseudo-observations: an hour of
	// the week with two weeks of evidence is half its own and half its hour of
	// the day; an hour of the day with three days is half its own and half the
	// overall level. Both the chance of being busy and the burn when busy are
	// pooled this way.
	hourOfWeekPrior = 2.0
	hourOfDayPrior  = 3.0

	// recentWindow and recentHalfLife define the recent level: the last
	// twelve hours, the latest six counting most.
	recentHours    = 12
	recentWindow   = recentHours * time.Hour
	recentHalfLife = 6 * time.Hour

	// levelPrior is the evidence, in busy hours the profile expected over the
	// recent window, that counts as much as the profile: two expected busy
	// hours move the level halfway to what they show. A burst in a quiet
	// stretch moves it little; a working day that ran heavy moves it a lot.
	levelPrior = 2.0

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

	// sigmaShare is the least spread of an hour's burn, as a share of its
	// expected burn, so a forecast from thin or very regular data still shows
	// a band.
	sigmaShare = 0.25

	// z90 is the standard normal's 90th percentile.
	z90 = 1.2816

	// minResiduals is how many residuals an hour of the day needs for its own
	// spread; with fewer it takes the spread of all hours.
	minResiduals = 5

	// defaultHorizon is how far ahead the path runs when neither a reset nor
	// a window says where it stops.
	defaultHorizon = 7 * 24 * time.Hour

	hoursPerDay  = 24
	hoursPerWeek = 7 * hoursPerDay
)

// Sample is a limit's used share at a moment, with the reset its provider
// reported then.
type Sample struct {
	At   time.Time
	Used float64
	// ResetsAt is zero when the provider gave no reset time.
	ResetsAt time.Time
}

// Input is one limit to forecast.
type Input struct {
	Now time.Time
	// Used is the share used now.
	Used float64
	// ResetsAt is zero when the provider gave no reset time.
	ResetsAt time.Time
	// Window is how long the window lasts; zero when unknown.
	Window time.Duration
	// Samples are the limit's recorded usage, in any order. Those older than
	// History are ignored.
	Samples []Sample
	// HeldUntil is when the account takes traffic again; zero when it is not
	// held. A pause is a deadline far ahead.
	HeldUntil time.Time
	// Paused holds it even once a saved reset is spent, which lifts a block.
	Paused bool
	// Horizon is how far ahead the hourly demand is wanted, for a pool.
	Horizon time.Duration
	// Spend is the saved reset planned for it; nil for none.
	Spend *Spend
}

// Status says whether a forecast could be made.
type Status int

const (
	// StatusOK is a forecast.
	StatusOK Status = iota
	// StatusIdle is a limit with no use in its history: it is heading
	// nowhere, and its demand is zero.
	StatusIdle
	// StatusInsufficient is too little history to forecast from.
	StatusInsufficient
)

// Basis names what a forecast rests on.
type Basis struct {
	// Kind is "weekly" with a week or more of observed history (an
	// hour-of-week profile), "daily" with a day or more (mostly the hour of
	// day), else "recent".
	Kind string
	// Weeks is how far back the observed history reaches, in weeks.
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
	// Points run from now to the reset (rolled forward by the window when the
	// reported one is missing or past), or the default horizon when neither
	// is known; ending early at the moment the p50 reaches 100%. Shares stop
	// at 1. With a planned spend, two points share a moment where the share
	// drops, and one that waits for the reset runs on through the next window.
	Points []Point
	// RunOutAt is when the p50 reaches 100% before the reset; zero if not, and
	// always zero on a `recent` basis, which is too thin to be sure of.
	RunOutAt time.Time
	// MayRunOutAt is when the p90 (on a `recent` basis, the p90 or p50)
	// reaches 100% before the reset, when there is no earlier RunOutAt.
	MayRunOutAt time.Time
	// Demand is the expected burn, as a share, of each hour from now over the
	// horizon as if the account were not held, ignoring the reset and the
	// limit's cap: what its user asks of the pool, wherever it is served.
	Demand []float64
	// Variance is the variance of each hour's demand.
	Variance []float64
	// Recent is how the last hours ran against the profile, for a pool.
	Recent Recent
}

// Recent is how a limit's last hours ran against what its profile expected.
type Recent struct {
	// level scales the profile in Demand; zero when nothing was read.
	level float64
	// actual and expected are the burn of the hours in recentWindow, the
	// latest counting most, and busy each one's chance of being busy.
	actual, expected float64
	busy             [recentHours]float64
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
	obs, hours := observe(in.Samples, in.Used, in.ResetsAt, from, in.Now)

	out := Forecast{Status: StatusInsufficient, Basis: basis(in.Now, obs, hours)}
	if hours < minUsableHours {
		return out
	}

	total := 0.0
	for _, o := range obs {
		total += o.rate
	}

	if total/float64(len(obs)) < idleBurn {
		out.Status = StatusIdle
		out.Demand = make([]float64, hoursAhead(in.Horizon))
		out.Variance = make([]float64, len(out.Demand))

		return out
	}

	p := buildProfile(obs)
	out.Recent = readRecent(obs, p, in.Now)
	level := out.Recent.level
	s := residualSpread(obs, p)

	out.Status = StatusOK
	out.project(in, p, s, level)

	return out
}

// hoursAhead is how many whole hours cover a horizon.
func hoursAhead(horizon time.Duration) int {
	return max(1, int(math.Ceil(horizon.Hours())))
}

func basis(now time.Time, obs []observation, hours float64) Basis {
	b := Basis{Kind: "recent", Hours: math.Round(hours*10) / 10}
	if len(obs) == 0 {
		return b
	}

	span := now.Sub(obs[0].start)
	b.Weeks = math.Round(span.Hours()/float64(hoursPerWeek)*10) / 10

	switch {
	case span >= 7*24*time.Hour:
		b.Kind = "weekly"
	case span >= 24*time.Hour:
		b.Kind = "daily"
	}

	return b
}

// resetBetween reports whether the window reset between two samples. Past the
// earlier one's reset, it did once the reported reset moved on or the share
// fell (a sample at the reset still showing the old window's share is not the
// new window yet). Before it, it did when the share fell far, a saved reset
// spent, or by half as the reported reset moved. Some providers move the
// reported reset a little at every read, and correct a share by a point: that
// is no reset.
func resetBetween(a, b Sample) bool {
	if a.Used-b.Used >= spentFall {
		return true
	}

	if a.ResetsAt.IsZero() {
		return false
	}

	moved := !b.ResetsAt.IsZero() && b.ResetsAt.Sub(a.ResetsAt) > resetSlack
	if b.At.Before(a.ResetsAt) {
		return moved && b.Used < a.Used/2
	}

	return moved || b.Used < a.Used
}

// observe turns samples into hourly burn: each rise in the used share spread
// evenly over the time between its two samples, a reset counted as a climb
// from nothing to the later sample, and each clock hour that samples at most
// maxGap apart span for at least minCover an observation of its rate. It
// returns the observations, oldest first, and how many hours they span.
func observe(samples []Sample, used float64, resetsAt, from, now time.Time) ([]observation, float64) {
	kept := make([]Sample, 0, len(samples)+1)
	for _, s := range samples {
		if !s.At.Before(from) && !s.At.After(now) {
			kept = append(kept, s)
		}
	}

	slices.SortStableFunc(kept, func(a, b Sample) int {
		return cmp.Or(a.At.Compare(b.At), cmp.Compare(a.Used, b.Used))
	})

	if len(kept) == 0 || kept[len(kept)-1].At.Before(now) {
		kept = append(kept, Sample{At: now, Used: used, ResetsAt: resetsAt})
	}

	if len(kept) < 2 {
		return nil, 0
	}

	start := kept[0].At.Truncate(time.Hour)
	bins := int(now.Sub(start)/time.Hour) + 1
	burn := make([]float64, bins)
	cover := make([]float64, bins)

	for i := 1; i < len(kept); i++ {
		a, b := kept[i-1], kept[i]

		gap := b.At.Sub(a.At)
		if gap <= 0 || gap > maxGap {
			continue
		}

		rise := max(0, b.Used-a.Used)
		if resetBetween(a, b) {
			// It climbed from nothing to where it stands since the reset.
			rise = max(0, b.Used)
		}

		for t := a.At; t.Before(b.At); {
			bin := int(t.Sub(start) / time.Hour)
			end := minTime(start.Add(time.Duration(bin+1)*time.Hour), b.At)
			span := end.Sub(t).Hours()
			burn[bin] += rise * span / gap.Hours()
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

	return obs, hours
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

// hurdle is a bucket of hours: how often it is busy, and how much it burns
// when it is, with the effective number of observations behind each.
type hurdle struct {
	busy, level   float64
	nBusy, nLevel float64
}

func (h hurdle) mean() float64 { return h.busy * h.level }

// hurdleOf reads a bucket's hours: the decay-weighted share that are busy,
// and the robust mean of the busy ones alone.
func hurdleOf(values, weights []float64) hurdle {
	var h hurdle

	var sumW, sumW2, busyW float64

	busy := make([]float64, 0, len(values))
	busyWeights := make([]float64, 0, len(values))

	for i, v := range values {
		sumW += weights[i]
		sumW2 += weights[i] * weights[i]

		if v > busyBurn {
			busyW += weights[i]
			busy = append(busy, v)
			busyWeights = append(busyWeights, weights[i])
		}
	}

	if sumW > 0 {
		h.busy, h.nBusy = busyW/sumW, sumW*sumW/sumW2
	}

	h.level, h.nLevel = robustMean(busy, busyWeights)

	return h
}

// toward pulls a bucket towards its parent, each part in proportion to how
// little of its own evidence it has; a part with none is the parent's.
func (h hurdle) toward(parent hurdle, prior float64) hurdle {
	return hurdle{
		busy:   shrink(h.busy, h.nBusy, parent.busy, prior),
		level:  shrink(h.level, h.nLevel, parent.level, prior),
		nBusy:  h.nBusy,
		nLevel: h.nLevel,
	}
}

// profile is each hour of the week: its expected burn, its chance of being
// busy, and the effective number of weeks behind it.
type profile struct {
	mean, busy, n [hoursPerWeek]float64
}

// at is the expected burn over the hour from t, weighing the two clock hours
// it overlaps by how much of it falls in each.
func (p *profile) at(t time.Time) float64 {
	return p.blend(&p.mean, t)
}

func (p *profile) blend(of *[hoursPerWeek]float64, t time.Time) float64 {
	slot := t.Truncate(time.Hour)
	first := 1 - t.Sub(slot).Hours()

	return first*of[hourOfWeek(slot)] + (1-first)*of[hourOfWeek(slot.Add(time.Hour))]
}

// buildProfile estimates each hour of the week from the same hour in past
// weeks, robustly and with decaying weight, pulled towards its hour of the
// day in proportion to how little evidence it has; and each hour of the day
// towards the overall level the same way.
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

	overall := hurdleOf(all, allW)

	var day [hoursPerDay]hurdle
	for d := range hoursPerDay {
		day[d] = hurdleOf(byDay[d], byDayW[d]).toward(overall, hourOfDayPrior)
	}

	p := new(profile)
	for w := range hoursPerWeek {
		h := hurdleOf(byWeek[w], byWeekW[w]).toward(day[w%hoursPerDay], hourOfWeekPrior)
		p.mean[w], p.busy[w], p.n[w] = h.mean(), h.busy, h.nBusy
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

	slices.SortStableFunc(order, func(a, b int) int { return cmp.Compare(values[a], values[b]) })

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

// readRecent compares the burn of the last recentWindow with what the profile
// expected of those hours, the latest counting most.
func readRecent(obs []observation, p *profile, now time.Time) Recent {
	var (
		r                Recent
		weight, evidence float64
	)

	for _, o := range obs {
		age := now.Sub(o.start.Add(30 * time.Minute))
		if age > recentWindow {
			continue
		}

		w := math.Exp2(-age.Hours() / recentHalfLife.Hours())
		hour := hourOfWeek(o.start)
		r.actual += w * o.rate
		r.expected += w * p.mean[hour]
		weight += w
		evidence += p.busy[hour]

		if i := int(max(0, age) / time.Hour); i < recentHours {
			r.busy[i] = p.busy[hour]
		}
	}

	if weight == 0 {
		r.level = 1

		return r
	}

	r.level = levelOf(r.actual/weight, r.expected/weight, evidence)

	return r
}

// levelOf is the ratio of what was burnt to what was expected, shrunk towards
// 1 by how few busy hours the profile expected there, kept between levelMin
// and levelMax.
func levelOf(actual, expected, evidence float64) float64 {
	ratio := (actual + levelFloor) / (expected + levelFloor)

	return min(levelMax, max(levelMin, shrink(ratio, evidence, 1, levelPrior)))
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
		r := o.rate - p.mean[hourOfWeek(o.start)]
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

// nextReset is where the path stops: the reported reset when it is still to
// come; one rolled forward by whole windows when it has passed; a window from
// now when there is none; else the default horizon. A path never runs past a
// reset it cannot see.
func nextReset(in Input) time.Time {
	switch {
	case in.ResetsAt.After(in.Now):
		return in.ResetsAt
	case in.Window > 0 && !in.ResetsAt.IsZero():
		windows := in.Now.Sub(in.ResetsAt)/in.Window + 1

		return in.ResetsAt.Add(windows * in.Window)
	case in.Window > 0:
		return in.Now.Add(in.Window)
	}

	return in.Now.Add(defaultHorizon)
}

// hourSD is an hour's spread: the residuals' about the profile, the
// uncertainty of the profile itself (shrinking with the weeks behind it), and
// never less than sigmaShare of its expected burn.
func hourSD(mean, residual, weeks float64) float64 {
	estimate := mean / math.Sqrt(weeks+1)

	return max(math.Sqrt(residual*residual+estimate*estimate), sigmaShare*mean)
}

// project fills the hourly demand, the path and its band, and the run-out.
func (f *Forecast) project(in Input, p *profile, s *spread, level float64) {
	steps := hoursAhead(in.Horizon)
	f.Demand = make([]float64, steps)
	f.Variance = make([]float64, steps)

	for i := range steps {
		t := in.Now.Add(time.Duration(i) * time.Hour)
		mean := max(0, p.at(t)*level)
		sd := hourSD(mean, s[t.UTC().Hour()]*level, p.blend(&p.n, t))
		f.Demand[i], f.Variance[i] = mean, sd*sd
	}

	if in.Spend != nil {
		f.projectSpend(in, p, s, level)

		return
	}

	stop := nextReset(in)
	f.Points = []Point{{At: in.Now, P10: in.Used, P50: in.Used, P90: in.Used}}
	thin := f.Basis.Kind == "recent"

	var cum, cumVar float64

	for i := 0; ; i++ {
		t := in.Now.Add(time.Duration(i) * time.Hour)
		if !t.Before(stop) {
			break
		}

		share := min(1.0, stop.Sub(t).Hours())
		open := 1.0

		if in.HeldUntil.After(t) {
			open = max(0, 1-in.HeldUntil.Sub(t).Hours()/share)
		}

		mean, variance := f.hour(i, in, p, s, level)
		before := in.Used + cum
		halfBefore := z90 * math.Sqrt(cumVar*correlatedHours)
		cum += mean * share * open
		cumVar += variance * share * open * open
		end := t.Add(time.Duration(share * float64(time.Hour)))
		half := z90 * math.Sqrt(cumVar*correlatedHours)

		p90 := in.Used + cum + half
		if f.MayRunOutAt.IsZero() && p90 >= 1 && in.Used < 1 {
			f.MayRunOutAt = crossing(t, end, before+halfBefore, p90)
		}

		if in.Used+cum >= 1 && in.Used < 1 {
			at := crossing(t, end, before, in.Used+cum)
			if thin {
				// Too little history to be sure of: it may run out, no more.
				f.MayRunOutAt = minTimeOrZero(f.MayRunOutAt, at)
			} else {
				f.RunOutAt = at
			}

			f.Points = append(f.Points, Point{At: at, P10: clamp(in.Used, in.Used+cum-half), P50: 1, P90: 1})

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
}

// hour is the expected burn and its variance over the hour from step i: the
// demand while within the horizon, read again from the profile past it.
func (f *Forecast) hour(i int, in Input, p *profile, s *spread, level float64) (float64, float64) {
	if i < len(f.Demand) {
		return f.Demand[i], f.Variance[i]
	}

	t := in.Now.Add(time.Duration(i) * time.Hour)
	mean := max(0, p.at(t)*level)
	sd := hourSD(mean, s[t.UTC().Hour()]*level, p.blend(&p.n, t))

	return mean, sd * sd
}

func minTimeOrZero(a, b time.Time) time.Time {
	if a.IsZero() || b.Before(a) {
		return b
	}

	return a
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
