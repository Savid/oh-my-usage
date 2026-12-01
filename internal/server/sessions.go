package server

import (
	"context"
	"net/http"
	"time"

	"github.com/savid/oh-my-usage/api/rest"
	"github.com/savid/oh-my-usage/internal/requestlog"
	"github.com/savid/oh-my-usage/internal/store"
	"github.com/savid/oh-my-usage/pkg/requests"
)

// The API calls a conversation a client named (an Amp thread, a Claude Code
// session, a Codex conversation) a session. The gateway's log and the store
// call it a thread, since the gateway's own session is its per-model state,
// served here as a request's `state`.

const (
	// sessionListLimit is how many sessions listSessions answers.
	sessionListLimit = 200
	// sessionRequestLimit is how many of a session's requests getSession
	// lists one by one.
	sessionRequestLimit = 500
)

// RequestLog is what the server reads from the request log reader.
type RequestLog interface {
	// Status returns how reading the gateway's request log goes.
	Status() requestlog.Status
}

// SessionRecord reads the stored requests by session, which the store
// calls a thread.
type SessionRecord interface {
	// Threads returns the sessions with a request that ended at or
	// after since, the most recent first, at most limit of them.
	// A credential other than zero keeps to the requests it answered.
	Threads(ctx context.Context, since time.Time, limit int, credential int64) ([]store.ThreadSummary, error)
	// Thread returns one session added up and its newest limit
	// requests, oldest first; found is false when none is stored.
	Thread(
		ctx context.Context, thread requests.Thread, limit int,
	) (summary store.ThreadSummary, list []store.ThreadRequest, found bool, err error)
}

func (a *operations) ListSessions(ctx context.Context, params rest.ListSessionsParams) (*rest.SessionList, error) {
	out := &rest.SessionList{Sessions: []rest.SessionSummary{}}

	status := a.requestLog.Status()
	if !status.UpdatedAt.IsZero() {
		out.UpdatedAt = rest.NewOptDateTime(status.UpdatedAt.UTC())
	}

	if status.Err != "" {
		out.Error = rest.NewOptString(status.Err)
	}

	out.MissedRequests = int(status.Missed)

	// Only a gateway that answered that it has no log turns sessions off: one
	// that cannot be reached yet still has what was stored before.
	if status.Checked && !status.Supported {
		return out, nil
	}

	credential, err := a.accountCredential(params.AccountId)
	if err != nil {
		return nil, err
	}

	out.Available = true

	since := a.now().Add(-defaultHistory)
	if v, ok := params.Since.Get(); ok {
		since = v
	}

	sessions, err := a.sessionRecord.Threads(ctx, since, sessionListLimit, credential)
	if err != nil {
		return nil, err
	}

	for _, t := range sessions {
		out.Sessions = append(out.Sessions, sessionSummary(t))
	}

	return out, nil
}

func (a *operations) GetSession(ctx context.Context, params rest.GetSessionParams) (*rest.Session, error) {
	summary, list, found, err := a.sessionRecord.Thread(
		ctx, requests.Thread{Source: params.Source, ID: params.SessionId}, sessionRequestLimit)
	if err != nil {
		return nil, err
	}

	if !found {
		return nil, problem(http.StatusNotFound, "no such session")
	}

	out := &rest.Session{Summary: sessionSummary(summary), Requests: make([]rest.SessionRequest, 0, len(list))}

	for _, r := range list {
		request := rest.SessionRequest{
			RequestId:      r.RequestID,
			StartedAt:      r.StartedAt.UTC(),
			FinishedAt:     r.FinishedAt.UTC(),
			Format:         r.Format,
			Stream:         r.Stream,
			RequestedModel: r.RequestedModel,
			Provider:       r.Provider,
			Model:          r.Model,
			StopReason:     r.StopReason,
			State: rest.GatewayState{
				ID: r.SessionID, Found: string(r.SessionFound), Appended: int(r.SessionAppended),
			},
			Restart: r.Restart,
			Usage: rest.RequestUsage{
				InputTokens:      int(r.Tokens.Input),
				OutputTokens:     int(r.Tokens.Output),
				CacheReadTokens:  int(r.Tokens.CacheRead),
				CacheWriteTokens: int(r.Tokens.CacheWrite),
				CostUsd:          r.CostUSD,
			},
		}

		if r.CredentialID != 0 {
			request.CredentialId = rest.NewOptInt(int(r.CredentialID))
		}

		out.Requests = append(out.Requests, request)
	}

	return out, nil
}

func sessionSummary(t store.ThreadSummary) rest.SessionSummary {
	return rest.SessionSummary{
		Source:            t.Source,
		SessionId:         t.ID,
		App:               t.App,
		Hostname:          t.Hostname,
		Models:            t.Models,
		FirstAt:           t.FirstAt.UTC(),
		LastAt:            t.LastAt.UTC(),
		Restarts:          int(t.Restarts),
		PeakContextTokens: int(t.PeakContext),
		Counts: rest.TrafficCounts{
			Requests:         int(t.Requests),
			InputTokens:      int(t.Tokens.Input),
			OutputTokens:     int(t.Tokens.Output),
			CacheReadTokens:  int(t.Tokens.CacheRead),
			CacheWriteTokens: int(t.Tokens.CacheWrite),
			CostUsd:          t.CostUSD,
		},
	}
}
