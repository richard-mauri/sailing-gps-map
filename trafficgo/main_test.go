package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const sample = "12/21/2026 11:55:00\n1,22,.2,0,1,2,3,,0,10,50\n2,22,.2,5,1,2,3,,0,10,49\n"

var now = time.Date(2026, 12, 21, 20, 5, 0, 0, time.UTC)

func TestRolling(t *testing.T) {
	s, e := parseSpeeds([]byte(sample), now)
	if e != nil || len(s.readings) != 1 || s.readings["1"] != 0 {
		t.Fatal(s, e)
	}
	for _, bad := range []string{strings.TrimSpace(sample), sample + "1,2,3,4,5,6,7,8,9,0,1\n", strings.Replace(sample, ".2", "NaN", 1), strings.Replace(sample, "11:55", "11:56", 1)} {
		if _, e := parseSpeeds([]byte(bad), now); e == nil {
			t.Fatal(bad)
		}
	}
	for _, stamp := range []string{"11/01/2026 01:30:00", "03/08/2026 02:30:00"} {
		if _, e := interval(stamp); e == nil {
			t.Fatal(stamp)
		}
	}
	if fresh(now.Add(-15*time.Minute), now) || fresh(now.Add(time.Minute), now) {
		t.Fatal("expiry")
	}
}
func road4() road {
	return road{4, "W", true, []site{{"1", "4", 1, 60}, {"2", "4", 3, 60}}, [][6]float64{{0, 4, -122, 38, -121, 38}}}
}
func TestPair(t *testing.T) {
	r := road4()
	s := speeds{now, map[string]float64{"1": 5, "2": 15}}
	l := r.lines("4", s, nil)
	if len(l) != 2 || l[0].Station != "2" || l[0].Path[1] != l[1].Path[0] {
		t.Fatal(l)
	}
	v := event{4, "W", 1.9, 2.2, 1, 0}
	l = r.lines("4", s, map[string]event{"c": v})
	if len(l) != 2 || l[1].Path[0][1] != -121.6875 {
		t.Fatal(l)
	}
	v.Lo = 0
	v.Hi = 4
	v.End = now.Unix() - 299
	if len(r.lines("4", s, map[string]event{"c": v})) != 0 {
		t.Fatal("clearance too early")
	}
	v.End--
	if len(r.lines("4", s, map[string]event{"c": v})) != 2 {
		t.Fatal("clearance")
	}
	v.Dir = "E"
	v.End = 0
	if len(r.lines("4", s, map[string]event{"c": v})) != 2 {
		t.Fatal("wrong side")
	}
	s.readings["2"] = 36
	if len(r.lines("4", s, nil)) != 1 {
		t.Fatal("normal speed")
	}
}
func report(id string, stamp, end int64) string {
	return fmt.Sprintf(`{"data":[{"lcs":{"index":"%s","recordTimestamp":{"recordEpoch":"%d"},"location":{"travelFlowDirection":"West","begin":{"beginDistrict":"4","beginRoute":"SR-4","beginMilepost":"1.5"},"end":{"endDistrict":"4","endRoute":"SR-4","endMilepost":"0.5"}},"closure":{"facility":"Mainline","typeOfClosure":"Full","lanesClosed":"All","code1022":{"isCode1022":"false"},"code1097":{"isCode1097":"true","code1097Timestamp":{"code1097Epoch":"%d"}},"code1098":{"isCode1098":"%t","code1098Timestamp":{"code1098Epoch":"%d"}}}}}]}`, id, stamp, now.Unix()-600, end > 0, end)
}

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestRestartAndClearance(t *testing.T) {
	stamp := now.Unix()
	pub := report("A", stamp, 0)
	feed := sample
	s := &service{dir: t.TempDir(), catalog: catalog{Roads: []road{road4()}}, now: func() time.Time { return now }, client: &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
		data := feed
		if r.URL.Host == "cwwp2.dot.ca.gov" {
			if !strings.HasSuffix(r.URL.Path, "D04.json") {
				t.Fatal(r.URL)
			}
			data = pub
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	})}}
	feed = "bad"
	if _, e := s.refresh(context.Background(), "4"); e == nil {
		t.Fatal("speed error")
	}
	feed = sample
	pub = strings.Replace(report("B", stamp, 0), "Mainline", "Ramp", 1)
	v, e := s.refresh(context.Background(), "4")
	if e != nil || len(v.Lines) != 0 || v.Barriers != 1 {
		t.Fatal(v, e)
	}
	var before state
	b, _ := os.ReadFile(filepath.Join(s.dir, "closures-4.json"))
	if json.Unmarshal(b, &before) != nil {
		t.Fatal("state missing")
	}
	later := now.Add(10 * time.Minute)
	next, e := reconcile([]byte(report("A", later.Unix(), stamp+1)), "4", before, later)
	if e != nil || next.Events["A"].End != stamp+1 {
		t.Fatal(next, e)
	}
	if _, e = reconcile([]byte(pub), "4", next, later); e == nil {
		t.Fatal("older report accepted")
	}
}
func TestSpeedWindow(t *testing.T) {
	end := now.Add(-5 * time.Minute)
	for _, age := range []time.Duration{-1, 15 * time.Minute, 32 * time.Minute, 45*time.Minute - 1, 45 * time.Minute} {
		at := end.Add(age)
		allowed := age >= 0 && age < 45*time.Minute
		if _, err := parseSpeeds([]byte(sample), at); (err == nil) != allowed {
			t.Fatalf("parse at %v: %v", age, err)
		}
		s := service{results: map[string]result{"4": {District: "4", End: end, Reported: at}}, now: func() time.Time { return at }}
		w := httptest.NewRecorder()
		s.ServeHTTP(w, httptest.NewRequest("GET", "/api/traffic/regional", nil))
		if (w.Code == 200) != allowed {
			t.Fatalf("age %v: %d", age, w.Code)
		}
	}
}

func TestStatus(t *testing.T) {
	s := service{results: map[string]result{"4": {District: "4", End: now, Reported: now, Lines: []line{{Route: 4}}}}, now: func() time.Time { return now }}
	for url, code := range map[string]int{"/health": 200, "/api/traffic/status": 200, "/api/traffic/regional": 200, "/api/traffic/regional?lat=1": 400, "/": 404} {
		w := httptest.NewRecorder()
		s.ServeHTTP(w, httptest.NewRequest("GET", url, nil))
		if w.Code != code || strings.Contains(w.Body.String(), "lines") != (url == "/api/traffic/regional") {
			t.Fatal(url, w.Code, w.Body)
		}
	}
	s.now = func() time.Time { return now.Add(15 * time.Minute) }
	w := httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest("GET", "/api/traffic/regional", nil))
	if w.Code != 503 || strings.Contains(w.Body.String(), "lines") {
		t.Fatal(w.Code, w.Body)
	}
}

func TestTrafficOrigins(t *testing.T) {
	const prod = "https://gps.themauris.org"
	const preview = "https://feature-issue-76.sailing-gps-map.pages.dev"
	other := "https://fix-issue-123.sailing-gps-map.pages.dev"
	if !previewOrigin.MatchString(preview) || !previewOrigin.MatchString(other) {
		t.Fatal("alias")
	}
	for _, enabled := range []string{"", preview} {
		s := service{now: func() time.Time { return now }, preview: enabled}
		for _, origin := range []string{prod, preview, other, "null", "http://gps.themauris.org", "https://gps.themauris.org.example", "https://other.pages.dev", preview + ".evil", preview + ":8080"} {
			if origin != preview && origin != other && previewOrigin.MatchString(origin) {
				t.Fatal(origin)
			}
			for _, path := range []string{"/health", "/api/traffic/status", "/api/traffic/regional"} {
				req := httptest.NewRequest("GET", path, nil)
				req.Header.Set("Origin", origin)
				w := httptest.NewRecorder()
				s.ServeHTTP(w, req)
				want, code := "", 403
				if origin == prod || origin == enabled {
					want, code = origin, 503
					if path == "/health" {
						code = 200
					}
				}
				if w.Header().Get("Access-Control-Allow-Origin") != want || w.Header().Get("Vary") != "Origin" || w.Header().Get("Access-Control-Allow-Credentials") != "" || w.Header().Get("Cache-Control") != "no-store" || w.Code != code {
					t.Fatal(origin, w)
				}
			}
		}
	}
}

func TestDelayedClearance(t *testing.T) {
	for _, age := range []time.Duration{32 * time.Minute, 49 * time.Minute, 50 * time.Minute} {
		at := now.Add(age)
		st, err := reconcile([]byte(report("A", at.Unix(), now.Unix())), "4", state{}, at)
		if err != nil || (len(st.Events) == 1) != (age < 50*time.Minute) {
			t.Fatal(age, st, err)
		}
		if age < 45*time.Minute && len(road4().lines("4", speeds{now, map[string]float64{"1": 5}}, st.Events)) != 0 {
			t.Fatal("exposed pre-clearance speed")
		}
	}
}
