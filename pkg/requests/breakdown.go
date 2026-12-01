package requests

import (
	"cmp"
	"slices"

	"github.com/savid/oh-my-usage/pkg/traffic"
)

// GroupKey names one group of requests: a session by its client's name for
// it (Source, ID), or a client by its installation and application (Source
// is the installation, ID the application). The zero ID of a session is the
// requests that named none.
type GroupKey struct {
	Source string
	ID     string
}

// Cell is one group's requests in one step of a series.
type Cell struct {
	// Index counts steps from the start of the series.
	Index int
	Key   GroupKey
	// Hostname is the host a client's requests came from; empty for a session.
	Hostname string
	traffic.Counts
}

// Group is one group's requests over a series, step by step and in total.
type Group struct {
	Key      GroupKey
	Hostname string
	// Other is the groups past the top added up; its Key is zero.
	Other  bool
	Series []traffic.Counts
	Total  traffic.Counts
}

// Row is one group's requests over a series, in total.
type Row struct {
	Key      GroupKey
	Hostname string
	Total    traffic.Counts
}

// Breakdown is a series of requests by group: the top groups each drawn on
// their own and the rest as one, and the costliest groups listed.
type Breakdown struct {
	Groups []Group
	Rows   []Row
}

// Rank adds cells up by group over `steps` steps. The `top` costliest groups
// each keep their own series, costliest first; any others are added up into
// one group after them. Rows lists the `rows` costliest groups in total.
// Ties go to the busier group, then to the key, so the order is stable. A
// cell outside the series is ignored.
func Rank(cells []Cell, steps, top, rows int) Breakdown {
	type tally struct {
		Row
		series []traffic.Counts
	}

	byKey := map[GroupKey]*tally{}

	for _, cell := range cells {
		if cell.Index < 0 || cell.Index >= steps {
			continue
		}

		t, ok := byKey[cell.Key]
		if !ok {
			t = &tally{Key: cell.Key, series: make([]traffic.Counts, steps)}
			byKey[cell.Key] = t
		}

		if cell.Hostname != "" {
			t.Hostname = cell.Hostname
		}

		t.series[cell.Index] = t.series[cell.Index].Add(cell.Counts)
		t.Total = t.Total.Add(cell.Counts)
	}

	ranked := make([]*tally, 0, len(byKey))
	for _, t := range byKey {
		ranked = append(ranked, t)
	}

	slices.SortFunc(ranked, func(a, b *tally) int {
		return cmp.Or(
			cmp.Compare(b.Total.CostUSD, a.Total.CostUSD),
			cmp.Compare(b.Total.Requests, a.Total.Requests),
			cmp.Compare(a.Key.Source, b.Key.Source),
			cmp.Compare(a.Key.ID, b.Key.ID),
		)
	})

	out := Breakdown{Groups: []Group{}, Rows: []Row{}}

	for i, t := range ranked {
		if i < rows {
			out.Rows = append(out.Rows, t.Row)
		}

		if i < top {
			out.Groups = append(out.Groups, Group{Key: t.Key, Hostname: t.Hostname, Series: t.series, Total: t.Total})

			continue
		}

		if len(out.Groups) == top {
			out.Groups = append(out.Groups, Group{Other: true, Series: make([]traffic.Counts, steps)})
		}

		other := &out.Groups[top]
		other.Total = other.Total.Add(t.Total)

		for step, counts := range t.series {
			other.Series[step] = other.Series[step].Add(counts)
		}
	}

	return out
}
