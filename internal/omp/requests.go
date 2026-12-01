package omp

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"

	"github.com/savid/oh-my-usage/pkg/requests"
)

// requestLogPath is the gateway's request log (omp-patches 0009).
const requestLogPath = "/v1/usage/requests"

// Requests reads the gateway's chat requests after the record `after`, at
// most limit of them, oldest first. A gateway without the log answers 404:
// that is requests.ErrUnsupported.
func (g *Gateway) Requests(ctx context.Context, after int64, limit int) (requests.Page, error) {
	query := url.Values{"after": {strconv.FormatInt(after, 10)}, "limit": {strconv.Itoa(limit)}}

	var out requestLogPage

	err := g.c.do(ctx, http.MethodGet, requestLogPath+"?"+query.Encode(), nil, nil, &out)
	if statusErr, ok := errors.AsType[*StatusError](err); ok && statusErr.Status == http.StatusNotFound {
		return requests.Page{}, fmt.Errorf("%w: %w", requests.ErrUnsupported, err)
	}

	if err != nil {
		return requests.Page{}, err
	}

	if out.BootID == "" {
		return requests.Page{}, fmt.Errorf("GET %s: the answer has no bootId", requestLogPath)
	}

	return out.page(), nil
}

// requestLogPage is the gateway's AuthGatewayRequestLogPage
// (packages/ai/src/auth-gateway/request-log.ts). Epoch fields are milliseconds.
type requestLogPage struct {
	GeneratedAt int64              `json:"generatedAt"`
	BootID      string             `json:"bootId"`
	OldestSeq   int64              `json:"oldestSeq"`
	LatestSeq   int64              `json:"latestSeq"`
	Requests    []requestLogRecord `json:"requests"`
}

type requestLogRecord struct {
	Seq        int64  `json:"seq"`
	RequestID  string `json:"requestId"`
	StartedAt  int64  `json:"startedAt"`
	FinishedAt int64  `json:"finishedAt"`
	Format     string `json:"format"`
	Stream     bool   `json:"stream"`
	Client     struct {
		InstallID string `json:"installId"`
		Hostname  string `json:"hostname"`
		App       string `json:"app"`
	} `json:"client"`
	ScopedClient   string `json:"scopedClient"`
	RequestedModel string `json:"requestedModel"`
	Provider       string `json:"provider"`
	Model          string `json:"model"`
	CredentialID   int64  `json:"credentialId"`
	StopReason     string `json:"stopReason"`
	Usage          struct {
		Input      int64 `json:"input"`
		Output     int64 `json:"output"`
		CacheRead  int64 `json:"cacheRead"`
		CacheWrite int64 `json:"cacheWrite"`
	} `json:"usage"`
	CostUSD float64 `json:"costUsd"`
	Session struct {
		ID       string `json:"id"`
		Found    string `json:"found"`
		Appended int64  `json:"appended"`
	} `json:"session"`
	Thread *struct {
		Source string `json:"source"`
		ID     string `json:"id"`
	} `json:"thread"`
}

func (p requestLogPage) page() requests.Page {
	out := requests.Page{
		GeneratedAt: fromMillis(p.GeneratedAt),
		BootID:      p.BootID,
		OldestSeq:   p.OldestSeq,
		LatestSeq:   p.LatestSeq,
		Requests:    make([]requests.Request, 0, len(p.Requests)),
	}

	for _, r := range p.Requests {
		request := requests.Request{
			Seq:            r.Seq,
			RequestID:      r.RequestID,
			StartedAt:      fromMillis(r.StartedAt),
			FinishedAt:     fromMillis(r.FinishedAt),
			Format:         r.Format,
			Stream:         r.Stream,
			InstallID:      r.Client.InstallID,
			Hostname:       r.Client.Hostname,
			App:            r.Client.App,
			ScopedClient:   r.ScopedClient,
			RequestedModel: r.RequestedModel,
			Provider:       r.Provider,
			Model:          r.Model,
			CredentialID:   r.CredentialID,
			StopReason:     r.StopReason,
			Tokens: requests.Tokens{
				Input: r.Usage.Input, Output: r.Usage.Output, CacheRead: r.Usage.CacheRead, CacheWrite: r.Usage.CacheWrite,
			},
			CostUSD:         r.CostUSD,
			SessionID:       r.Session.ID,
			SessionFound:    requests.SessionFound(r.Session.Found),
			SessionAppended: r.Session.Appended,
		}

		if r.Thread != nil {
			request.Thread = requests.Thread{Source: r.Thread.Source, ID: r.Thread.ID}
		}

		out.Requests = append(out.Requests, request)
	}

	return out
}
