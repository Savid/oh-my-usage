package requests_test

import (
	"reflect"
	"testing"

	"github.com/savid/oh-my-usage/pkg/requests"
	"github.com/savid/oh-my-usage/pkg/traffic"
)

func cell(index int, id string, requestCount int64, cost float64) requests.Cell {
	return requests.Cell{
		Index: index, Key: requests.GroupKey{Source: "amp", ID: id},
		Requests: requestCount, OutputTokens: requestCount * 10, CostUSD: cost,
	}
}

func TestRankKeepsTheTopAndAddsUpTheRest(t *testing.T) {
	t.Parallel()

	cells := []requests.Cell{
		cell(0, "a", 1, 1), cell(2, "a", 1, 2), // a: $3
		cell(1, "b", 2, 5), // b: $5
		cell(0, "c", 1, 1), // c: $1
		cell(2, "d", 3, 1), // d: $1, busier than c
		cell(9, "e", 1, 100),
	}

	got := requests.Rank(cells, 3, 2, 3)

	if len(got.Groups) != 3 {
		t.Fatalf("groups = %d, want the top two and the rest", len(got.Groups))
	}

	if got.Groups[0].Key.ID != "b" || got.Groups[1].Key.ID != "a" || !got.Groups[2].Other {
		t.Errorf("groups = %+v", got.Groups)
	}

	wantA := []traffic.Counts{{Requests: 1, OutputTokens: 10, CostUSD: 1}, {}, {Requests: 1, OutputTokens: 10, CostUSD: 2}}
	if !reflect.DeepEqual(got.Groups[1].Series, wantA) {
		t.Errorf("a's series = %+v", got.Groups[1].Series)
	}

	// c and d together, step by step; the cell past the series (e) is ignored.
	wantOther := []traffic.Counts{{Requests: 1, OutputTokens: 10, CostUSD: 1}, {}, {Requests: 3, OutputTokens: 30, CostUSD: 1}}
	if !reflect.DeepEqual(got.Groups[2].Series, wantOther) || got.Groups[2].Total.CostUSD != 2 {
		t.Errorf("other = %+v", got.Groups[2])
	}

	// Rows: the three costliest, a tie going to the busier.
	ids := []string{}
	for _, row := range got.Rows {
		ids = append(ids, row.Key.ID)
	}

	if !reflect.DeepEqual(ids, []string{"b", "a", "d"}) {
		t.Errorf("rows = %v", ids)
	}
}

func TestRankWithFewGroupsHasNoOther(t *testing.T) {
	t.Parallel()

	got := requests.Rank([]requests.Cell{cell(0, "a", 1, 1)}, 2, 4, 25)
	if len(got.Groups) != 1 || got.Groups[0].Other || len(got.Rows) != 1 {
		t.Errorf("breakdown = %+v", got)
	}

	if empty := requests.Rank(nil, 2, 4, 25); len(empty.Groups) != 0 || len(empty.Rows) != 0 {
		t.Errorf("empty = %+v", empty)
	}
}

func TestRankKeepsAClientsHost(t *testing.T) {
	t.Parallel()

	key := requests.GroupKey{Source: "key:amp", ID: "amp"}
	cells := []requests.Cell{
		{Index: 0, Key: key, Hostname: "proxy", Requests: 1},
		{Index: 1, Key: key, Requests: 1},
	}

	if got := requests.Rank(cells, 2, 4, 25); got.Groups[0].Hostname != "proxy" || got.Rows[0].Hostname != "proxy" {
		t.Errorf("host = %+v", got)
	}
}
