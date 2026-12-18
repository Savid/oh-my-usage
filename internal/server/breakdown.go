package server

import (
	"context"
	"math"
	"net/http"
	"time"

	"github.com/savid/oh-my-usage/api/rest"
	"github.com/savid/oh-my-usage/internal/store"
	"github.com/savid/oh-my-usage/pkg/requests"
	"github.com/savid/oh-my-usage/pkg/traffic"
)

const (
	// breakdownTop is how many groups a breakdown draws on their own, unless
	// asked for more.
	breakdownTop = 4
	// breakdownRows is how many groups a breakdown lists.
	breakdownRows = 64
)

// breakdownRanges are the stretches of time a breakdown covers: how long a
// step is and how many there are, the last one still filling.
var breakdownRanges = map[rest.GetBreakdownRange]struct {
	step  time.Duration
	steps int
}{
	rest.GetBreakdownRangeLive: {traffic.LiveStep, 120},
	rest.GetBreakdownRangeHour: {time.Minute, 60},
	rest.GetBreakdownRangeDay:  {15 * time.Minute, 96},
	rest.GetBreakdownRangeWeek: {time.Hour, 168},
}

// BreakdownRecord adds up stored requests by group and step.
type BreakdownRecord interface {
	Year(ctx context.Context, year int, zone *time.Location) (store.Recap, error)
	// A credential other than zero counts only the requests it answered.
	RequestCells(
		ctx context.Context, by store.BreakdownBy, start time.Time, step time.Duration, steps int, credential int64,
	) ([]requests.Cell, error)
}

func (a *operations) GetBreakdown(ctx context.Context, params rest.GetBreakdownParams) (*rest.Breakdown, error) {
	window := breakdownRanges[params.Range]
	start := a.now().UTC().Truncate(window.step).Add(-time.Duration(window.steps-1) * window.step)

	out := &rest.Breakdown{
		Start:       start,
		StepSeconds: max(1, int(window.step/time.Second)),
		Steps:       window.steps,
		Groups:      []rest.BreakdownGroup{},
		Rows:        []rest.BreakdownRow{},
	}

	status := a.requestLog.Status()
	if status.Checked && !status.Supported {
		return out, nil
	}

	credential, err := a.accountCredential(params.AccountId)
	if err != nil {
		return nil, err
	}

	out.Available = true

	by := store.BySession
	if params.By == rest.GetBreakdownByClient {
		by = store.ByClient
	}

	cells, err := a.breakdownRecord.RequestCells(ctx, by, start, window.step, window.steps, credential)
	if err != nil {
		return nil, err
	}

	ranked := requests.Rank(cells, window.steps, params.Top.Or(breakdownTop), breakdownRows)

	for _, g := range ranked.Groups {
		group := rest.BreakdownGroup{Other: g.Other, Counts: counts(g.Total), Series: breakdownSeries(g.Series)}
		if !g.Other {
			group.Key = breakdownKey(by, g.Key, g.Hostname)
		}

		out.Groups = append(out.Groups, group)
	}

	for _, r := range ranked.Rows {
		out.Rows = append(out.Rows, rest.BreakdownRow{Key: breakdownKey(by, r.Key, r.Hostname), Counts: counts(r.Total)})
	}

	return out, nil
}

// breakdownKey names a group as the API does: a session by its source and
// id, a client by its installation, application and host.
func breakdownKey(by store.BreakdownBy, key requests.GroupKey, hostname string) rest.BreakdownKey {
	if by == store.ByClient {
		return rest.BreakdownKey{
			InstallId: rest.NewOptString(key.Source),
			App:       rest.NewOptString(key.ID),
			Hostname:  rest.NewOptString(hostname),
		}
	}

	out := rest.BreakdownKey{}
	if key.ID != "" {
		out.Source = rest.NewOptString(key.Source)
		out.SessionId = rest.NewOptString(key.ID)
	}

	return out
}

func breakdownSeries(steps []traffic.Counts) rest.BreakdownSeries {
	out := rest.BreakdownSeries{
		Requests:         make([]int, len(steps)),
		InputTokens:      make([]int, len(steps)),
		OutputTokens:     make([]int, len(steps)),
		CacheReadTokens:  make([]int, len(steps)),
		CacheWriteTokens: make([]int, len(steps)),
		CostUsd:          make([]float64, len(steps)),
	}

	for i, c := range steps {
		out.Requests[i] = int(c.Requests)
		out.InputTokens[i] = int(c.InputTokens)
		out.OutputTokens[i] = int(c.OutputTokens)
		out.CacheReadTokens[i] = int(c.CacheReadTokens)
		out.CacheWriteTokens[i] = int(c.CacheWriteTokens)
		out.CostUsd[i] = c.CostUSD
	}

	return out
}

const (
	// spanRows is how many groups a span lists at most.
	spanRows = 200
	// spanMax is the longest span read.
	spanMax = 8 * 24 * time.Hour
)

func (a *operations) GetBreakdownSpan(
	ctx context.Context, params rest.GetBreakdownSpanParams,
) (*rest.BreakdownSpan, error) {
	from, to := params.From.UTC(), params.To.UTC()
	if !to.After(from) || to.Sub(from) > spanMax {
		return nil, problem(http.StatusBadRequest, "to must be after from, and at most eight days after it")
	}

	out := &rest.BreakdownSpan{From: from, To: to, Rows: []rest.BreakdownRow{}}

	status := a.requestLog.Status()
	if status.Checked && !status.Supported {
		return out, nil
	}

	credential, err := a.accountCredential(params.AccountId)
	if err != nil {
		return nil, err
	}

	out.Available = true

	by := store.BySession
	if params.By == rest.GetBreakdownSpanByClient {
		by = store.ByClient
	}

	// One step, the whole span: every group in it, added up.
	cells, err := a.breakdownRecord.RequestCells(ctx, by, from, to.Sub(from), 1, credential)
	if err != nil {
		return nil, err
	}

	for _, r := range requests.Rank(cells, 1, 0, spanRows).Rows {
		out.Rows = append(out.Rows, rest.BreakdownRow{Key: breakdownKey(by, r.Key, r.Hostname), Counts: counts(r.Total)})
	}

	return out, nil
}

// noCredential is no credential at all: the gateway logs broker credentials
// by their positive ids and its own by negative ones, never this.
const noCredential = math.MinInt64

// accountCredential is the broker credential of the account a request
// names, to keep to the requests it answered: zero when none is named,
// noCredential for an account without one, and a 404 for one not known.
func (a *operations) accountCredential(id rest.OptString) (int64, error) {
	accountID, ok := id.Get()
	if !ok {
		return 0, nil
	}

	for _, account := range a.monitor.State().Accounts {
		if account.ID != accountID {
			continue
		}

		if account.CredentialID == 0 {
			return noCredential, nil
		}

		return account.CredentialID, nil
	}

	return 0, problem(http.StatusNotFound, "no such account")
}
