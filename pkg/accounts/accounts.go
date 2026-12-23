// Package accounts turns what an omp auth gateway and broker report into the
// accounts the UI shows. It is pure: callers pass the clock in.
package accounts

import (
	"cmp"
	"crypto/sha256"
	"encoding/hex"
	"slices"
	"strconv"
	"strings"
	"time"
)

// PauseScope is the block scope a pause uses. omp checks it for every model
// and never clears it from usage evidence, so a pause survives quota resets.
const PauseScope = "account-policy"

// pausedUntil is the deadline every pause carries. omp sets short
// account-policy blocks of its own; only a block with this deadline is a pause.
var pausedUntil = time.Date(2100, time.January, 1, 0, 0, 0, 0, time.UTC)

// PausedUntil returns the deadline that marks a block as a pause.
func PausedUntil() time.Time { return pausedUntil }

// Credential kinds, as the broker names them.
const (
	KindOAuth  = "oauth"
	KindAPIKey = "api_key"
)

// Report is one account's usage as the gateway reports it.
type Report struct {
	Provider  string
	FetchedAt time.Time
	Email     string
	AccountID string
	OrgID     string
	OrgName   string
	Plan      string
	Limits    []Limit
	// ResetCredits is nil when the provider reports no saved resets.
	ResetCredits *ResetInventory
}

// ResetInventory is a provider's saved resets for an account as it lists them,
// spent ones included.
type ResetInventory struct {
	// Available is the provider's own count.
	Available int
	// Redeemable is how many it says can be spent now; nil when it does not say.
	Redeemable *int
	// CooldownUntil is zero when it names no cooldown.
	CooldownUntil time.Time
	Credits       []Credit
}

// Limit is one usage window of an account.
type Limit struct {
	ID          string
	Label       string
	WindowLabel string
	// UsedFraction is 0..1, above 1 for overage; nil when the provider did not
	// report an amount.
	UsedFraction *float64
	Status       string
	// ResetsAt is zero when the provider gave no reset time.
	ResetsAt time.Time
	// Window is how long the window lasts; zero when the provider did not say.
	Window time.Duration
}

// Resets counts an account's saved limit resets.
type Resets struct {
	Available int
	// Usable is how many can be spent now; nil when the provider does not say.
	Usable *int
	// SoonestExpiresAt is when the first reset that can be spent, or may be,
	// expires; zero when none has an expiry.
	SoonestExpiresAt time.Time
	// CooldownUntil is zero when the provider names no cooldown.
	CooldownUntil time.Time
	// Saved lists the unspent resets the provider described, soonest expiry
	// first; it may be shorter than Available.
	Saved []SavedReset
}

// ResetState says whether a saved reset can be spent now.
type ResetState string

// Reset states.
const (
	ResetReady       ResetState = "ready"
	ResetCooldown    ResetState = "cooldown"
	ResetUnavailable ResetState = "unavailable"
	ResetUnknown     ResetState = "unknown"
)

// ResetScope says what spending a saved reset clears.
type ResetScope string

// Reset scopes.
const (
	// ResetFull clears the account's own windows.
	ResetFull ResetScope = "full"
	// ResetModel clears only a model's own limit (and the short window with it).
	ResetModel ResetScope = "model"
)

// SavedReset is one limit reset an account holds and has not spent.
type SavedReset struct {
	// ID is the provider's own; empty when it gave none.
	ID string
	// Title is the provider's name for it; empty when it gave none.
	Title   string
	Program string
	// Status is the provider's own; empty when it gave none.
	Status string
	// Remaining is how many resets it holds; nil when the provider does not say.
	Remaining *int
	// Usable is whether it can be spent now; nil when the provider does not say.
	Usable *bool
	State  ResetState
	Scope  ResetScope
	// Model names the model whose limit it clears when Scope is ResetModel.
	Model string
	// Clears lists the IDs of the limits spending it would reset.
	Clears []string
	// UsedFractions is each cleared limit's used share when the provider last
	// said, by limit ID.
	UsedFractions map[string]float64
	// GrantedAt is zero when the provider does not say.
	GrantedAt time.Time
	// ExpiresAt is zero when it does not expire.
	ExpiresAt time.Time
	// Planned is whether the account's ResetPlan is for it.
	Planned bool
}

// Credit is one reset credit as the provider lists it, spent or not.
type Credit struct {
	// ID is empty when the provider gave none.
	ID            string
	Title         string
	Program       string
	Status        string
	Remaining     *int
	Usable        *bool
	Clears        []string
	UsedFractions map[string]float64
	GrantedAt     time.Time
	ExpiresAt     time.Time
}

// Spent reports whether a credit holds nothing more to spend: the provider
// says none remain, or calls it redeemed or expired, or it has expired.
func (c Credit) Spent(now time.Time) bool {
	if c.Remaining != nil && *c.Remaining <= 0 {
		return true
	}

	switch strings.ToLower(c.Status) {
	case "redeemed", "expired", "consumed", "used":
		return true
	}

	return !c.ExpiresAt.IsZero() && !c.ExpiresAt.After(now)
}

// SavedResets turns a provider's reset inventory into an account's saved
// resets: only unspent ones count, the soonest expiry is taken among those
// that can be spent or may be, and each says what it clears among limits. The
// provider's own counts stand only when it describes no credits.
func SavedResets(inv ResetInventory, limits []Limit, now time.Time) *Resets {
	redeemable := inv.Redeemable

	out := &Resets{Available: max(0, inv.Available), Usable: redeemable}
	if inv.CooldownUntil.After(now) {
		out.CooldownUntil = inv.CooldownUntil
	}

	credits := inv.Credits
	if len(credits) == 0 {
		return out
	}

	held, ready := 0, 0
	known := false

	for _, c := range credits {
		if c.Spent(now) {
			continue
		}

		saved := savedReset(c, limits, !out.CooldownUntil.IsZero())

		count := 1
		if c.Remaining != nil {
			count = *c.Remaining
		}

		held += count
		known = known || c.Usable != nil

		if saved.State == ResetReady {
			ready += count
		}

		if saved.State != ResetUnavailable && !saved.ExpiresAt.IsZero() &&
			(out.SoonestExpiresAt.IsZero() || saved.ExpiresAt.Before(out.SoonestExpiresAt)) {
			out.SoonestExpiresAt = saved.ExpiresAt
		}

		out.Saved = append(out.Saved, saved)
	}

	slices.SortStableFunc(out.Saved, bySoonestExpiry)

	// The credits are the evidence: a provider count that includes spent or
	// expired ones does not stand against them.
	out.Available = held
	if redeemable == nil && known {
		out.Usable = &ready
	} else if redeemable != nil {
		out.Usable = new(int)
		*out.Usable = min(max(0, *redeemable), held)
	}

	return out
}

func savedReset(c Credit, limits []Limit, coolingDown bool) SavedReset {
	saved := SavedReset{
		ID: c.ID, Title: c.Title, Program: c.Program, Status: c.Status, Remaining: c.Remaining, Usable: c.Usable,
		Clears: c.Clears, UsedFractions: c.UsedFractions, GrantedAt: c.GrantedAt, ExpiresAt: c.ExpiresAt,
		State: resetState(c, coolingDown),
	}
	saved.Scope, saved.Model = resetScope(c.Clears, limits)

	return saved
}

// bySoonestExpiry orders resets by expiry, those that never expire last.
func bySoonestExpiry(x, y SavedReset) int {
	if x.ExpiresAt.IsZero() != y.ExpiresAt.IsZero() {
		if x.ExpiresAt.IsZero() {
			return 1
		}

		return -1
	}

	return x.ExpiresAt.Compare(y.ExpiresAt)
}

func resetState(c Credit, coolingDown bool) ResetState {
	switch {
	case c.Usable != nil && *c.Usable:
		if coolingDown {
			return ResetCooldown
		}

		return ResetReady
	case strings.EqualFold(c.Status, "unavailable") || (c.Usable != nil && !*c.Usable && !coolingDown):
		return ResetUnavailable
	case coolingDown:
		return ResetCooldown
	}

	return ResetUnknown
}

// resetScope says what a reset clearing ids clears: the account's own windows
// when it names none or any window that is not a model's own, else the model
// whose limit it clears ("Fable" for "Claude 7 Day (Fable)").
func resetScope(ids []string, limits []Limit) (ResetScope, string) {
	if len(ids) == 0 {
		return ResetFull, ""
	}

	model := ""
	short := true

	for _, id := range ids {
		limit, ok := findLimit(limits, id)
		if name := modelOf(limit.Label); ok && name != "" {
			model = name

			continue
		}

		if ok && limit.Window > 0 && limit.Window <= 24*time.Hour {
			continue
		}

		if !ok && strings.Count(id, ":") >= 2 {
			// An extra limit omp names but the provider did not report, such as
			// a per-app week: it does not make a model reset full.
			continue
		}

		short = false
	}

	if model != "" && short {
		return ResetModel, model
	}

	return ResetFull, ""
}

func findLimit(limits []Limit, id string) (Limit, bool) {
	for _, l := range limits {
		if l.ID == id {
			return l, true
		}
	}

	return Limit{}, false
}

// modelOf reads the model a limit is kept for from its label's parentheses.
func modelOf(label string) string {
	open := strings.LastIndexByte(label, '(')
	if open < 0 || !strings.HasSuffix(label, ")") {
		return ""
	}

	return strings.TrimSpace(label[open+1 : len(label)-1])
}

// Credential is one stored login or API key in the broker, without secrets.
type Credential struct {
	ID        int64
	Provider  string
	Kind      string
	Email     string
	AccountID string
	OrgID     string
	OrgName   string
	Blocks    []Block
}

// Block stops a credential from being picked until a deadline.
type Block struct {
	Scope string
	Until time.Time
}

// Paused reports whether the credential carries a pause.
func (c Credential) Paused(now time.Time) bool {
	paused, _ := blockState(c.Blocks, now)

	return paused
}

// Account is one login or API key with its usage.
type Account struct {
	// ID is stable across restarts and does not change when a broker is added.
	ID       string
	Provider string
	// Kind is empty when no broker credential is known for the account.
	Kind    string
	Email   string
	OrgName string
	Plan    string
	// CredentialID is the broker's row ID; zero when unknown.
	CredentialID int64
	Paused       bool
	// BlockedUntil is when omp's own longest block ends; zero when none.
	BlockedUntil time.Time
	// Blocks are omp's own live blocks, the one that ends last first. A pause
	// is not among them.
	Blocks []Block
	Limits []Limit
	Resets *Resets
	// FetchedAt is when the provider reported the usage; zero without a report.
	FetchedAt time.Time
	// Priority is nil when the gateway serves no ranking or does not rank the
	// account.
	Priority *Priority
	// ResetPlan is nil when the gateway plans no saved reset for the account or
	// does not say.
	ResetPlan *ResetPlan
	// ResetSpent is nil when the gateway has spent none for it since it started.
	ResetSpent *ResetSpent
}

// Pausable reports whether the account has a broker credential to block.
func (a Account) Pausable() bool { return a.CredentialID != 0 }

// ProviderKey is the key the broker files the account's blocks under.
func (a Account) ProviderKey() string { return a.Provider + ":" + a.Kind }

// Amount is how a provider states a limit's usage; any field may be missing.
type Amount struct {
	Used              *float64
	Limit             *float64
	UsedFraction      *float64
	RemainingFraction *float64
	Unit              string
}

// Empty reports a cap of nothing with nothing spent against it, such as a
// business plan's spend cap with no credits set up. That is no limit to use
// up, whatever share or status the provider puts on it: omp calls it spent.
func (a Amount) Empty() bool {
	return a.Limit != nil && *a.Limit == 0 && a.Used != nil && *a.Used == 0
}

// Resolve returns the used share of a limit the way omp's own usage views
// work it out: explicit fraction, used/limit, percent used, inverted remaining.
func (a Amount) Resolve() *float64 {
	switch {
	case a.UsedFraction != nil:
		return a.UsedFraction
	case a.Used != nil && a.Limit != nil && *a.Limit > 0:
		v := *a.Used / *a.Limit

		return &v
	case a.Unit == "percent" && a.Used != nil:
		v := *a.Used / 100

		return &v
	case a.RemainingFraction != nil:
		v := max(0, 1-*a.RemainingFraction)

		return &v
	}

	return nil
}

// Merge joins usage reports with broker credentials. Every credential and
// every report appears once: a report joins the credential with the same
// identity, and what has no partner stands alone. credentials is empty when no
// broker is configured.
func Merge(reports []Report, credentials []Credential, now time.Time) []Account {
	out := make([]Account, 0, max(len(reports), len(credentials)))
	used := make([]bool, len(reports))
	ids := make(map[string]bool, cap(out))

	for _, c := range credentials {
		a := Account{
			Provider:     c.Provider,
			Kind:         c.Kind,
			Email:        c.Email,
			OrgName:      c.OrgName,
			CredentialID: c.ID,
		}
		a.Paused, a.Blocks = blockState(c.Blocks, now)
		if len(a.Blocks) > 0 {
			a.BlockedUntil = a.Blocks[0].Until
		}

		identity := identityOf(c.Email, c.OrgID, c.AccountID)

		if i := matchReport(reports, used, c); i >= 0 {
			used[i] = true
			a.applyReport(reports[i], now)
			identity = identityOf(reports[i].Email, reports[i].OrgID, reports[i].AccountID)
		} else if identity == "" {
			identity = "cred:" + strconv.FormatInt(c.ID, 10)
		}

		a.ID = uniqueID(ids, c.Provider, identity, c.ID)
		out = append(out, a)
	}

	for i, r := range reports {
		if used[i] {
			continue
		}

		a := Account{Provider: r.Provider}
		a.applyReport(r, now)
		a.ID = uniqueID(ids, r.Provider, identityOf(r.Email, r.OrgID, r.AccountID), 0)
		out = append(out, a)
	}

	slices.SortStableFunc(out, func(x, y Account) int {
		return cmp.Or(cmp.Compare(x.Provider, y.Provider), cmp.Compare(x.Email, y.Email), cmp.Compare(x.ID, y.ID))
	})

	return out
}

func (a *Account) applyReport(r Report, now time.Time) {
	a.Email = cmp.Or(r.Email, a.Email)
	a.OrgName = cmp.Or(r.OrgName, a.OrgName)
	a.Plan = r.Plan

	// Codex reports the plan as the organisation's name too.
	if a.OrgName == a.Plan {
		a.OrgName = ""
	}

	a.Limits = r.Limits
	a.Resets = nil

	if r.ResetCredits != nil {
		a.Resets = SavedResets(*r.ResetCredits, r.Limits, now)
	}
	a.FetchedAt = r.FetchedAt
}

// blockState splits a credential's live blocks into the pause and omp's
// own, the one that ends last first.
func blockState(blocks []Block, now time.Time) (paused bool, own []Block) {
	for _, b := range blocks {
		if !b.Until.After(now) {
			continue
		}

		if b.Scope == PauseScope && !b.Until.Before(pausedUntil) {
			paused = true

			continue
		}

		own = append(own, b)
	}

	slices.SortStableFunc(own, func(x, y Block) int { return y.Until.Compare(x.Until) })

	return paused, own
}

// matchReport finds the unused report for a credential: same provider and
// same identity. A credential without an identity (an API key) takes the
// provider's first report that has none either.
func matchReport(reports []Report, used []bool, c Credential) int {
	for i, r := range reports {
		if used[i] || r.Provider != c.Provider {
			continue
		}

		if sameIdentity(c, r) {
			return i
		}
	}

	return -1
}

func sameIdentity(c Credential, r Report) bool {
	switch {
	case c.Email != "" && r.Email != "":
		if !strings.EqualFold(c.Email, r.Email) {
			return false
		}

		return c.OrgID == "" || r.OrgID == "" || c.OrgID == r.OrgID
	case c.AccountID != "" && r.AccountID != "":
		return c.AccountID == r.AccountID
	}

	return c.Email == "" && c.AccountID == "" && r.Email == "" && r.AccountID == ""
}

func identityOf(email, orgID, accountID string) string {
	switch {
	case email != "":
		return "email:" + strings.ToLower(email) + "|org:" + orgID
	case accountID != "":
		return "account:" + accountID
	}

	return ""
}

// uniqueID hashes provider and identity into an opaque ID. Two accounts that
// would share one (two API keys of a provider) fall back to the credential.
func uniqueID(seen map[string]bool, provider, identity string, credentialID int64) string {
	id := hashID(provider, identity)
	for n := 0; seen[id]; n++ {
		id = hashID(provider, identity+"#"+strconv.FormatInt(credentialID, 10)+"/"+strconv.Itoa(n))
	}

	seen[id] = true

	return id
}

func hashID(provider, identity string) string {
	sum := sha256.Sum256([]byte(provider + "\x00" + identity))

	return hex.EncodeToString(sum[:8])
}
