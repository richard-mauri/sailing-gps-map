package main

import (
	"bytes"
	"errors"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata"
)

var invalid = errors.New("unusable traffic data")
var digits = regexp.MustCompile("^[0-9]+$")
var decimal = regexp.MustCompile("^-?([0-9]+[.]?[0-9]*|[.][0-9]+)$")
var pacific, _ = time.LoadLocation("America/Los_Angeles")

const period = 5 * time.Minute
const speedWindow = 45 * time.Minute

func fresh(t, now time.Time) bool         { return !t.After(now) && now.Sub(t) < 3*period }
func usableSpeed(end, now time.Time) bool { return !end.After(now) && now.Sub(end) < speedWindow }
func interval(s string) (time.Time, error) {
	const format = "01/02/2006 15:04:05"
	t, e := time.ParseInLocation(format, s, pacific)
	if e != nil || t.Format(format) != s || t.Minute()%5 != 0 || t.Second() != 0 || t.Add(time.Hour).Format(format) == s || t.Add(-time.Hour).Format(format) == s {
		return time.Time{}, invalid
	}
	return t.Add(period).UTC(), nil
}

type speeds struct {
	end      time.Time
	readings map[string]float64
}

func parseSpeeds(data []byte, now time.Time) (speeds, error) {
	var out speeds
	if !bytes.HasSuffix(data, []byte("\n")) {
		return out, invalid
	}
	rows := strings.Split(strings.TrimSuffix(string(data), "\n"), "\n")
	end, e := interval(strings.TrimSuffix(rows[0], "\r"))
	if len(rows) < 2 || e != nil || !usableSpeed(end, now) {
		return out, invalid
	}
	values := map[string]float64{}
	seen := map[string]bool{}
	for _, row := range rows[1:] {
		f := strings.Split(strings.TrimSuffix(row, "\r"), ",")
		if len(f) != 11 || !digits.MatchString(f[0]) || seen[f[0]] {
			return out, invalid
		}
		seen[f[0]] = true
		var nums [11]float64
		for i, s := range f {
			if s == "" {
				continue
			}
			if !decimal.MatchString(s) {
				return out, invalid
			}
			nums[i], e = strconv.ParseFloat(s, 64)
			if e != nil {
				return out, invalid
			}
		}
		if f[3] != "" && nums[3] >= 0 && nums[3] <= 120 && nums[9] > 0 && nums[9] == math.Trunc(nums[9]) && nums[10] >= 50 && nums[10] <= 100 {
			values[f[0]] = nums[3]
		}
	}
	return speeds{end, values}, nil
}

type site struct {
	ID, District string
	M, Base      float64
}
type road struct {
	Route   int
	Dir     string
	Reverse bool
	Sites   []site
	Edges   [][6]float64
}
type catalog struct {
	Through string
	Roads   []road
}
type point [2]float64
type line struct {
	Route    int     `json:"route"`
	Dir      string  `json:"dir"`
	Station  string  `json:"station"`
	Speed    float64 `json:"speed"`
	Baseline float64 `json:"baseline"`
	Path     []point `json:"path"`
}
type reading struct {
	site
	speed float64
}

func (p reading) slow() bool { return p.speed/p.Base < .6 }
func extent(a, b reading) float64 {
	gap := math.Abs(a.M - b.M)
	if b.slow() && gap <= 3 {
		return gap / 2
	}
	return min(.25, gap/2)
}
func (r road) paths(lo, hi float64) [][]point {
	var paths [][]point
	for _, e := range r.Edges {
		start, end := max(lo, e[0]), min(hi, e[1])
		if end <= start {
			continue
		}
		at := func(m float64) point {
			t := (m - e[0]) / (e[1] - e[0])
			return point{math.Round((e[3]+t*(e[5]-e[3]))*1e6) / 1e6, math.Round((e[2]+t*(e[4]-e[2]))*1e6) / 1e6}
		}
		a, b := at(start), at(end)
		if a == b {
			continue
		}
		i := len(paths) - 1
		if i < 0 || paths[i][len(paths[i])-1] != a {
			paths = append(paths, []point{a, b})
		} else {
			paths[i] = append(paths[i], b)
		}
	}
	if r.Reverse {
		for _, p := range paths {
			slices.Reverse(p)
		}
		slices.Reverse(paths)
	}
	return paths
}
func (r road) lines(d string, s speeds, events map[string]event) []line {
	var out []line
	// Clip at district boundaries even when the neighboring feed is unavailable.
	for i := 0; i < len(r.Sites); {
		j := i + 1
		for j < len(r.Sites) && r.Sites[j].District == r.Sites[i].District {
			j++
		}
		if r.Sites[i].District == d {
			lo, hi := r.Edges[0][0], r.Edges[len(r.Edges)-1][1]
			if i > 0 {
				lo = (r.Sites[i-1].M + r.Sites[i].M) / 2
			}
			if j < len(r.Sites) {
				hi = (r.Sites[j-1].M + r.Sites[j].M) / 2
			}
			var pts []reading
			for _, v := range r.Sites[i:j] {
				if speed, ok := s.readings[v.ID]; ok {
					pts = append(pts, reading{v, speed})
				}
			}
			for k, p := range pts {
				if !p.slow() {
					continue
				}
				a, b := .25, .25
				if k > 0 {
					a = extent(p, pts[k-1])
				}
				if k+1 < len(pts) {
					b = extent(p, pts[k+1])
				}
				left, right := max(lo, p.M-a), min(hi, p.M+b)
				for _, v := range events {
					if v.Route != r.Route || !strings.Contains(v.Dir, r.Dir) || v.End > 0 && s.end.Add(-period).Unix() >= v.End {
						continue
					}
					if p.M < v.Lo {
						right = min(right, v.Lo)
						if k+1 < len(pts) && pts[k+1].M >= v.Lo {
							right = min(right, p.M+.25)
						}
					} else if p.M > v.Hi {
						left = max(left, v.Hi)
						if k > 0 && pts[k-1].M <= v.Hi {
							left = max(left, p.M-.25)
						}
					} else {
						right = left
						break
					}
				}
				for _, path := range r.paths(left, right) {
					out = append(out, line{r.Route, r.Dir, p.ID, p.speed, p.Base, path})
				}
			}
		}
		i = j
	}
	if r.Reverse {
		slices.Reverse(out)
	}
	return out
}
