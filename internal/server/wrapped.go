package server

import (
	"cmp"
	"context"
	"net/http"
	"slices"
	"time"
	_ "time/tzdata" // Provide browser IANA zones even in a minimal container.

	"github.com/savid/oh-my-usage/api/rest"
	"github.com/savid/oh-my-usage/pkg/traffic"
)

func (a *operations) GetWrapped(ctx context.Context, params rest.GetWrappedParams) (*rest.Wrapped, error) {
	name := params.Zone.Or("UTC")
	zone, err := time.LoadLocation(name)
	if err != nil || name == "Local" {
		return nil, problem(http.StatusBadRequest, "unknown time zone")
	}
	r, err := a.breakdownRecord.Year(ctx, params.Year, zone)
	if err != nil {
		return nil, err
	}
	return &rest.Wrapped{
		Year: params.Year, Counts: counts(r.Counts), Days: r.Days, Hours: r.Hours[:],
		Models: wrappedGroups(r.Models), Providers: wrappedGroups(r.Providers), Clients: wrappedGroups(r.Clients),
		Sessions: r.Sessions, Longest: r.Longest, PeakContext: int(r.PeakContext), ToolCalls: r.ToolCalls,
	}, nil
}

func wrappedGroups(totals map[string]traffic.Counts) []rest.WrappedGroup {
	groups := make([]rest.WrappedGroup, 0, len(totals))
	for name, c := range totals {
		groups = append(groups, rest.WrappedGroup{Name: name, Counts: counts(c)})
	}
	slices.SortFunc(groups, func(a, b rest.WrappedGroup) int {
		return cmp.Or(cmp.Compare(b.Counts.Requests, a.Counts.Requests), cmp.Compare(a.Name, b.Name))
	})
	return groups
}
