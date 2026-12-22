package main

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// Use the real district parser and road clipping on synthetic SR-4 mileposts.
func TestDirectionalClosure(t *testing.T) {
	pub := report("A", now.Unix(), 0)
	st, err := reconcile([]byte(pub), "4", state{}, now)
	if err != nil {
		t.Fatal(err)
	}
	s := speeds{now, map[string]float64{"1": 0, "2": 15}}
	west := road4()
	east := road4()
	east.Dir, east.Reverse = "E", false
	if lines := west.lines("4", s, st.Events); len(lines) != 1 || lines[0].Station != "2" {
		t.Fatalf("westbound closed station was not masked: %v", lines)
	}
	if lines := east.lines("4", s, st.Events); len(lines) != 2 {
		t.Fatalf("eastbound speeds were suppressed: %v", lines)
	}
	for _, change := range [][2]string{
		{"Mainline", "Off Ramp"},
		{"Full", "Lane"},
		{`"isCode1097":"true"`, `"isCode1097":"false"`},
		{`"isCode1022":"false"`, `"isCode1022":"true"`},
	} {
		body := strings.Replace(pub, change[0], change[1], 1)
		empty, err := reconcile([]byte(body), "4", state{}, now)
		if err != nil || len(empty.Events) != 0 {
			t.Fatalf("unexpected barrier for %s: %v %v", change[1], empty, err)
		}
		retained, err := reconcile([]byte(body), "4", st, now)
		if err != nil || retained.Events["A"] != st.Events["A"] {
			t.Fatalf("lost previous barrier for %s: %v %v", change[1], retained, err)
		}
	}
	ambiguous := strings.Replace(pub, "1.5", "", 1)
	st, err = reconcile([]byte(ambiguous), "4", state{}, now)
	if err != nil || len(west.lines("4", s, st.Events)) != 0 {
		t.Fatalf("unlocatable closure did not block route: %v %v", st, err)
	}
}

func TestInvalidClearance(t *testing.T) {
	active := report("A", now.Unix(), 0)
	prior, err := reconcile([]byte(active), "4", state{}, now)
	if err != nil {
		t.Fatal(err)
	}
	at := now.Add(period)
	ended := report("A", at.Unix(), now.Unix()+1)
	var duplicate struct{ Data []json.RawMessage }
	if err := json.Unmarshal([]byte(ended), &duplicate); err != nil {
		t.Fatal(err)
	}
	duplicate.Data = append(duplicate.Data, duplicate.Data[0])
	twice, err := json.Marshal(duplicate)
	if err != nil {
		t.Fatal(err)
	}
	for name, body := range map[string]string{
		"duplicate": string(twice),
		"direction": strings.Replace(ended, "West", "East", 1),
		"extent":    strings.Replace(ended, "1.5", "1.6", 1),
		"bad flag":  strings.Replace(ended, `"isCode1098":"true"`, `"isCode1098":""`, 1),
		"past":      report("A", at.Unix(), now.Unix()-1),
		"future":    report("A", at.Unix(), at.Unix()+1),
		"stale":     report("A", at.Add(-15*time.Minute).Unix(), 0),
	} {
		if _, err := reconcile([]byte(body), "4", prior, at); err == nil {
			t.Errorf("accepted %s report", name)
		}
	}
	other, err := reconcile([]byte(report("B", at.Unix(), now.Unix()+1)), "4", prior, at)
	if err != nil || other.Events["A"] != prior.Events["A"] {
		t.Fatalf("unrelated clearance lost active closure: %v %v", other, err)
	}
}

func TestSlowdownPairLimit(t *testing.T) {
	a := reading{site{M: 1, Base: 60}, 0}
	b := reading{site{M: 4, Base: 60}, 35}
	if extent(a, b) != 1.5 {
		t.Fatal("three-mile slowdown pair disconnected")
	}
	b.M += .01
	if extent(a, b) != .25 {
		t.Fatal("joined across a gap over three miles")
	}
}
