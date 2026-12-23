package server

import (
	"maps"
	"time"

	"github.com/savid/oh-my-usage/api/rest"
	"github.com/savid/oh-my-usage/internal/monitor"
	"github.com/savid/oh-my-usage/pkg/accounts"
	"github.com/savid/oh-my-usage/pkg/pricing"
)

// The functions here turn the daemon's types into the API's. Times in the API
// are always UTC: the generated client validates date-time fields with Zod,
// which accepts only the Z suffix, not a local offset.

func accountList(state monitor.State, prices pricing.Table) *rest.AccountList {
	out := &rest.AccountList{
		Accounts: make([]rest.Account, 0, len(state.Accounts)),
		Gateway:  sourceStatus(state.Gateway),
	}

	for _, a := range state.Accounts {
		out.Accounts = append(out.Accounts, account(a, prices))
	}

	if state.GatewayVersion != "" {
		out.GatewayVersion = rest.NewOptString(state.GatewayVersion)
	}

	if state.Broker != nil {
		out.Broker = rest.NewOptSourceStatus(sourceStatus(*state.Broker))
	}

	return out
}

func sourceStatus(s monitor.Source) rest.SourceStatus {
	return rest.SourceStatus{Reachable: s.Reachable, Error: optString(s.Err), UpdatedAt: optTime(s.UpdatedAt)}
}

func account(a accounts.Account, prices pricing.Table) rest.Account {
	out := rest.Account{
		ID:           a.ID,
		Provider:     a.Provider,
		Email:        optString(a.Email),
		OrgName:      optString(a.OrgName),
		Plan:         optString(a.Plan),
		Paused:       a.Paused,
		Pausable:     a.Pausable(),
		BlockedUntil: optTime(a.BlockedUntil),
		Blocks:       make([]rest.Block, 0, len(a.Blocks)),
		Limits:       make([]rest.Limit, 0, len(a.Limits)),
		FetchedAt:    optTime(a.FetchedAt),
	}

	if monthly, ok := prices.Monthly(a); ok {
		out.MonthlyUsd = rest.NewOptFloat64(monthly)
	}

	switch a.Kind {
	case accounts.KindOAuth:
		out.Kind = rest.NewOptAccountKind(rest.AccountKindOAuth)
	case accounts.KindAPIKey:
		out.Kind = rest.NewOptAccountKind(rest.AccountKindAPIKey)
	}

	for _, b := range a.Blocks {
		out.Blocks = append(out.Blocks, rest.Block{Scope: b.Scope, Until: b.Until.UTC()})
	}

	for _, l := range a.Limits {
		out.Limits = append(out.Limits, limit(l))
	}

	if a.Resets != nil {
		out.Resets = rest.NewOptResets(resets(*a.Resets))
	}

	if a.Priority != nil {
		out.Priority = rest.NewOptAccountPriority(priority(*a.Priority))
	}

	if a.ResetPlan != nil {
		out.ResetPlan = rest.NewOptResetPlan(resetPlan(*a.ResetPlan))
	}

	if a.ResetSpent != nil {
		out.ResetSpent = rest.NewOptResetSpent(resetSpent(*a.ResetSpent))
	}

	return out
}

func priority(p accounts.Priority) rest.AccountPriority {
	out := rest.AccountPriority{
		Position:        p.Position,
		Standing:        rest.AccountPriorityStanding(p.Standing),
		Reason:          rest.AccountPriorityReason(p.Reason),
		BehindBecause:   optString(p.BehindBecause),
		UsageRanked:     p.UsageRanked,
		Blocked:         p.Blocked,
		BlockedUntil:    optTime(p.BlockedUntil),
		InReserve:       p.InReserve,
		Hot:             p.Hot,
		AccountPriority: p.AccountPriority,
		LapsingAt:       optTime(p.SecondaryDeadline),
	}

	if p.Rank > 0 {
		out.Rank = rest.NewOptInt(p.Rank)
	}

	if p.ReservePct != nil {
		out.ReservePct = rest.NewOptFloat64(min(100, max(0, *p.ReservePct)))
	}

	if p.UsageMeasured {
		out.WeekUsed = rest.NewOptFloat64(max(0, p.SecondaryUsed))
	}

	return out
}

func resetPlan(p accounts.ResetPlan) rest.ResetPlan {
	out := rest.ResetPlan{
		State:     rest.ResetPlanState(p.State),
		Scope:     rest.ResetPlanScope(p.Scope),
		Model:     optString(p.Model),
		PlannedAt: optTime(p.PlannedAt),
		LimitId:   optString(p.LimitID),
		ResetsAt:  optTime(p.ResetsAt),
		FillBy:    optTime(p.FillBy),
		SpendBy:   optTime(p.SpendBy),
		LostBy:    optTime(p.LostBy),
		ExpiresAt: optTime(p.ExpiresAt),
	}

	if p.Hold != "" {
		out.Hold = rest.NewOptResetPlanHold(rest.ResetPlanHold(p.Hold))
	}

	if p.SpendAtUsed > 0 {
		out.SpendAtUsed = rest.NewOptFloat64(p.SpendAtUsed)
	}

	if p.MinUsed > 0 {
		out.MinUsed = rest.NewOptFloat64(p.MinUsed)
	}

	return out
}

func resetSpent(s accounts.ResetSpent) rest.ResetSpent {
	out := rest.ResetSpent{At: s.At.UTC(), Scope: rest.ResetSpentScope(s.Scope), Model: optString(s.Model)}
	if s.Used != nil {
		out.Used = rest.NewOptFloat64(max(0, *s.Used))
	}

	return out
}

func resets(r accounts.Resets) rest.Resets {
	out := rest.Resets{
		Available:        max(0, r.Available),
		SoonestExpiresAt: optTime(r.SoonestExpiresAt),
		CooldownUntil:    optTime(r.CooldownUntil),
	}

	if r.Usable != nil {
		out.Usable = rest.NewOptInt(max(0, *r.Usable))
	}

	for _, saved := range r.Saved {
		entry := rest.SavedReset{
			Title:     optString(saved.Title),
			Program:   optString(saved.Program),
			Status:    optString(saved.Status),
			State:     rest.SavedResetState(saved.State),
			Scope:     rest.SavedResetScope(saved.Scope),
			Model:     optString(saved.Model),
			Clears:    append([]string{}, saved.Clears...),
			GrantedAt: optTime(saved.GrantedAt),
			ExpiresAt: optTime(saved.ExpiresAt),
		}
		if saved.Planned {
			entry.Planned = rest.NewOptBool(true)
		}

		if saved.Usable != nil {
			entry.Usable = rest.NewOptBool(*saved.Usable)
		}

		if saved.Remaining != nil && *saved.Remaining > 0 {
			entry.RemainingCount = rest.NewOptInt(*saved.Remaining)
		}

		if len(saved.UsedFractions) > 0 {
			entry.UsedFractions = rest.NewOptSavedResetUsedFractions(maps.Clone(saved.UsedFractions))
		}

		out.Saved = append(out.Saved, entry)
	}

	return out
}

func limit(l accounts.Limit) rest.Limit {
	out := rest.Limit{
		ID:          l.ID,
		Label:       l.Label,
		WindowLabel: optString(l.WindowLabel),
		ResetsAt:    optTime(l.ResetsAt),
	}

	if l.UsedFraction != nil {
		out.UsedFraction = rest.NewOptFloat64(max(0, *l.UsedFraction))
	}

	if seconds := int(l.Window / time.Second); seconds > 0 {
		out.WindowSeconds = rest.NewOptInt(seconds)
	}

	// A status omp adds later is left out rather than failing the response.
	status := rest.LimitStatus(l.Status)
	if _, err := status.MarshalText(); err == nil {
		out.Status = rest.NewOptLimitStatus(status)
	}

	return out
}

func optString(v string) rest.OptString {
	if v == "" {
		return rest.OptString{}
	}

	return rest.NewOptString(v)
}

func optTime(v time.Time) rest.OptDateTime {
	if v.IsZero() {
		return rest.OptDateTime{}
	}

	return rest.NewOptDateTime(v.UTC())
}
