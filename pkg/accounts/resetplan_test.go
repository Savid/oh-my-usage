package accounts_test

import (
	"testing"
	"time"

	"github.com/savid/oh-my-usage/pkg/accounts"
)

// planSeat holds a full reset and a Fable one, as omp's credential 1.
func planSeat() accounts.Account {
	return accounts.Account{
		Provider: "anthropic", Kind: accounts.KindOAuth, CredentialID: 1, Limits: claudeLimits(),
		Resets: &accounts.Resets{Available: 2, Saved: []accounts.SavedReset{
			{ID: "full", Scope: accounts.ResetFull},
			{ID: "fable", Scope: accounts.ResetModel, Model: "Fable"},
		}},
	}
}

// A plan names one of an account's resets by its credit; only that one is
// marked, and it says what the plan's reset clears.
func TestApplyResetForecastMarksThePlannedReset(t *testing.T) {
	t.Parallel()

	list := []accounts.Account{planSeat(), {Provider: "anthropic", Kind: accounts.KindOAuth, CredentialID: 2}, {Provider: "anthropic"}}
	accounts.ApplyResetForecast(list, accounts.ResetForecast{
		PlannedAt: now,
		Plans: []accounts.PlannedReset{
			{Provider: "openai-codex", CredentialID: 1, State: "due"},
			{Provider: "anthropic", CredentialID: 1, CreditID: "fable", State: "filling", Reason: "window-mostly-free", LimitID: "anthropic:7d:fable"},
			{Provider: "anthropic", CredentialID: 0, State: "due"},
		},
	})

	plan := list[0].ResetPlan
	if plan == nil || plan.State != "filling" || plan.Hold != "" || plan.Scope != accounts.ResetModel || plan.Model != "Fable" ||
		!plan.PlannedAt.Equal(now) {
		t.Errorf("plan = %+v", plan)
	}

	if saved := list[0].Resets.Saved; saved[0].Planned || !saved[1].Planned {
		t.Errorf("planned: %+v", saved)
	}

	if list[1].ResetPlan != nil || list[2].ResetPlan != nil {
		t.Errorf("a plan for an account the gateway named none for: %+v, %+v", list[1].ResetPlan, list[2].ResetPlan)
	}
}

// Why a reset is held is named for the API; a state or reason a later omp adds
// reads as held for another reason, never as a spend.
func TestApplyResetForecastHolds(t *testing.T) {
	t.Parallel()

	for _, tc := range []struct{ state, reason, wantState, wantHold string }{
		{"due", "due", "due", ""},
		{"next-window", "next-window", "next-window", ""},
		{"held", "provider-cooldown", "held", "cooldown"},
		{"held", "deferred", "held", "retrying"},
		{"held", "window-mostly-free", "held", "low-usage"},
		{"held", "window-disabled", "held", "turned-off"},
		{"held", "a-new-reason", "held", "other"},
		{"a-new-state", "a-new-reason", "held", "other"},
	} {
		list := []accounts.Account{planSeat()}
		accounts.ApplyResetForecast(list, accounts.ResetForecast{
			Plans: []accounts.PlannedReset{{Provider: "anthropic", CredentialID: 1, State: tc.state, Reason: tc.reason}},
		})

		if plan := list[0].ResetPlan; plan == nil || plan.State != tc.wantState || plan.Hold != tc.wantHold || plan.Scope != accounts.ResetFull {
			t.Errorf("%s/%s: plan = %+v", tc.state, tc.reason, plan)
		}
	}
}

// The last reset spent is the newest attempt that spent one; a refused attempt
// spent nothing. Codex names its windows its own way: that reset is the
// account's.
func TestApplyResetForecastSpent(t *testing.T) {
	t.Parallel()

	codex := accounts.Account{Provider: "openai-codex", Kind: accounts.KindOAuth, CredentialID: 3}
	list := []accounts.Account{planSeat(), codex}
	accounts.ApplyResetForecast(list, accounts.ResetForecast{Spends: []accounts.ResetAttempt{
		{Provider: "anthropic", CredentialID: 1, At: now, Code: "error"},
		{Provider: "anthropic", CredentialID: 1, At: now.Add(-time.Hour), Code: "reset", LimitID: "anthropic:7d:fable", Used: new(0.98)},
		{Provider: "anthropic", CredentialID: 1, At: now.Add(-2 * time.Hour), Code: "reset", LimitID: "anthropic:7d"},
		{Provider: "openai-codex", CredentialID: 3, At: now, Code: "reset", LimitID: "weekly"},
	}})

	if spent := list[0].ResetSpent; spent == nil || !spent.At.Equal(now.Add(-time.Hour)) || spent.Scope != accounts.ResetModel ||
		spent.Model != "Fable" || spent.Used == nil || *spent.Used != 0.98 {
		t.Errorf("claude spent = %+v", spent)
	}

	if spent := list[1].ResetSpent; spent == nil || spent.Scope != accounts.ResetFull || spent.Used != nil {
		t.Errorf("codex spent = %+v", spent)
	}
}
