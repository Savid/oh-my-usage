package accounts

import (
	"errors"
	"time"
)

// ErrNoRanking says the gateway does not serve its account ranking (an omp
// without `/v1/usage/ranking`). Accounts then carry no priority: a guess would
// drift from the gateway's real order.
var ErrNoRanking = errors.New("the gateway does not serve its account ranking")

// RankingPlace is one OAuth account's place in the order the gateway picks
// its provider's accounts in for a new conversation, as omp's
// `/v1/usage/ranking` serves it.
type RankingPlace struct {
	Provider     string
	CredentialID int64
	// Position is 0 for the account a new conversation goes to.
	Position int
	// UsageRanked is false when omp ranks the provider without usage.
	UsageRanked bool
	// ReservePct is the provider's default usage reserve; nil when no account
	// policy turns it on.
	ReservePct     *float64
	Blocked        bool
	BlockedUntil   time.Time
	InReserve      bool
	AllowanceSpent bool
	PriorityBoost  bool
	Hot            bool
	UsageMeasured  bool
	// AccountPriority is the configured priority; 0 when unset.
	AccountPriority int
	// SecondaryUsed is the long window's used share as the ranking reads it.
	SecondaryUsed float64
	// SecondaryDeadline is when a saved reset makes the long window's
	// headroom due; zero when none does.
	SecondaryDeadline time.Time
	// BehindBecause is omp's comparator step that put it behind the place
	// before it; empty for the first.
	BehindBecause string
}

// Standing is where an account stands in the gateway's order.
type Standing string

// Standings.
const (
	// StandingRanked is picked in rank order.
	StandingRanked Standing = "ranked"
	// StandingLater is held back while a sibling is free.
	StandingLater Standing = "later"
	// StandingLast is blocked or paused: picked only when every sibling is.
	StandingLast Standing = "last"
)

// Priority is where the gateway would pick an account for a new conversation
// and why, read from the gateway's own ranking.
type Priority struct {
	RankingPlace
	Standing Standing
	// Rank is Position+1 for a ranked account; zero otherwise.
	Rank int
	// Reason is why it stands there, as the API names it.
	Reason string
}

// PriorityOf reads an account's priority from its ranking place. A paused
// account is blocked by its pause, so it reads as paused rather than blocked.
func PriorityOf(place RankingPlace, paused bool) Priority {
	out := Priority{RankingPlace: place, Standing: StandingRanked}

	switch {
	case place.Blocked:
		out.Standing = StandingLast
		out.Reason = "blocked"

		if paused {
			out.Reason = "paused"
		}
	case place.AllowanceSpent:
		out.Standing, out.Reason = StandingLater, "allowance-spent"
	case place.InReserve:
		out.Standing, out.Reason = StandingLater, "reserve"
	case place.Hot:
		out.Standing, out.Reason = StandingLater, "hot"
	case !place.UsageRanked:
		out.Reason = "order"
	case place.PriorityBoost:
		out.Reason = "boost"
	case !place.SecondaryDeadline.IsZero():
		out.Reason = "lapsing"
	case place.BehindBecause == "account-priority" || (place.Position == 0 && place.AccountPriority > 0):
		out.Reason = "priority"
	case !place.UsageMeasured:
		out.Reason = "unmeasured"
	case place.BehindBecause == "order":
		out.Reason = "order"
	default:
		out.Reason = "headroom"
	}

	if out.Standing == StandingRanked {
		out.Rank = place.Position + 1
	}

	return out
}

// ApplyRanking sets each account's Priority from the ranking places, matched
// by provider and broker credential. An account no place names keeps none.
func ApplyRanking(list []Account, places []RankingPlace) {
	type key struct {
		provider string
		id       int64
	}

	byCredential := make(map[key]RankingPlace, len(places))
	for _, p := range places {
		byCredential[key{p.Provider, p.CredentialID}] = p
	}

	for i := range list {
		list[i].Priority = nil

		if list[i].CredentialID == 0 || list[i].Kind == KindAPIKey {
			continue
		}

		if place, ok := byCredential[key{list[i].Provider, list[i].CredentialID}]; ok {
			priority := PriorityOf(place, list[i].Paused)
			list[i].Priority = &priority
		}
	}
}
