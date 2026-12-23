package accounts_test

import (
	"testing"
	"time"

	"github.com/savid/oh-my-usage/pkg/accounts"
)

// claudeLimits are a Claude Max account's windows as omp reports them.
func claudeLimits() []accounts.Limit {
	return []accounts.Limit{
		{ID: "anthropic:5h", Label: "Claude 5 Hour", Window: 5 * time.Hour},
		{ID: "anthropic:7d", Label: "Claude 7 Day", Window: 7 * 24 * time.Hour},
		{ID: "anthropic:7d:fable", Label: "Claude 7 Day (Fable)", Window: 7 * 24 * time.Hour},
	}
}

var (
	holidayExpiry = time.Date(2026, time.December, 25, 7, 59, 0, 0, time.UTC)
	fableExpiry   = time.Date(2027, time.March, 9, 7, 59, 0, 0, time.UTC)
	fullClears    = []string{
		"anthropic:5h", "anthropic:7d", "anthropic:7d:fable",
		"anthropic:reset:seven_day_oauth_apps", "anthropic:reset:seven_day_cowork",
	}
)

func credit(title string, remaining int, usable bool, status string, clears []string, expires time.Time) accounts.Credit {
	return accounts.Credit{
		Title: title, Program: "cedar_ember", Status: status, Remaining: new(remaining), Usable: new(usable),
		Clears: clears, ExpiresAt: expires, GrantedAt: time.Date(2026, time.November, 9, 18, 0, 0, 0, time.UTC),
	}
}

// An account that spent its holiday reset and holds a Fable launch reset it
// can spend and two tenure grants it cannot yet, as omp lists them on 23 Dec.
func TestSavedResetsLeavesOutSpentOnes(t *testing.T) {
	t.Parallel()

	inv := accounts.ResetInventory{
		Available: 3, Redeemable: new(1),
		Credits: []accounts.Credit{
			credit("One full limit reset (December 2026)", 0, false, "redeemed", fullClears, holidayExpiry),
			credit("Fable reset", 1, true, "available", []string{"anthropic:7d:fable"}, fableExpiry),
			credit("Fable reset at 12 months", 1, false, "unavailable", []string{"anthropic:5h", "anthropic:7d:fable"}, fableExpiry),
			credit("Fable reset at 6 months", 1, false, "unavailable", []string{"anthropic:5h", "anthropic:7d:fable"}, fableExpiry),
		},
	}

	got := accounts.SavedResets(inv, claudeLimits(), now)
	if got.Available != 3 || got.Usable == nil || *got.Usable != 1 || len(got.Saved) != 3 {
		t.Fatalf("resets = %+v", got)
	}

	for _, saved := range got.Saved {
		if saved.Status == "redeemed" {
			t.Errorf("a redeemed reset is listed: %+v", saved)
		}

		if saved.Scope != accounts.ResetModel || saved.Model != "Fable" {
			t.Errorf("%q: scope %q model %q, want the Fable week", saved.Title, saved.Scope, saved.Model)
		}
	}

	if got.Saved[0].State != accounts.ResetReady || got.Saved[1].State != accounts.ResetUnavailable {
		t.Errorf("states: %q, %q", got.Saved[0].State, got.Saved[1].State)
	}

	if !got.SoonestExpiresAt.Equal(fableExpiry) {
		t.Errorf("soonest expiry = %v, want the Fable reset's", got.SoonestExpiresAt)
	}
}

// The holiday reset clears every window, so it is a full reset, listed first
// as the soonest to expire; one the provider will not spend yet does not set
// the soonest expiry.
func TestSavedResetsHolidayResetIsFullAndFirst(t *testing.T) {
	t.Parallel()

	inv := accounts.ResetInventory{
		Available: 2, Redeemable: new(1),
		Credits: []accounts.Credit{
			credit("Fable reset at 6 months", 1, false, "unavailable", []string{"anthropic:7d:fable"}, holidayExpiry.Add(-time.Hour)),
			credit("One full limit reset (December 2026)", 1, true, "available", fullClears, holidayExpiry),
		},
	}

	got := accounts.SavedResets(inv, claudeLimits(), now)
	if len(got.Saved) != 2 || !got.SoonestExpiresAt.Equal(holidayExpiry) {
		t.Fatalf("resets = %+v", got)
	}

	full := got.Saved[1]
	if full.Scope != accounts.ResetFull || full.Model != "" || full.State != accounts.ResetReady {
		t.Errorf("holiday reset = %+v", full)
	}
}

// Codex lists a reset with only its dates and status: it counts, whether it
// can be spent is unknown, and naming nothing it clears, it clears all.
func TestSavedResetsBareCredit(t *testing.T) {
	t.Parallel()

	expires := now.Add(72 * time.Hour)
	inv := accounts.ResetInventory{
		Available: 1,
		Credits: []accounts.Credit{
			{Status: "available", ExpiresAt: expires},
			{Status: "available", ExpiresAt: now.Add(-time.Hour)},
		},
	}

	got := accounts.SavedResets(inv, nil, now)
	if got.Available != 1 || got.Usable != nil || len(got.Saved) != 1 || !got.SoonestExpiresAt.Equal(expires) {
		t.Fatalf("resets = %+v", got)
	}

	if bare := got.Saved[0]; bare.State != accounts.ResetUnknown || bare.Scope != accounts.ResetFull {
		t.Errorf("bare reset = %+v", bare)
	}
}

// A cooldown the provider names holds every spendable reset back until it ends.
func TestSavedResetsCooldown(t *testing.T) {
	t.Parallel()

	inv := accounts.ResetInventory{
		Available: 1, CooldownUntil: now.Add(time.Hour),
		Credits: []accounts.Credit{credit("Full", 1, true, "available", fullClears, holidayExpiry)},
	}

	got := accounts.SavedResets(inv, claudeLimits(), now)
	if !got.CooldownUntil.Equal(now.Add(time.Hour)) || got.Saved[0].State != accounts.ResetCooldown || *got.Usable != 0 {
		t.Errorf("resets = %+v", got)
	}

	inv.CooldownUntil = now.Add(-time.Minute)
	if got = accounts.SavedResets(inv, claudeLimits(), now); !got.CooldownUntil.IsZero() || got.Saved[0].State != accounts.ResetReady {
		t.Errorf("after the cooldown: %+v", got)
	}
}

// Without credits the provider's own counts stand.
func TestSavedResetsCountsOnly(t *testing.T) {
	t.Parallel()

	got := accounts.SavedResets(accounts.ResetInventory{Available: 2, Redeemable: new(1)}, nil, now)
	if got.Available != 2 || got.Usable == nil || *got.Usable != 1 || len(got.Saved) != 0 {
		t.Errorf("resets = %+v", got)
	}
}
