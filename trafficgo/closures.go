package main

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"
)

// Even the oldest usable interval must start after clearance before we forget it.
const retainSeconds = int64((speedWindow + period) / time.Second)

type event struct {
	Route      int
	Dir        string
	Lo, Hi     float64
	Start, End int64
}
type state struct {
	Reported int64
	Events   map[string]event
}
type record struct {
	Index           string
	RecordTimestamp struct{ RecordEpoch string }
	Location        struct {
		TravelFlowDirection string
		Begin               struct{ BeginDistrict, BeginRoute, BeginRouteSuffix, BeginMilepost string }
		End                 struct{ EndDistrict, EndRoute, EndRouteSuffix, EndMilepost string }
	}
	Closure struct {
		Facility, TypeOfClosure, LanesClosed string
		Code1022                             struct{ IsCode1022 string }
		Code1097                             struct {
			IsCode1097        string
			Code1097Timestamp struct{ Code1097Epoch string }
		}
		Code1098 struct {
			IsCode1098        string
			Code1098Timestamp struct{ Code1098Epoch string }
		}
	}
}

func epoch(s string) int64 {
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil || !digits.MatchString(s) {
		return 0
	}
	return n
}
func reconcile(data []byte, d string, prior state, now time.Time) (state, error) {
	var body struct{ Data []struct{ Lcs record } }
	if json.Unmarshal(data, &body) != nil || len(body.Data) == 0 {
		return state{}, invalid
	}
	stamp := epoch(body.Data[0].Lcs.RecordTimestamp.RecordEpoch)
	if !fresh(time.Unix(stamp, 0), now) || stamp < prior.Reported {
		return state{}, invalid
	}
	next := state{stamp, map[string]event{}}
	for k, v := range prior.Events {
		if v.End == 0 || now.Unix()-v.End < retainSeconds {
			next.Events[k] = v
		}
	}
	seen := map[string]bool{}
	for _, row := range body.Data {
		r := row.Lcs
		b, e, c := r.Location.Begin, r.Location.End, r.Closure
		if r.Index == "" || seen[r.Index] || b.BeginDistrict != d || b.BeginRoute == "" || epoch(r.RecordTimestamp.RecordEpoch) != stamp || c.Facility == "" || c.TypeOfClosure == "" {
			return state{}, invalid
		}
		seen[r.Index] = true
		if c.Facility != "Mainline" || c.TypeOfClosure != "Full" {
			continue
		}
		for _, flag := range []string{c.Code1022.IsCode1022, c.Code1097.IsCode1097, c.Code1098.IsCode1098} {
			if flag != "true" && flag != "false" {
				return state{}, invalid
			}
		}
		if c.Code1022.IsCode1022 == "true" || c.Code1097.IsCode1097 == "false" {
			continue
		}
		start := epoch(c.Code1097.Code1097Timestamp.Code1097Epoch)
		if start <= 0 || start > stamp {
			return state{}, invalid
		}
		var end int64
		if c.Code1098.IsCode1098 == "true" {
			end = epoch(c.Code1098.Code1098Timestamp.Code1098Epoch)
			if end < start || end > stamp {
				return state{}, invalid
			}
		}
		old, found := next.Events[r.Index]
		if !found && end > 0 && now.Unix()-end >= retainSeconds {
			continue
		}
		_, number, ok := strings.Cut(b.BeginRoute, "-")
		route, err := strconv.Atoi(number)
		if !ok || err != nil || route < 1 {
			return state{}, invalid
		}
		dir := map[string]string{"North": "N", "South": "S", "East": "E", "West": "W", "North / South": "NS", "East / West": "EW"}[r.Location.TravelFlowDirection]
		if dir == "" {
			dir = "NSEW"
		}
		lo, err1 := strconv.ParseFloat(b.BeginMilepost, 64)
		hi, err2 := strconv.ParseFloat(e.EndMilepost, 64)
		if err1 != nil || err2 != nil || !decimal.MatchString(b.BeginMilepost) || !decimal.MatchString(e.EndMilepost) || lo == hi || lo < 0 || hi < 0 || b.BeginRouteSuffix != "" || e.EndRouteSuffix != "" || c.LanesClosed != "All" || e.EndDistrict != d || e.EndRoute != b.BeginRoute {
			// Unlocatable full closure: suppress this route instead of guessing a point.
			lo, hi = 0, 1e6
		}
		v := event{route, dir, min(lo, hi), max(lo, hi), start, 0}
		if found {
			if old.End != 0 && old.End != end {
				return state{}, invalid
			}
			old.End = 0
			if old != v || end != 0 && next.Events[r.Index].End == 0 && end <= prior.Reported {
				return state{}, invalid
			}
		}
		v.End = end
		next.Events[r.Index] = v
	}
	return next, nil
}
