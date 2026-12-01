// Package requests is the gateway's log of chat requests as oh-my-usage reads
// it: one record per finished request, with the conversation it belongs to.
//
// An omp gateway with the request log (omp-patches 0009) serves its recent
// requests on /v1/usage/requests, read by cursor: each record has a sequence
// number that grows until the gateway restarts, a restart changes its boot ID,
// and records past the gateway's capacity are dropped, oldest first. A stock
// gateway does not serve the log.
package requests

import (
	"errors"
	"time"
)

// ErrUnsupported is returned by a gateway that does not serve the request log.
var ErrUnsupported = errors.New("the gateway does not serve its request log")

// SessionFound says how a request found the gateway's state for its
// conversation.
type SessionFound string

// How a request can find its session state. Anything else is passed through.
const (
	// SessionByClientKey found it by the key the client sent.
	SessionByClientKey SessionFound = "client-key"
	// SessionByHistory found it by the message history the request extends.
	SessionByHistory SessionFound = "history"
	// SessionNew found none: the conversation starts over at the provider,
	// and the whole history is written to the cache again.
	SessionNew SessionFound = "new"
)

// Thread is a conversation as the client names it: Amp's thread or Claude
// Code's session. The zero Thread is a request without one.
type Thread struct {
	// Source is the client that named it: "amp" or "claude-code".
	Source string
	ID     string
}

// Tokens are one request's token counts.
type Tokens struct {
	Input      int64
	Output     int64
	CacheRead  int64
	CacheWrite int64
}

// Request is one finished chat request.
type Request struct {
	// Seq is its place in the gateway's log since the gateway started.
	Seq       int64
	RequestID string
	StartedAt time.Time
	// FinishedAt is when its answer finished.
	FinishedAt time.Time
	// Format is the wire it came in on, e.g. "anthropic-messages".
	Format string
	Stream bool
	// InstallID, Hostname and App are who the broker records it under.
	InstallID string
	Hostname  string
	App       string
	// ScopedClient is the gateway client whose token sent it, if any.
	ScopedClient   string
	RequestedModel string
	Provider       string
	Model          string
	// CredentialID is the stored credential that answered; 0 when none.
	CredentialID int64
	// StopReason is "stop", "length", "toolUse", "error" or "aborted".
	StopReason string
	Tokens     Tokens
	CostUSD    float64
	// SessionID is the gateway's session: the client's key or one it derives.
	SessionID    string
	SessionFound SessionFound
	// SessionAppended is, when found by history, how many messages the
	// request carried past the state the gateway held.
	SessionAppended int64
	Thread          Thread
}

// Page is one read of the log.
type Page struct {
	GeneratedAt time.Time
	// BootID changes when the gateway restarts and numbering starts over.
	BootID string
	// OldestSeq is the oldest record the gateway still holds; 0 when none.
	OldestSeq int64
	// LatestSeq is the newest record; 0 when none.
	LatestSeq int64
	// Requests are the records after the cursor read, oldest first.
	Requests []Request
}

// Cursor is how far the log has been read: the gateway's boot and the last
// record taken from it. The zero Cursor has read nothing.
type Cursor struct {
	BootID string
	Seq    int64
}

// Start says where a page read after the cursor's record should have been
// read from. While the gateway is on the cursor's boot that is the cursor's
// record. After a restart the page's numbers mean nothing to the cursor, so
// the log is read from its oldest record: again, when the page was not
// already read from there.
func Start(cursor Cursor, page Page) (after int64, reread bool) {
	if page.BootID == cursor.BootID {
		return cursor.Seq, false
	}

	return 0, cursor.Seq != 0
}

// Advance returns the cursor after a page read after the record `after`, and
// how many records the gateway dropped before they could be read.
func Advance(after int64, page Page) (Cursor, int64) {
	var missed int64
	if page.OldestSeq > after+1 {
		missed = page.OldestSeq - after - 1
	}

	next := Cursor{BootID: page.BootID, Seq: after}
	if n := len(page.Requests); n > 0 {
		next.Seq = max(after, page.Requests[n-1].Seq)
	}

	return next, missed
}

// Caught reports whether the cursor has read up to the page's newest record.
func Caught(cursor Cursor, page Page) bool {
	return cursor.Seq >= page.LatestSeq
}
