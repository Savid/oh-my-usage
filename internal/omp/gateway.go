package omp

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/savid/oh-my-usage/pkg/accounts"
)

// Gateway is an omp auth gateway, reached with its gateway token.
type Gateway struct {
	c *client
}

// NewGateway returns a client for the gateway at baseURL, e.g.
// https://omp.example.com.
func NewGateway(baseURL, token string, httpClient *http.Client) (*Gateway, error) {
	c, err := newClient(baseURL, token, httpClient)
	if err != nil {
		return nil, err
	}

	return &Gateway{c: c}, nil
}

// Version asks the gateway's unauthenticated health check for its version.
func (g *Gateway) Version(ctx context.Context) (string, error) {
	var out struct {
		Version string `json:"version"`
	}

	if err := g.c.do(ctx, http.MethodGet, "/healthz", nil, nil, &out); err != nil {
		return "", err
	}

	return out.Version, nil
}

// Usage reads every account's usage report. The gateway caches for 15 s and
// the broker behind it for about 5 min per account, so polling each minute
// costs the providers nothing extra. The gateway answers an empty list, not an
// error, when its broker is unreachable.
func (g *Gateway) Usage(ctx context.Context) ([]accounts.Report, error) {
	var out struct {
		Reports []usageReport `json:"reports"`
	}

	if err := g.c.do(ctx, http.MethodGet, "/v1/usage", nil, nil, &out); err != nil {
		return nil, err
	}

	reports := make([]accounts.Report, 0, len(out.Reports))
	for _, r := range out.Reports {
		reports = append(reports, r.report())
	}

	return reports, nil
}

// Ranking reads the order the gateway picks each provider's OAuth accounts in
// for a new conversation, from omp's own ranking. It reads the gateway's
// cached usage and refreshes nothing upstream. An omp without
// `/v1/usage/ranking` answers accounts.ErrNoRanking.
func (g *Gateway) Ranking(ctx context.Context) ([]accounts.RankingPlace, error) {
	var out struct {
		Rankings []struct {
			Provider    string   `json:"provider"`
			UsageRanked bool     `json:"usageRanked"`
			ReservePct  *float64 `json:"reservePct"`
			Places      []struct {
				CredentialID      int64   `json:"credentialId"`
				Position          int     `json:"position"`
				Blocked           bool    `json:"blocked"`
				BlockedUntil      int64   `json:"blockedUntil"`
				InReserve         bool    `json:"inReserve"`
				AccountPriority   int     `json:"accountPriority"`
				AllowanceSpent    bool    `json:"allowanceSpent"`
				PriorityBoost     bool    `json:"priorityBoost"`
				Hot               bool    `json:"hot"`
				UsageMeasured     bool    `json:"usageMeasured"`
				SecondaryUsed     float64 `json:"secondaryUsed"`
				SecondaryDeadline int64   `json:"secondaryDeadline"`
				BehindBecause     string  `json:"behindBecause"`
			} `json:"places"`
		} `json:"rankings"`
	}

	if err := g.c.do(ctx, http.MethodGet, "/v1/usage/ranking", nil, nil, &out); err != nil {
		if statusErr, ok := errors.AsType[*StatusError](err); ok && statusErr.Status == http.StatusNotFound {
			return nil, accounts.ErrNoRanking
		}

		return nil, err
	}

	var places []accounts.RankingPlace

	for _, ranking := range out.Rankings {
		for _, p := range ranking.Places {
			places = append(places, accounts.RankingPlace{
				Provider:          ranking.Provider,
				CredentialID:      p.CredentialID,
				Position:          p.Position,
				UsageRanked:       ranking.UsageRanked,
				ReservePct:        ranking.ReservePct,
				Blocked:           p.Blocked,
				BlockedUntil:      fromMillis(p.BlockedUntil),
				InReserve:         p.InReserve,
				AllowanceSpent:    p.AllowanceSpent,
				PriorityBoost:     p.PriorityBoost,
				Hot:               p.Hot,
				UsageMeasured:     p.UsageMeasured,
				AccountPriority:   p.AccountPriority,
				SecondaryUsed:     p.SecondaryUsed,
				SecondaryDeadline: fromMillis(p.SecondaryDeadline),
				BehindBecause:     p.BehindBecause,
			})
		}
	}

	return places, nil
}

// ResetPlan reads what the gateway's saved-reset sweep last planned for each
// account and what it has spent. The gateway answers from memory and asks
// nothing upstream. One without `/v1/usage/reset-plan`, or that spends no saved
// resets, answers accounts.ErrNoResetPlan.
func (g *Gateway) ResetPlan(ctx context.Context) (accounts.ResetForecast, error) {
	// The times are JavaScript numbers, some worked out from settings in hours,
	// so they may carry a fraction.
	var out struct {
		PlannedAt float64 `json:"plannedAt"`
		Plans     []struct {
			Provider     string  `json:"provider"`
			CredentialID int64   `json:"credentialId"`
			CreditID     string  `json:"creditId"`
			State        string  `json:"state"`
			Reason       string  `json:"reason"`
			ExpiresAt    float64 `json:"expiresAt"`
			LimitID      string  `json:"limitId"`
			ResetsAt     float64 `json:"resetsAt"`
			SpendAtUsed  float64 `json:"spendAtUsed"`
			MinUsed      float64 `json:"minUsed"`
			DrainBy      float64 `json:"drainBy"`
			SpendBy      float64 `json:"spendBy"`
			LostBy       float64 `json:"lostBy"`
		} `json:"plans"`
		Spends []struct {
			Provider     string   `json:"provider"`
			CredentialID int64    `json:"credentialId"`
			At           float64  `json:"at"`
			Code         string   `json:"code"`
			LimitID      string   `json:"limitId"`
			Used         *float64 `json:"used"`
		} `json:"spends"`
	}

	if err := g.c.do(ctx, http.MethodGet, "/v1/usage/reset-plan", nil, nil, &out); err != nil {
		if statusErr, ok := errors.AsType[*StatusError](err); ok && statusErr.Status == http.StatusNotFound {
			return accounts.ResetForecast{}, accounts.ErrNoResetPlan
		}

		return accounts.ResetForecast{}, err
	}

	forecast := accounts.ResetForecast{PlannedAt: fromMillis(int64(out.PlannedAt))}

	for _, p := range out.Plans {
		forecast.Plans = append(forecast.Plans, accounts.PlannedReset{
			Provider:     p.Provider,
			CredentialID: p.CredentialID,
			CreditID:     p.CreditID,
			State:        p.State,
			Reason:       p.Reason,
			ExpiresAt:    fromMillis(int64(p.ExpiresAt)),
			LimitID:      p.LimitID,
			ResetsAt:     fromMillis(int64(p.ResetsAt)),
			SpendAtUsed:  p.SpendAtUsed,
			MinUsed:      p.MinUsed,
			FillBy:       fromMillis(int64(p.DrainBy)),
			SpendBy:      fromMillis(int64(p.SpendBy)),
			LostBy:       fromMillis(int64(p.LostBy)),
		})
	}

	for _, s := range out.Spends {
		forecast.Spends = append(forecast.Spends, accounts.ResetAttempt{
			Provider: s.Provider, CredentialID: s.CredentialID, At: fromMillis(int64(s.At)),
			Code: s.Code, LimitID: s.LimitID, Used: s.Used,
		})
	}

	return forecast, nil
}

// usageReport is omp's UsageReport (packages/ai/src/usage.ts). Epoch fields
// are milliseconds.
type usageReport struct {
	Provider  string       `json:"provider"`
	FetchedAt int64        `json:"fetchedAt"`
	Limits    []usageLimit `json:"limits"`
	// Metadata is open-ended and differs per provider; only string values of
	// known keys are read.
	Metadata     map[string]json.RawMessage `json:"metadata"`
	ResetCredits *resetCredits              `json:"resetCredits"`
}

type usageLimit struct {
	ID     string `json:"id"`
	Label  string `json:"label"`
	Status string `json:"status"`
	Window *struct {
		Label      string `json:"label"`
		DurationMs int64  `json:"durationMs"`
		ResetsAt   int64  `json:"resetsAt"`
	} `json:"window"`
	Amount struct {
		Used              *float64 `json:"used"`
		Limit             *float64 `json:"limit"`
		UsedFraction      *float64 `json:"usedFraction"`
		RemainingFraction *float64 `json:"remainingFraction"`
		Unit              string   `json:"unit"`
	} `json:"amount"`
}

// resetCredits is omp's UsageResetCredits.
type resetCredits struct {
	AvailableCount  int    `json:"availableCount"`
	RedeemableCount *int   `json:"redeemableCount"`
	CooldownUntil   string `json:"cooldownUntil"`
	Credits         []struct {
		ID             string             `json:"id"`
		Title          string             `json:"title"`
		Program        string             `json:"program"`
		Status         string             `json:"status"`
		RemainingCount *int               `json:"remainingCount"`
		Usable         *bool              `json:"usable"`
		Clears         []string           `json:"clears"`
		UsedFractions  map[string]float64 `json:"usedFractions"`
		GrantedAt      string             `json:"grantedAt"`
		ExpiresAt      string             `json:"expiresAt"`
	} `json:"credits"`
}

func (r usageReport) report() accounts.Report {
	out := accounts.Report{
		Provider:  r.Provider,
		FetchedAt: fromMillis(r.FetchedAt),
		Email:     r.meta("email"),
		AccountID: r.meta("accountId"),
		OrgID:     r.meta("orgId"),
		OrgName:   r.meta("orgName"),
		Plan:      r.meta("planType"),
		Limits:    make([]accounts.Limit, 0, len(r.Limits)),
	}

	for _, l := range r.Limits {
		amount := accounts.Amount{
			Used:              l.Amount.Used,
			Limit:             l.Amount.Limit,
			UsedFraction:      l.Amount.UsedFraction,
			RemainingFraction: l.Amount.RemainingFraction,
			Unit:              l.Amount.Unit,
		}
		if amount.Empty() {
			continue
		}

		limit := accounts.Limit{
			ID:           l.ID,
			Label:        l.Label,
			Status:       l.Status,
			UsedFraction: amount.Resolve(),
		}

		if l.Window != nil {
			limit.WindowLabel = l.Window.Label
			limit.ResetsAt = fromMillis(l.Window.ResetsAt)
			limit.Window = time.Duration(max(0, l.Window.DurationMs)) * time.Millisecond
		}

		out.Limits = append(out.Limits, limit)
	}

	if r.ResetCredits != nil {
		out.ResetCredits = r.ResetCredits.inventory()
	}

	return out
}

// meta reads a string metadata value; any other type reads as empty.
func (r usageReport) meta(key string) string {
	var value string
	if raw, ok := r.Metadata[key]; ok {
		_ = json.Unmarshal(raw, &value)
	}

	return value
}

func (c resetCredits) inventory() *accounts.ResetInventory {
	out := &accounts.ResetInventory{
		Available:     c.AvailableCount,
		Redeemable:    c.RedeemableCount,
		CooldownUntil: parseTime(c.CooldownUntil),
		Credits:       make([]accounts.Credit, 0, len(c.Credits)),
	}

	for _, credit := range c.Credits {
		out.Credits = append(out.Credits, accounts.Credit{
			ID:            credit.ID,
			Title:         credit.Title,
			Program:       credit.Program,
			Status:        credit.Status,
			Remaining:     credit.RemainingCount,
			Usable:        credit.Usable,
			Clears:        credit.Clears,
			UsedFractions: credit.UsedFractions,
			GrantedAt:     parseTime(credit.GrantedAt),
			ExpiresAt:     parseTime(credit.ExpiresAt),
		})
	}

	return out
}

// parseTime reads omp's ISO timestamps; an empty or unreadable one is zero.
func parseTime(value string) time.Time {
	t, err := time.Parse(time.RFC3339, value)
	if err != nil {
		return time.Time{}
	}

	return t.UTC()
}

// fromMillis converts omp's epoch milliseconds; zero stays the zero time.
func fromMillis(ms int64) time.Time {
	if ms == 0 {
		return time.Time{}
	}

	return time.UnixMilli(ms).UTC()
}
