package server

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/savid/oh-my-usage/api/rest"
)

func TestWrapped(t *testing.T) {
	t.Parallel()
	h := newTestServer(t).Handler()
	for _, query := range []string{"", "?year=0", "?year=2024&zone=unknown"} {
		if rec := get(t, h, http.MethodGet, "/api/v1/wrapped"+query); rec.Code != http.StatusBadRequest {
			t.Errorf("%q status = %d", query, rec.Code)
		}
	}
	rec := get(t, h, http.MethodGet, "/api/v1/wrapped?year=2024&zone=Australia%2FBrisbane")
	var got rest.Wrapped
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Year != 2024 || len(got.Days) != 366 || len(got.Models) != 3 || got.Models[0].Name != "gamma" || got.Models[1].Name != "alpha" || got.Clients == nil {
		t.Fatalf("wrapped = %+v", got)
	}
}
