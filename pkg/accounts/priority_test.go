package accounts_test

import (
	"testing"
	"time"

	"github.com/savid/oh-my-usage/pkg/accounts"
)

func TestPriorityOf(t *testing.T) {
	t.Parallel()

	ranked := accounts.RankingPlace{UsageRanked: true, UsageMeasured: true, Position: 2, BehindBecause: "secondary-drain"}

	tests := []struct {
		name     string
		place    func(p accounts.RankingPlace) accounts.RankingPlace
		paused   bool
		standing accounts.Standing
		reason   string
		rank     int
	}{
		{"headroom", func(p accounts.RankingPlace) accounts.RankingPlace { return p }, false, accounts.StandingRanked, "headroom", 3},
		{"blocked", func(p accounts.RankingPlace) accounts.RankingPlace { p.Blocked = true; return p }, false, accounts.StandingLast, "blocked", 0},
		{"paused", func(p accounts.RankingPlace) accounts.RankingPlace { p.Blocked = true; return p }, true, accounts.StandingLast, "paused", 0},
		{"reserve", func(p accounts.RankingPlace) accounts.RankingPlace { p.InReserve = true; return p }, false, accounts.StandingLater, "reserve", 0},
		{"hot", func(p accounts.RankingPlace) accounts.RankingPlace { p.Hot = true; return p }, false, accounts.StandingLater, "hot", 0},
		{"spent", func(p accounts.RankingPlace) accounts.RankingPlace { p.AllowanceSpent = true; return p }, false, accounts.StandingLater, "allowance-spent", 0},
		{"lapsing", func(p accounts.RankingPlace) accounts.RankingPlace {
			p.SecondaryDeadline = now.Add(time.Hour)
			return p
		}, false, accounts.StandingRanked, "lapsing", 3},
		{"priority", func(p accounts.RankingPlace) accounts.RankingPlace {
			p.BehindBecause = "account-priority"
			return p
		}, false, accounts.StandingRanked, "priority", 3},
		{"unmeasured", func(p accounts.RankingPlace) accounts.RankingPlace { p.UsageMeasured = false; return p }, false, accounts.StandingRanked, "unmeasured", 3},
		{"tie", func(p accounts.RankingPlace) accounts.RankingPlace { p.BehindBecause = "order"; return p }, false, accounts.StandingRanked, "order", 3},
		{"unranked", func(p accounts.RankingPlace) accounts.RankingPlace { p.UsageRanked = false; return p }, false, accounts.StandingRanked, "order", 3},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			got := accounts.PriorityOf(tc.place(ranked), tc.paused)
			if got.Standing != tc.standing || got.Reason != tc.reason || got.Rank != tc.rank {
				t.Errorf("got %s/%s rank %d, want %s/%s rank %d", got.Standing, got.Reason, got.Rank, tc.standing, tc.reason, tc.rank)
			}
		})
	}
}

// A place joins the broker account of its provider and credential; an API
// key, an account without a credential and one no place names get none.
func TestApplyRanking(t *testing.T) {
	t.Parallel()

	list := accounts.Merge(reports(), credentials(), now)
	list = append(list, accounts.Account{ID: "x", Provider: "anthropic"})
	accounts.ApplyRanking(list, []accounts.RankingPlace{
		{Provider: "anthropic", CredentialID: 6, Position: 0, UsageRanked: true, Blocked: true},
		{Provider: "anthropic", CredentialID: 1, Position: 1, UsageRanked: true, UsageMeasured: true},
		{Provider: "openai-codex", CredentialID: 1, Position: 0},
		{Provider: "opencode-go", CredentialID: 5, Position: 0},
	})

	for _, a := range list {
		switch {
		case a.Provider == "anthropic" && a.CredentialID == 6:
			if a.Priority == nil || a.Priority.Reason != "paused" || a.Priority.Standing != accounts.StandingLast {
				t.Errorf("paused account: %+v", a.Priority)
			}
		case a.Provider == "anthropic" && a.CredentialID == 1:
			if a.Priority == nil || a.Priority.Position != 1 || a.Priority.Rank != 2 {
				t.Errorf("second account: %+v", a.Priority)
			}
		default:
			if a.Priority != nil {
				t.Errorf("%s %d took a place: %+v", a.Provider, a.CredentialID, a.Priority)
			}
		}
	}
}
