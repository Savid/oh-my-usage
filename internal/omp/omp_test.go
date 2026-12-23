package omp_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/savid/oh-my-usage/internal/omp"
	"github.com/savid/oh-my-usage/pkg/accounts"
	"github.com/savid/oh-my-usage/pkg/requests"
	"github.com/savid/oh-my-usage/pkg/traffic"
)

const token = "test-token"

// serve answers each "METHOD /path" with a canned handler and fails the test
// on a request without the bearer token.
func serve(t *testing.T, routes map[string]http.HandlerFunc) *httptest.Server {
	t.Helper()

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/healthz" && r.Header.Get("Authorization") != "Bearer "+token {
			t.Errorf("%s %s: Authorization = %q", r.Method, r.URL.Path, r.Header.Get("Authorization"))
		}

		handler, ok := routes[r.Method+" "+r.URL.Path]
		if !ok {
			http.Error(w, `{"error":"No route"}`, http.StatusNotFound)

			return
		}

		handler(w, r)
	}))
	t.Cleanup(srv.Close)

	return srv
}

func fixture(t *testing.T, name string) http.HandlerFunc {
	t.Helper()

	body, err := os.ReadFile("testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}

	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(body)
	}
}

func TestGatewayUsage(t *testing.T) {
	t.Parallel()

	srv := serve(t, map[string]http.HandlerFunc{"GET /v1/usage": fixture(t, "usage.json")})

	gateway, err := omp.NewGateway(srv.URL+"/", token, srv.Client())
	if err != nil {
		t.Fatal(err)
	}

	reports, err := gateway.Usage(context.Background())
	if err != nil {
		t.Fatal(err)
	}

	if len(reports) != 4 {
		t.Fatalf("got %d reports, want 4", len(reports))
	}

	one := reports[0]
	if one.Provider != "anthropic" || one.Email != "one@example.com" || one.OrgName != "one@example.com's Organization" {
		t.Errorf("identity: %+v", one)
	}

	if one.FetchedAt.IsZero() || one.FetchedAt.Location() != time.UTC {
		t.Errorf("fetchedAt = %v, want a UTC time", one.FetchedAt)
	}

	week := one.Limits[0]
	if week.ID != "anthropic:7d" || week.Label != "Claude 7 Day" || week.WindowLabel != "7 Day" || week.Status != "ok" {
		t.Errorf("limit: %+v", week)
	}

	if week.UsedFraction == nil || *week.UsedFraction != 0.76 || week.ResetsAt.IsZero() || week.Window != 7*24*time.Hour {
		t.Errorf("limit amount: %+v", week)
	}

	if inv := one.ResetCredits; inv == nil || inv.Available != 2 || inv.Redeemable == nil || *inv.Redeemable != 1 || len(inv.Credits) != 2 {
		t.Errorf("resets: %+v", one.ResetCredits)
	}

	codex := reports[2]
	// Codex says neither how many resets are usable nor which.
	if codex.Plan != "pro" || codex.ResetCredits == nil || codex.ResetCredits.Available != 1 || codex.ResetCredits.Redeemable != nil {
		t.Errorf("codex: %+v resets %+v", codex, codex.ResetCredits)
	}

	key := reports[3]
	if key.Email != "" || key.Plan != "OpenCode Go" || key.ResetCredits != nil || len(key.Limits) != 3 {
		t.Errorf("API key report: %+v", key)
	}
}

// Each reset credit is read as far as the provider describes it: what it is,
// how many it holds, what it would clear, whether it can be spent and its dates.
func TestGatewayUsageSavedResets(t *testing.T) {
	t.Parallel()

	srv := serve(t, map[string]http.HandlerFunc{"GET /v1/usage": fixture(t, "usage.json")})

	gateway, err := omp.NewGateway(srv.URL, token, srv.Client())
	if err != nil {
		t.Fatal(err)
	}

	reports, err := gateway.Usage(context.Background())
	if err != nil {
		t.Fatal(err)
	}

	saved := reports[0].ResetCredits.Credits
	if len(saved) != 2 {
		t.Fatalf("saved resets: %+v", saved)
	}

	full := saved[0]
	if full.Title != "One full limit reset (November 2026)" || full.Usable == nil || !*full.Usable ||
		full.Program != "cedar_ember" || full.Status != "available" || full.Remaining == nil || *full.Remaining != 1 ||
		full.UsedFractions["anthropic:7d"] != 0.76 ||
		!full.GrantedAt.Equal(time.Date(2026, time.November, 10, 21, 30, 0, 0, time.UTC)) ||
		!slices.Equal(full.Clears, []string{"anthropic:7d", "anthropic:7d:fable"}) ||
		!full.ExpiresAt.Equal(time.Date(2026, time.December, 10, 22, 0, 0, 0, time.UTC)) {
		t.Errorf("saved reset: %+v", full)
	}

	// Codex gives a reset only its dates and status.
	bare := reports[2].ResetCredits.Credits
	if len(bare) != 1 || bare[0].Title != "" || bare[0].Usable != nil || len(bare[0].Clears) != 0 || bare[0].ExpiresAt.IsZero() ||
		bare[0].Remaining != nil || bare[0].Status != "available" {
		t.Errorf("codex saved resets: %+v", bare)
	}
}

// The ranking is read place by place, each tagged with its provider's
// ranking-wide fields; omp's epoch milliseconds become UTC times.
func TestGatewayRanking(t *testing.T) {
	t.Parallel()

	srv := serve(t, map[string]http.HandlerFunc{"GET /v1/usage/ranking": fixture(t, "ranking.json")})

	gateway, err := omp.NewGateway(srv.URL, token, srv.Client())
	if err != nil {
		t.Fatal(err)
	}

	places, err := gateway.Ranking(context.Background())
	if err != nil {
		t.Fatal(err)
	}

	if len(places) != 3 {
		t.Fatalf("places: %+v", places)
	}

	first := places[0]
	if first.Provider != "anthropic" || first.CredentialID != 6 || first.Position != 0 || !first.UsageRanked ||
		first.ReservePct == nil || *first.ReservePct != 10 || first.SecondaryUsed != 0.42 || !first.UsageMeasured ||
		!first.SecondaryDeadline.Equal(time.UnixMilli(1795086400000).UTC()) || first.BehindBecause != "" || !first.BlockedUntil.IsZero() {
		t.Errorf("first place: %+v", first)
	}

	blocked := places[1]
	if !blocked.Blocked || !blocked.BlockedUntil.Equal(time.UnixMilli(1795010000000).UTC()) ||
		blocked.AccountPriority != 5 || blocked.BehindBecause != "blocked" || !blocked.SecondaryDeadline.IsZero() {
		t.Errorf("blocked place: %+v", blocked)
	}

	if codex := places[2]; codex.Provider != "openai-codex" || codex.UsageRanked || codex.ReservePct != nil {
		t.Errorf("codex place: %+v", codex)
	}
}

// An omp without the endpoint answers 404: that is no ranking, not a failure.
func TestGatewayRankingUnsupported(t *testing.T) {
	t.Parallel()

	stock := serve(t, map[string]http.HandlerFunc{})
	broken := serve(t, map[string]http.HandlerFunc{"GET /v1/usage/ranking": func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, `{"error":"internal error"}`, http.StatusInternalServerError)
	}})

	for name, srv := range map[string]*httptest.Server{"stock": stock, "broken": broken} {
		gateway, err := omp.NewGateway(srv.URL, token, srv.Client())
		if err != nil {
			t.Fatal(err)
		}

		_, err = gateway.Ranking(context.Background())
		if err == nil {
			t.Errorf("%s: Ranking() succeeded", name)

			continue
		}

		if none := errors.Is(err, accounts.ErrNoRanking); none != (name == "stock") {
			t.Errorf("%s: errors.Is(%v, ErrNoRanking) = %t", name, err, none)
		}
	}
}

// The plan keeps the planner's own state and reason; a time the gateway worked
// out from hours may carry a fraction of a millisecond, and one it leaves out
// is zero.
func TestGatewayResetPlan(t *testing.T) {
	t.Parallel()

	srv := serve(t, map[string]http.HandlerFunc{"GET /v1/usage/reset-plan": fixture(t, "reset-plan.json")})

	gateway, err := omp.NewGateway(srv.URL, token, srv.Client())
	if err != nil {
		t.Fatal(err)
	}

	forecast, err := gateway.ResetPlan(context.Background())
	if err != nil {
		t.Fatal(err)
	}

	if !forecast.PlannedAt.Equal(time.UnixMilli(1795000000000)) || len(forecast.Plans) != 2 || len(forecast.Spends) != 2 {
		t.Fatalf("forecast: %+v", forecast)
	}

	want := accounts.PlannedReset{ //nolint:gosec // G101: a saved reset's ID, not a credential
		Provider: "anthropic", CredentialID: 6, CreditID: "full-reset-2611", State: "next-window", Reason: "next-window",
		ExpiresAt: time.UnixMilli(1795150740000).UTC(), LimitID: "anthropic:7d", ResetsAt: time.UnixMilli(1795004140000).UTC(),
		SpendAtUsed: 0.98, MinUsed: 0.25, FillBy: time.UnixMilli(1794977940000).UTC(),
		SpendBy: time.UnixMilli(1795129140000).UTC(), LostBy: time.UnixMilli(1795150740000).UTC(),
	}
	if forecast.Plans[0] != want {
		t.Errorf("plan = %+v, want %+v", forecast.Plans[0], want)
	}

	if held := forecast.Plans[1]; held.State != "held" || held.Reason != "window-disabled" || !held.SpendBy.IsZero() {
		t.Errorf("held plan: %+v", held)
	}

	if spend := forecast.Spends[0]; spend.Code != "reset" || spend.CredentialID != 9 || spend.Used == nil || *spend.Used != 0.98 {
		t.Errorf("spend: %+v", spend)
	}

	stock := serve(t, map[string]http.HandlerFunc{})
	if gateway, err = omp.NewGateway(stock.URL, token, stock.Client()); err != nil {
		t.Fatal(err)
	}

	if _, err = gateway.ResetPlan(context.Background()); !errors.Is(err, accounts.ErrNoResetPlan) {
		t.Errorf("a gateway without a plan: %v", err)
	}
}

func TestGatewayUsageToleratesOddMetadata(t *testing.T) {
	t.Parallel()

	srv := serve(t, map[string]http.HandlerFunc{"GET /v1/usage": func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"reports":[{"provider":"x","fetchedAt":0,"limits":[
			{"id":"a","label":"A","amount":{"unit":"tokens"}}],
			"metadata":{"email":42,"orgName":{"nested":true},"planType":"team"}}]}`)
	}})

	gateway, err := omp.NewGateway(srv.URL, token, srv.Client())
	if err != nil {
		t.Fatal(err)
	}

	reports, err := gateway.Usage(context.Background())
	if err != nil {
		t.Fatal(err)
	}

	got := reports[0]
	if got.Email != "" || got.OrgName != "" || got.Plan != "team" || !got.FetchedAt.IsZero() {
		t.Errorf("report: %+v", got)
	}

	if got.Limits[0].UsedFraction != nil || !got.Limits[0].ResetsAt.IsZero() {
		t.Errorf("limit without an amount or window: %+v", got.Limits[0])
	}
}

func TestGatewayUsageDropsEmptyCaps(t *testing.T) {
	t.Parallel()

	// A business plan with no credits set up: omp calls its spend cap spent.
	srv := serve(t, map[string]http.HandlerFunc{"GET /v1/usage": func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"reports":[{"provider":"openai-codex","fetchedAt":0,"limits":[
			{"id":"openai-codex:primary","label":"7 days","status":"ok",
			 "window":{"durationMs":604800000,"resetsAt":1795662845000},
			 "amount":{"used":0,"limit":100,"usedFraction":0,"unit":"percent"}},
			{"id":"openai-codex:spend-cap","label":"Spend cap","status":"exhausted",
			 "window":{"resetsAt":1796083200000},
			 "amount":{"used":0,"limit":0,"remaining":0,"usedFraction":1,"remainingFraction":0,"unit":"credits"}}]}]}`)
	}})

	gateway, err := omp.NewGateway(srv.URL, token, srv.Client())
	if err != nil {
		t.Fatal(err)
	}

	reports, err := gateway.Usage(context.Background())
	if err != nil {
		t.Fatal(err)
	}

	limits := reports[0].Limits
	if len(limits) != 1 || limits[0].ID != "openai-codex:primary" {
		t.Fatalf("limits = %+v, want only the weekly window", limits)
	}
}

func TestGatewayVersion(t *testing.T) {
	t.Parallel()

	srv := serve(t, map[string]http.HandlerFunc{"GET /healthz": func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"ok":true,"version":"18.19.0"}`)
	}})

	gateway, err := omp.NewGateway(srv.URL, token, srv.Client())
	if err != nil {
		t.Fatal(err)
	}

	version, err := gateway.Version(context.Background())
	if err != nil || version != "18.19.0" {
		t.Fatalf("Version() = %q, %v", version, err)
	}
}

func TestStatusError(t *testing.T) {
	t.Parallel()

	srv := serve(t, map[string]http.HandlerFunc{"GET /v1/usage": func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusForbidden)
		_, _ = io.WriteString(w, `{"error":"client tokens cannot read gateway-wide usage or credential health"}`)
	}})

	gateway, err := omp.NewGateway(srv.URL, token, srv.Client())
	if err != nil {
		t.Fatal(err)
	}

	_, err = gateway.Usage(context.Background())

	var status *omp.StatusError
	if !errors.As(err, &status) || status.Status != http.StatusForbidden {
		t.Fatalf("err = %v, want a 403 StatusError", err)
	}

	if !strings.Contains(err.Error(), "client tokens cannot read") || strings.Contains(err.Error(), srv.URL) {
		t.Errorf("error %q: want the detail and no URL", err)
	}
}

func TestTransportErrorHidesURL(t *testing.T) {
	t.Parallel()

	srv := serve(t, nil)
	url := srv.URL
	srv.Close()

	gateway, err := omp.NewGateway(url, token, http.DefaultClient)
	if err != nil {
		t.Fatal(err)
	}

	_, err = gateway.Usage(context.Background())
	if err == nil || strings.Contains(err.Error(), url) {
		t.Fatalf("err = %v, want an error without the URL", err)
	}
}

func TestNewRejectsBadInput(t *testing.T) {
	t.Parallel()

	for _, tc := range []struct{ url, token string }{
		{"", token},
		{"omp.example.com", token},
		{"ftp://omp.example.com", token},
		{"http://omp.example.com", ""},
	} {
		if _, err := omp.NewGateway(tc.url, tc.token, http.DefaultClient); err == nil {
			t.Errorf("NewGateway(%q, %q): no error", tc.url, tc.token)
		}

		if _, err := omp.NewBroker(tc.url, tc.token, http.DefaultClient); err == nil {
			t.Errorf("NewBroker(%q, %q): no error", tc.url, tc.token)
		}
	}
}

func TestBrokerCredentials(t *testing.T) {
	t.Parallel()

	srv := serve(t, map[string]http.HandlerFunc{"GET /v1/snapshot": func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("OMP-Auth-Broker-Capabilities"); got != "codex-meter-block-scopes" {
			t.Errorf("capabilities header = %q", got)
		}

		fixture(t, "snapshot.json")(w, r)
	}})

	broker, err := omp.NewBroker(srv.URL, token, srv.Client())
	if err != nil {
		t.Fatal(err)
	}

	credentials, err := broker.Credentials(context.Background())
	if err != nil {
		t.Fatal(err)
	}

	if len(credentials) != 5 {
		t.Fatalf("got %d credentials, want 5", len(credentials))
	}

	seat := credentials[1]
	if seat.ID != 6 || seat.Provider != "anthropic" || seat.Kind != accounts.KindOAuth || seat.Email != "two@example.com" || seat.OrgName != "Two Org" {
		t.Errorf("seat: %+v", seat)
	}

	if len(seat.Blocks) != 2 || seat.Blocks[0].Scope != accounts.PauseScope || !seat.Blocks[0].Until.Equal(accounts.PausedUntil()) {
		t.Errorf("blocks: %+v", seat.Blocks)
	}

	key := credentials[3]
	if key.Kind != accounts.KindAPIKey || key.Email != "" || len(key.Blocks) != 0 {
		t.Errorf("API key: %+v", key)
	}

	// The fixture's snapshot carries an access token or API key on every
	// credential; none may survive decoding.
	if dump := fmt.Sprintf("%+v", credentials); strings.Contains(dump, "SECRET") {
		t.Errorf("a secret survived decoding: %s", dump)
	}
}

func TestBrokerBlocks(t *testing.T) {
	t.Parallel()

	var got []string

	record := func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)

		var compact map[string]any
		if err := json.Unmarshal(body, &compact); err != nil {
			t.Errorf("body %q: %v", body, err)
		}

		if r.Header.Get("Content-Type") != "application/json" {
			t.Errorf("Content-Type = %q", r.Header.Get("Content-Type"))
		}

		got = append(got, r.Method+" "+string(body))
		_, _ = io.WriteString(w, `{"ok":true}`)
	}
	srv := serve(t, map[string]http.HandlerFunc{
		"POST /v1/credential/6/block":   record,
		"DELETE /v1/credential/6/block": record,
	})

	broker, err := omp.NewBroker(srv.URL, token, srv.Client())
	if err != nil {
		t.Fatal(err)
	}

	ctx := context.Background()
	if err = broker.SetBlock(ctx, 6, "anthropic:oauth", accounts.PauseScope, accounts.PausedUntil()); err != nil {
		t.Fatal(err)
	}

	if err = broker.DeleteBlock(ctx, 6, "anthropic:oauth", accounts.PauseScope); err != nil {
		t.Fatal(err)
	}

	want := []string{
		`POST {"providerKey":"anthropic:oauth","blockScope":"account-policy","blockedUntilMs":4102444800000}`,
		`DELETE {"providerKey":"anthropic:oauth","blockScope":"account-policy"}`,
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("requests:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}

	err = broker.SetBlock(ctx, 99, "anthropic:oauth", accounts.PauseScope, accounts.PausedUntil())

	var status *omp.StatusError
	if !errors.As(err, &status) || status.Status != http.StatusNotFound {
		t.Errorf("unknown credential: err = %v, want a 404 StatusError", err)
	}
}

func TestBrokerClientUsage(t *testing.T) {
	t.Parallel()

	var queries []string

	srv := serve(t, map[string]http.HandlerFunc{"GET /v1/usage/clients": func(w http.ResponseWriter, r *http.Request) {
		queries = append(queries, r.URL.RawQuery)

		fixture(t, "clients.json")(w, r)
	}})

	broker, err := omp.NewBroker(srv.URL, token, srv.Client())
	if err != nil {
		t.Fatal(err)
	}

	ctx := context.Background()

	got, err := broker.ClientUsage(ctx, time.Time{})
	if err != nil {
		t.Fatal(err)
	}

	if _, err = broker.ClientUsage(ctx, time.UnixMilli(1794527527000)); err != nil {
		t.Fatal(err)
	}

	// No moment asks for everything; a moment is sent in milliseconds.
	if len(queries) != 2 || queries[0] != "" || queries[1] != "sinceMs=1794527527000" {
		t.Errorf("queries = %q", queries)
	}

	if !got.GeneratedAt.Equal(time.UnixMilli(1794531127939)) || got.Hostnames["install-1"] != "gateway-host" ||
		got.Hostnames["install-2"] != "laptop" {
		t.Errorf("summary = %+v", got)
	}

	claude := got.Counts[traffic.Key{InstallID: "install-1", App: "gateway", Provider: "anthropic"}]
	want := traffic.Counts{
		Requests: 15744, InputTokens: 33572, OutputTokens: 13962540,
		CacheReadTokens: 3938510231, CacheWriteTokens: 68159614, CostUSD: 1772.41885576,
	}

	if claude != want {
		t.Errorf("gateway to Anthropic = %+v, want %+v", claude, want)
	}

	// One client's two rows for the same application and provider add up.
	laptop := got.Counts[traffic.Key{InstallID: "install-2", App: "omp", Provider: "anthropic"}]
	if len(got.Counts) != 3 || laptop.Requests != 12 || laptop.OutputTokens != 700 || laptop.CostUSD != 1.5 {
		t.Errorf("counts = %+v", got.Counts)
	}
}

func TestBrokerClientUsageFails(t *testing.T) {
	t.Parallel()

	srv := serve(t, map[string]http.HandlerFunc{"GET /v1/usage/clients": func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, `{"error":"Unauthorized"}`, http.StatusUnauthorized)
	}})

	broker, err := omp.NewBroker(srv.URL, token, srv.Client())
	if err != nil {
		t.Fatal(err)
	}

	_, err = broker.ClientUsage(context.Background(), time.Time{})
	if err == nil || !strings.Contains(err.Error(), "HTTP 401: Unauthorized") {
		t.Errorf("error = %v", err)
	}
}

func TestGatewayRequests(t *testing.T) {
	t.Parallel()

	srv := serve(t, map[string]http.HandlerFunc{"GET /v1/usage/requests": func(w http.ResponseWriter, r *http.Request) {
		if got := r.URL.Query(); got.Get("after") != "41" || got.Get("limit") != "500" {
			t.Errorf("query = %v, want after=41 limit=500", got)
		}

		fixture(t, "requests.json")(w, r)
	}})

	gateway, err := omp.NewGateway(srv.URL, token, srv.Client())
	if err != nil {
		t.Fatal(err)
	}

	page, err := gateway.Requests(context.Background(), 41, 500)
	if err != nil {
		t.Fatal(err)
	}

	want := requests.Page{
		GeneratedAt: time.UnixMilli(1796108000000).UTC(),
		BootID:      "6f2b4c1e-0a6d-4c55-9a43-3f1d2e8b7c90",
		OldestSeq:   41,
		LatestSeq:   43,
		Requests: []requests.Request{
			{
				Seq:             42,
				RequestID:       "8d65061e-9515-4dfc-a039-52a06996e0a3",
				StartedAt:       time.UnixMilli(1796107996206).UTC(),
				FinishedAt:      time.UnixMilli(1796107999173).UTC(),
				Format:          "anthropic-messages",
				Stream:          true,
				InstallID:       "key:amp",
				Hostname:        "omp-key-proxy",
				App:             "amp",
				RequestedModel:  "claude-opus-5",
				Provider:        "anthropic",
				Model:           "claude-opus-5",
				CredentialID:    11,
				StopReason:      "toolUse",
				Tokens:          requests.Tokens{Input: 12, Output: 480, CacheRead: 470000, CacheWrite: 2100},
				CostUSD:         0.42,
				SessionID:       "7cec1a40-93ff-b802-ba45-93f3907f063f",
				SessionFound:    requests.SessionByHistory,
				SessionAppended: 2,
				Thread:          requests.Thread{Source: "amp", ID: "T-01a22ffc-571c-7628-8229-fd8109e1a25f"},
			},
			{
				Seq:            43,
				RequestID:      "5cb473d5-42d8-47c7-a5bd-2a9ba2f7f629",
				StartedAt:      time.UnixMilli(1796107999500).UTC(),
				FinishedAt:     time.UnixMilli(1796108000000).UTC(),
				Format:         "pi-native",
				InstallID:      "install-1",
				App:            "omp",
				ScopedClient:   "ci",
				RequestedModel: "gpt-5.2",
				Provider:       "openai-codex",
				Model:          "gpt-5.2",
				StopReason:     "error",
				SessionID:      "s-2",
				SessionFound:   requests.SessionNew,
			},
		},
	}

	if !reflect.DeepEqual(page, want) {
		t.Errorf("Requests() =\n%+v\nwant\n%+v", page, want)
	}
}

// A stock gateway has no request log: its 404 reads as unsupported, any
// other failure as itself.
func TestGatewayRequestsUnsupported(t *testing.T) {
	t.Parallel()

	stock := serve(t, map[string]http.HandlerFunc{})
	broken := serve(t, map[string]http.HandlerFunc{"GET /v1/usage/requests": func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, `{"error":"internal error"}`, http.StatusInternalServerError)
	}})
	nameless := serve(t, map[string]http.HandlerFunc{"GET /v1/usage/requests": func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"requests":[]}`)
	}})

	for name, srv := range map[string]*httptest.Server{"stock": stock, "broken": broken, "nameless": nameless} {
		gateway, err := omp.NewGateway(srv.URL, token, srv.Client())
		if err != nil {
			t.Fatal(err)
		}

		_, err = gateway.Requests(context.Background(), 0, 10)
		if err == nil {
			t.Errorf("%s: Requests() succeeded", name)

			continue
		}

		if unsupported := errors.Is(err, requests.ErrUnsupported); unsupported != (name == "stock") {
			t.Errorf("%s: errors.Is(%v, ErrUnsupported) = %t", name, err, unsupported)
		}
	}
}
