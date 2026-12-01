package requests_test

import (
	"testing"

	"github.com/savid/oh-my-usage/pkg/requests"
)

func page(boot string, oldest, latest int64, seqs ...int64) requests.Page {
	p := requests.Page{BootID: boot, OldestSeq: oldest, LatestSeq: latest}
	for _, seq := range seqs {
		p.Requests = append(p.Requests, requests.Request{Seq: seq})
	}

	return p
}

func TestStart(t *testing.T) {
	t.Parallel()

	cases := []struct {
		name       string
		cursor     requests.Cursor
		page       requests.Page
		wantAfter  int64
		wantReread bool
	}{
		{"same boot reads on", requests.Cursor{BootID: "a", Seq: 7}, page("a", 1, 9, 8, 9), 7, false},
		{"first read was from the start", requests.Cursor{}, page("a", 1, 2, 1, 2), 0, false},
		{"a restart reads again from the start", requests.Cursor{BootID: "a", Seq: 7}, page("b", 1, 9, 8, 9), 0, true},
		{"a restart below the cursor reads again", requests.Cursor{BootID: "a", Seq: 7}, page("b", 1, 3), 0, true},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			after, reread := requests.Start(tc.cursor, tc.page)
			if after != tc.wantAfter || reread != tc.wantReread {
				t.Errorf("Start = (%d, %t), want (%d, %t)", after, reread, tc.wantAfter, tc.wantReread)
			}
		})
	}
}

func TestAdvance(t *testing.T) {
	t.Parallel()

	cases := []struct {
		name       string
		after      int64
		page       requests.Page
		want       requests.Cursor
		wantMissed int64
	}{
		{"moves to the last record read", 7, page("a", 1, 12, 8, 9, 10), requests.Cursor{BootID: "a", Seq: 10}, 0},
		{"stays put on an empty page", 7, page("a", 1, 7), requests.Cursor{BootID: "a", Seq: 7}, 0},
		{"counts what was dropped unread", 7, page("a", 11, 12, 11, 12), requests.Cursor{BootID: "a", Seq: 12}, 3},
		{"an empty log drops nothing", 0, page("a", 0, 0), requests.Cursor{BootID: "a"}, 0},
		{"from the start of a full ring", 0, page("b", 5, 6, 5, 6), requests.Cursor{BootID: "b", Seq: 6}, 4},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			got, missed := requests.Advance(tc.after, tc.page)
			if got != tc.want || missed != tc.wantMissed {
				t.Errorf("Advance = (%+v, %d), want (%+v, %d)", got, missed, tc.want, tc.wantMissed)
			}

			if requests.Caught(got, tc.page) != (got.Seq >= tc.page.LatestSeq) {
				t.Error("Caught disagrees with the cursor")
			}
		})
	}
}
