package accounts

import (
	"errors"
	"time"
)

// ErrNoResetPlan says the gateway does not serve what it plans for saved
// resets: an omp without `/v1/usage/reset-plan`, or one that spends none.
var ErrNoResetPlan = errors.New("the gateway does not serve its saved-reset plan")

// spendCodeReset is the code of an attempt that spent its reset.
const spendCodeReset = "reset"

// ResetForecast is what the gateway's saved-reset sweep last planned, and what
// it has spent, as omp's `/v1/usage/reset-plan` serves it.
type ResetForecast struct {
	// PlannedAt is zero until the gateway's first sweep.
	PlannedAt time.Time
	Plans     []PlannedReset
	// Spends are its attempts since it started, newest first.
	Spends []ResetAttempt
}

// PlannedReset is what the sweep plans for one account's next saved reset. A
// time or share it does not give is zero.
type PlannedReset struct {
	Provider     string
	CredentialID int64
	CreditID     string
	// State is filling, next-window, due or held.
	State string
	// Reason is the planner's own, such as "cooldown".
	Reason    string
	ExpiresAt time.Time
	// LimitID is the limit it refills, and ResetsAt when its current window ends.
	LimitID  string
	ResetsAt time.Time
	// SpendAtUsed is how full the window is when it is spent.
	SpendAtUsed float64
	// MinUsed is how full it must at least be from SpendBy on.
	MinUsed float64
	// FillBy, SpendBy and LostBy are the next window's under next-window.
	FillBy  time.Time
	SpendBy time.Time
	LostBy  time.Time
}

// ResetAttempt is one attempt of the sweep to spend a saved reset.
type ResetAttempt struct {
	Provider     string
	CredentialID int64
	At           time.Time
	// Code is "reset" when it was spent.
	Code    string
	LimitID string
	// Used is the used share of the window it cleared; nil when not given.
	Used *float64
}

// ResetPlan is an account's planned saved reset, as the API names it.
type ResetPlan struct {
	PlannedReset
	PlannedAt time.Time
	// Hold is why a held reset is not spent now; empty unless held.
	Hold  string
	Scope ResetScope
	Model string
}

// ResetSpent is the last saved reset the gateway spent for an account.
type ResetSpent struct {
	At    time.Time
	Scope ResetScope
	Model string
	Used  *float64
}

const (
	// ResetHeld is the state of a saved reset the sweep does not spend now.
	ResetHeld = "held"
	// ResetNextWindow is the state of one spent only after the window it
	// refills has reset by itself.
	ResetNextWindow = "next-window"
)

// resetStates are the plan states this build knows; it reads any other as held.
var resetStates = map[string]bool{"filling": true, ResetNextWindow: true, "due": true, ResetHeld: true}

// holds names the planner's reasons for the API. Any other reads as "other".
var holds = map[string]string{
	"cooldown":            "cooldown",
	"provider-cooldown":   "cooldown",
	"deferred":            "retrying",
	"already-attempted":   "attempted",
	"window-mostly-free":  "low-usage",
	"no-report":           "old-usage",
	"stale-report":        "old-usage",
	"disabled":            "turned-off",
	"window-disabled":     "turned-off",
	"incomplete-coverage": "not-covered",
	"unsupported-window":  "not-covered",
	"no-blocked-window":   "not-needed",
	"no-expiring-credit":  "not-expiring",
	"reserve":             "reserve",
	"credit-unusable":     "unusable",
	"credits-unknown":     "unusable",
	"ineligible":          "unusable",
	"no-selected-credit":  "unusable",
}

// ApplyResetForecast sets each account's ResetPlan and ResetSpent, matched by
// provider and broker credential, and marks the saved reset a plan is for.
func ApplyResetForecast(list []Account, forecast ResetForecast) {
	for i := range list {
		a := &list[i]
		a.ResetPlan, a.ResetSpent = nil, nil

		if a.CredentialID == 0 || a.Kind == KindAPIKey {
			continue
		}

		for _, p := range forecast.Plans {
			if p.Provider == a.Provider && p.CredentialID == a.CredentialID {
				a.applyPlan(p, forecast.PlannedAt)

				break
			}
		}

		for _, s := range forecast.Spends {
			if s.Provider == a.Provider && s.CredentialID == a.CredentialID && s.Code == spendCodeReset {
				spent := ResetSpent{At: s.At, Used: s.Used}
				spent.Scope, spent.Model = a.scopeOf(s.LimitID)
				a.ResetSpent = &spent

				break
			}
		}
	}
}

func (a *Account) applyPlan(p PlannedReset, plannedAt time.Time) {
	plan := ResetPlan{PlannedReset: p, PlannedAt: plannedAt}
	plan.Scope, plan.Model = a.scopeOf(p.LimitID)

	if !resetStates[p.State] {
		plan.State = ResetHeld
	}

	if plan.State == ResetHeld {
		plan.Hold = "other"
		if hold, ok := holds[p.Reason]; ok {
			plan.Hold = hold
		}
	}

	if a.Resets != nil && p.CreditID != "" {
		for i := range a.Resets.Saved {
			if saved := &a.Resets.Saved[i]; saved.ID == p.CreditID {
				saved.Planned = true
				plan.Scope, plan.Model = saved.Scope, saved.Model

				break
			}
		}
	}

	a.ResetPlan = &plan
}

// scopeOf says what a reset spent for a limit clears: the model's own limit
// when that is what it was spent for, else the account's. A limit the account
// does not report, such as Codex's "weekly", is the account's.
func (a *Account) scopeOf(limitID string) (ResetScope, string) {
	if limit, ok := findLimit(a.Limits, limitID); ok {
		return resetScope([]string{limit.ID}, a.Limits)
	}

	return ResetFull, ""
}
