package server

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/savid/oh-my-usage/internal/collector"
	"github.com/savid/oh-my-usage/internal/monitor"
	"github.com/savid/oh-my-usage/internal/requestlog"
	"github.com/savid/oh-my-usage/internal/store"
	"github.com/savid/oh-my-usage/pkg/accounts"
	"github.com/savid/oh-my-usage/pkg/requests"
	"github.com/savid/oh-my-usage/pkg/traffic"
)

// Account IDs the fakes know.
const (
	seatID  = "00000000000000a1"
	strayID = "00000000000000a2"
)

// testState is two accounts: a seat with a broker credential, and one the
// gateway reports that the broker does not hold.
func testState() monitor.State {
	return monitor.State{
		Accounts: []accounts.Account{
			{
				ID: seatID, Provider: "anthropic", Kind: accounts.KindOAuth, Email: "one@example.com",
				OrgName: "One Org", Plan: "max", CredentialID: 1,
				BlockedUntil: testNow.Add(time.Hour),
				Blocks:       []accounts.Block{{Scope: "anthropic:5h", Until: testNow.Add(time.Hour)}},
				Limits: []accounts.Limit{
					{
						ID: "anthropic:7d", Label: "Claude 7 Day", WindowLabel: "7 Day", Window: 7 * 24 * time.Hour,
						UsedFraction: new(0.76), Status: "ok", ResetsAt: testNow.Add(21 * time.Hour),
					},
					{ID: "anthropic:5h", Label: "Claude 5 Hour", Status: "brand-new-status"},
				},
				Resets: &accounts.Resets{
					Available: 2, Usable: new(1), SoonestExpiresAt: testNow.Add(720 * time.Hour),
					CooldownUntil: testNow.Add(time.Hour),
					Saved: []accounts.SavedReset{
						{
							Title: "One full limit reset", Program: "cedar_ember", Status: "available", Remaining: new(1),
							Usable: new(true), State: accounts.ResetReady, Scope: accounts.ResetFull,
							Clears: []string{"anthropic:7d"}, UsedFractions: map[string]float64{"anthropic:7d": 0.76},
							GrantedAt: testNow.Add(-48 * time.Hour), ExpiresAt: testNow.Add(720 * time.Hour), Planned: true,
						},
						{State: accounts.ResetUnknown, Scope: accounts.ResetFull},
					},
				},
				FetchedAt: testNow.Add(-time.Minute),
				Priority: &accounts.Priority{
					Provider: "anthropic", CredentialID: 1, Position: 0, UsageRanked: true, UsageMeasured: true,
					ReservePct: new(10.0), SecondaryUsed: 0.76, SecondaryDeadline: testNow.Add(24 * time.Hour),
					Standing: accounts.StandingRanked, Rank: 1, Reason: "lapsing",
				},
				ResetPlan: &accounts.ResetPlan{
					State: "held", Hold: "cooldown", Scope: accounts.ResetFull, PlannedAt: testNow.Add(-time.Minute),
					LimitID: "anthropic:7d", ResetsAt: testNow.Add(21 * time.Hour), SpendAtUsed: 0.98, MinUsed: 0.25,
					FillBy: testNow.Add(-time.Hour), SpendBy: testNow.Add(15 * time.Hour), LostBy: testNow.Add(20 * time.Hour),
					ExpiresAt: testNow.Add(22 * time.Hour),
				},
				ResetSpent: &accounts.ResetSpent{At: testNow.Add(-time.Hour), Scope: accounts.ResetModel, Model: "Fable", Used: new(0.99)},
			},
			{ID: strayID, Provider: "opencode-go", Limits: nil},
		},
		Gateway:        monitor.Source{Reachable: true, UpdatedAt: testNow},
		GatewayVersion: "18.19.0",
		Broker:         &monitor.Source{Err: "connection refused", UpdatedAt: testNow.Add(-time.Hour)},
	}
}

type fakeMonitor struct {
	mu       sync.Mutex
	state    monitor.State
	controls bool
	// pauseErr, when set, is what SetPaused returns.
	pauseErr error
	changed  chan struct{}
}

func newFakeMonitor() *fakeMonitor {
	return &fakeMonitor{state: testState(), controls: true, changed: make(chan struct{}, 1)}
}

func (m *fakeMonitor) State() monitor.State {
	m.mu.Lock()
	defer m.mu.Unlock()

	return m.state
}

func (m *fakeMonitor) Controls() bool { return m.controls }

func (m *fakeMonitor) Subscribe() (changed <-chan struct{}, cancel func()) {
	return m.changed, func() {}
}

func (m *fakeMonitor) SetPaused(_ context.Context, accountID string, paused bool) (accounts.Account, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if m.pauseErr != nil {
		return accounts.Account{}, m.pauseErr
	}

	for i := range m.state.Accounts {
		a := &m.state.Accounts[i]
		if a.ID != accountID {
			continue
		}

		if !a.Pausable() {
			return accounts.Account{}, monitor.ErrNotPausable
		}

		a.Paused = paused

		return *a, nil
	}

	return accounts.Account{}, monitor.ErrUnknownAccount
}

type fakeHistory struct {
	mu      sync.Mutex
	samples []store.Sample
	trends  []store.Trend
	err     error
	// since and until are the bounds of the last read; steps its thinning,
	// step the readings' and reads how many there were.
	since, until time.Time
	steps        int
	step         time.Duration
	reads        int
}

func (h *fakeHistory) Trends(_ context.Context, since, until time.Time, steps int) ([]store.Trend, error) {
	h.mu.Lock()
	defer h.mu.Unlock()

	h.since, h.until, h.steps = since, until, steps

	if h.err != nil {
		return nil, h.err
	}

	return h.trends, nil
}

func (h *fakeHistory) History(_ context.Context, accountID string, since time.Time) ([]store.Sample, error) {
	h.mu.Lock()
	defer h.mu.Unlock()

	h.since = since

	if h.err != nil {
		return nil, h.err
	}

	if accountID != seatID {
		return []store.Sample{}, nil
	}

	return h.samples, nil
}

func (h *fakeHistory) EachReading(
	ctx context.Context, since time.Time, step time.Duration, each func(store.Reading),
) error {
	h.mu.Lock()
	defer h.mu.Unlock()

	h.since, h.step = since, step
	h.reads++

	if h.err != nil {
		return h.err
	}

	// A request that has gone away must not fail the computation it started.
	if ctx.Err() != nil {
		return ctx.Err()
	}

	for _, s := range h.samples {
		each(store.Reading{AccountID: s.AccountID, LimitID: s.LimitID, At: s.At, Used: s.UsedFraction, ResetsAt: s.ResetsAt})
	}

	return nil
}

var errBoom = errors.New("boom")

type fakeCollector struct {
	mu      sync.Mutex
	status  collector.Status
	changed chan struct{}

	liveStart time.Time
	liveSteps int
	live      []traffic.LiveCounts
}

func (c *fakeCollector) Status() collector.Status {
	c.mu.Lock()
	defer c.mu.Unlock()

	return c.status
}

func (c *fakeCollector) Subscribe() (changed <-chan struct{}, cancel func()) {
	return c.changed, func() {}
}

func (c *fakeCollector) Live() (start time.Time, steps int, counts []traffic.LiveCounts) {
	c.mu.Lock()
	defer c.mu.Unlock()

	return c.liveStart, c.liveSteps, c.live
}

// fakeTraffic answers every read with the same streams and steps, and
// remembers what was asked.
type fakeTraffic struct {
	mu     sync.Mutex
	totals []store.TrafficTotal
	steps  []store.TrafficStep
	since  time.Time
	err    error
	// asked lists each read: what, from when, and whether estimates were left out.
	asked []string
}

func (f *fakeTraffic) TrafficSeries(
	_ context.Context, start time.Time, step time.Duration, steps int, measuredOnly bool,
) ([]store.TrafficStep, error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	f.asked = append(f.asked, fmt.Sprintf("series %s %s x%d measured=%t", start.UTC().Format(time.RFC3339), step, steps, measuredOnly))

	return f.steps, f.err
}

func (f *fakeTraffic) TrafficTotals(_ context.Context, since time.Time, measuredOnly bool) ([]store.TrafficTotal, error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	f.asked = append(f.asked, fmt.Sprintf("totals %s measured=%t", since.UTC().Format(time.RFC3339), measuredOnly))

	return f.totals, f.err
}

func (f *fakeTraffic) TrafficMeasuredSince(context.Context) (time.Time, error) {
	f.mu.Lock()
	defer f.mu.Unlock()

	return f.since, f.err
}

// collectorStatusZero is a collector that has not collected yet.
var collectorStatusZero = collector.Status{}

// ampThread is the conversation the fake thread record holds.
var ampThread = requests.Thread{Source: "amp", ID: "T-01a22ffc-571c-7628-8229-fd8109e1a25f"}

type fakeRequestLog struct {
	mu     sync.Mutex
	status requestlog.Status
}

func (l *fakeRequestLog) Status() requestlog.Status {
	l.mu.Lock()
	defer l.mu.Unlock()

	return l.status
}

func (l *fakeRequestLog) set(status requestlog.Status) {
	l.mu.Lock()
	defer l.mu.Unlock()

	l.status = status
}

// fakeThreads holds one conversation: a request, then one that started it over.
type fakeThreads struct {
	summary store.ThreadSummary
	list    []store.ThreadRequest
	// since is what Threads was last asked for.
	since time.Time
	err   error
	// What RequestCells was last asked for.
	cellsBy    store.BreakdownBy
	cellsStart time.Time
	cellsStep  time.Duration
	cellsSteps int
	// credential is the credential the last breakdown or list kept to.
	credential int64
}

func newFakeThreads() *fakeThreads {
	start := testNow.Add(-10 * time.Minute)

	return &fakeThreads{
		summary: store.ThreadSummary{
			Thread: ampThread, App: "amp", Hostname: "omp-key-proxy", Models: []string{"claude-opus-5"},
			FirstAt: start, LastAt: start.Add(2 * time.Minute), Requests: 2,
			Tokens:  requests.Tokens{Input: 20, Output: 900, CacheRead: 470000, CacheWrite: 480000},
			CostUSD: 3.5, Restarts: 1, PeakContext: 472000,
		},
		list: []store.ThreadRequest{
			{
				RequestID: "r-1", StartedAt: start, FinishedAt: start.Add(time.Minute), Format: "anthropic-messages",
				Stream: true, RequestedModel: "claude-opus-5", Provider: "anthropic", Model: "claude-opus-5",
				CredentialID: 11, StopReason: "toolUse", SessionID: "s-1", SessionFound: requests.SessionByHistory,
				SessionAppended: 2, Tokens: requests.Tokens{Input: 10, Output: 400, CacheRead: 470000, CacheWrite: 2000},
				CostUSD: 0.5, Thread: ampThread,
			},
			{
				RequestID: "r-2", StartedAt: start.Add(time.Minute), FinishedAt: start.Add(2 * time.Minute),
				Format: "anthropic-messages", Stream: true, RequestedModel: "claude-opus-5", Provider: "anthropic",
				Model: "claude-opus-5", StopReason: "stop", SessionID: "s-2", SessionFound: requests.SessionNew,
				Tokens: requests.Tokens{Input: 10, Output: 500, CacheWrite: 478000}, CostUSD: 3, Thread: ampThread, Restart: true,
			},
		},
	}
}

func (f *fakeThreads) Threads(
	_ context.Context, since time.Time, _ int, credential int64,
) ([]store.ThreadSummary, error) {
	f.since, f.credential = since, credential

	if f.err != nil {
		return nil, f.err
	}

	return []store.ThreadSummary{f.summary}, nil
}

func (f *fakeThreads) Thread(
	_ context.Context, thread requests.Thread, _ int,
) (store.ThreadSummary, []store.ThreadRequest, bool, error) {
	if f.err != nil {
		return store.ThreadSummary{}, nil, false, f.err
	}

	if thread != f.summary.Thread {
		return store.ThreadSummary{}, nil, false, nil
	}

	return f.summary, f.list, true, nil
}

// RequestCells answers as the store would for the breakdown asked last: the
// thread, a second session, a request without one, all in the newest step.
func (f *fakeThreads) RequestCells(
	_ context.Context, by store.BreakdownBy, start time.Time, step time.Duration, steps int, credential int64,
) ([]requests.Cell, error) {
	f.cellsBy, f.cellsStart, f.cellsStep, f.cellsSteps, f.credential = by, start, step, steps, credential

	if f.err != nil {
		return nil, f.err
	}

	last := steps - 1
	if by == store.ByClient {
		return []requests.Cell{
			{
				Index: last, Key: requests.GroupKey{Source: "key:amp", ID: "amp"}, Hostname: "omp-key-proxy",
				Requests: 3, OutputTokens: 900, CostUSD: 2,
			},
		}, nil
	}

	return []requests.Cell{
		{
			Index: last, Key: requests.GroupKey(ampThread),
			Requests: 2, OutputTokens: 600, CostUSD: 1.5,
		},
		{Index: last - 1, Key: requests.GroupKey{Source: "codex", ID: "c-1"}, Requests: 1, CostUSD: 0.25},
		{Index: last, Key: requests.GroupKey{}, Requests: 1, CostUSD: 0.1},
	}, nil
}

func (f *fakeThreads) Year(_ context.Context, year int, zone *time.Location) (store.Recap, error) {
	return store.Recap{Days: make([]int, time.Date(year, 12, 31, 0, 0, 0, 0, zone).YearDay()), Models: map[string]traffic.Counts{"beta": {Requests: 5}, "alpha": {Requests: 5}, "gamma": {Requests: 10}}}, nil
}
