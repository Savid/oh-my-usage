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

const (
	// threadListLimit is how many conversations listThreads answers.
	threadListLimit = 200
	// threadRequestLimit is how many of a conversation's requests getThread
	// lists one by one.
	threadRequestLimit = 500
)

// RequestLog is what the server reads from the request log reader.
type RequestLog interface {
	// Status returns how reading the gateway's request log goes.
	Status() requestlog.Status
}

// ThreadRecord reads the stored requests by conversation.
type ThreadRecord interface {
	// Threads returns the conversations with a request that ended at or
	// after since, the most recent first, at most limit of them.
	Threads(ctx context.Context, since time.Time, limit int) ([]store.ThreadSummary, error)
	// Thread returns one conversation added up and its newest limit
	// requests, oldest first; found is false when none is stored.
	Thread(
		ctx context.Context, thread requests.Thread, limit int,
	) (summary store.ThreadSummary, list []store.ThreadRequest, found bool, err error)
}

func (a *operations) ListThreads(ctx context.Context, params rest.ListThreadsParams) (*rest.ThreadList, error) {
	out := &rest.ThreadList{Threads: []rest.ThreadSummary{}}

	status := a.requestLog.Status()
	if !status.UpdatedAt.IsZero() {
		out.UpdatedAt = rest.NewOptDateTime(status.UpdatedAt.UTC())
	}

	if status.Err != "" {
		out.Error = rest.NewOptString(status.Err)
	}

	out.MissedRequests = int(status.Missed)

	// Only a gateway that answered that it has no log turns threads off: one
	// that cannot be reached yet still has what was stored before.
	if status.Checked && !status.Supported {
		return out, nil
	}

	out.Available = true

	since := a.now().Add(-defaultHistory)
	if v, ok := params.Since.Get(); ok {
		since = v
	}

	threads, err := a.threadRecord.Threads(ctx, since, threadListLimit)
	if err != nil {
		return nil, err
	}

	for _, t := range threads {
		out.Threads = append(out.Threads, threadSummary(t))
	}

	return out, nil
}

func (a *operations) GetThread(ctx context.Context, params rest.GetThreadParams) (*rest.Thread, error) {
	summary, list, found, err := a.threadRecord.Thread(
		ctx, requests.Thread{Source: params.Source, ID: params.ThreadId}, threadRequestLimit)
	if err != nil {
		return nil, err
	}

	if !found {
		return nil, problem(http.StatusNotFound, "no such thread")
	}

	out := &rest.Thread{Summary: threadSummary(summary), Requests: make([]rest.ThreadRequest, 0, len(list))}

	for _, r := range list {
		request := rest.ThreadRequest{
			RequestId:      r.RequestID,
			StartedAt:      r.StartedAt.UTC(),
			FinishedAt:     r.FinishedAt.UTC(),
			Format:         r.Format,
			Stream:         r.Stream,
			RequestedModel: r.RequestedModel,
			Provider:       r.Provider,
			Model:          r.Model,
			StopReason:     r.StopReason,
			Session: rest.ThreadRequestSession{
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

func threadSummary(t store.ThreadSummary) rest.ThreadSummary {
	return rest.ThreadSummary{
		Source:            t.Source,
		ThreadId:          t.ID,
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
