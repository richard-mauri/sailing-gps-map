// TrafficGo binds to loopback behind the Cloudflare tunnel. The browser never supplies upstream paths or coordinates.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

var previewOrigin = regexp.MustCompile(`^https://(feature|fix)-issue-[0-9]+[.]sailing-gps-map[.]pages[.]dev$`)
var districts = []string{"3", "4", "5", "10"}

type result struct {
	District string    `json:"district"`
	End      time.Time `json:"end"`
	Reported time.Time `json:"reported"`
	Stations int       `json:"stations"`
	Barriers int       `json:"barriers"`
	Lines    []line    `json:"lines,omitempty"`
}
type service struct {
	preview string
	catalog catalog
	dir     string
	client  *http.Client
	now     func() time.Time
	mu      sync.RWMutex
	results map[string]result
}

func (s *service) get(ctx context.Context, url string, limit int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return nil, err
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil || int64(len(data)) > limit {
		return nil, invalid
	}
	return data, nil
}
func save(file string, v state) error {
	t, err := os.CreateTemp(filepath.Dir(file), "closure-*")
	if err != nil {
		return err
	}
	defer os.Remove(t.Name())
	if err = json.NewEncoder(t).Encode(v); err == nil {
		err = t.Sync()
	}
	if e := t.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(t.Name(), file)
}
func (s *service) refresh(ctx context.Context, d string) (result, error) {
	var prior state
	file := filepath.Join(s.dir, "closures-"+d+".json")
	b, err := os.ReadFile(file)
	if err == nil {
		if json.Unmarshal(b, &prior) != nil || prior.Reported == 0 || prior.Events == nil {
			return result{}, invalid
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return result{}, err
	}
	url := fmt.Sprintf("https://cwwp2.dot.ca.gov/data/d%s/lcs/lcsStatusD%02s.json", d, d)
	data, err := s.get(ctx, url, 8000000)
	if err != nil {
		return result{}, fmt.Errorf("closure: %w", err)
	}
	st, err := reconcile(data, d, prior, s.now())
	if err != nil {
		return result{}, fmt.Errorf("closure: %w", err)
	}
	if err = save(file, st); err != nil {
		return result{}, err
	}
	data, err = s.get(ctx, "https://pems.dot.ca.gov/feeds/D"+d+"/Data/5min/5minagg_latest.txt", 1000000)
	if err != nil {
		return result{}, fmt.Errorf("speed: %w", err)
	}
	values, err := parseSpeeds(data, s.now())
	if err != nil {
		return result{}, fmt.Errorf("speed: %w", err)
	}
	r := result{District: d, End: values.end, Reported: time.Unix(st.Reported, 0).UTC(), Barriers: len(st.Events)}
	for _, road := range s.catalog.Roads {
		for _, site := range road.Sites {
			if _, ok := values.readings[site.ID]; ok && site.District == d {
				r.Stations++
			}
		}
		r.Lines = append(r.Lines, road.lines(d, values, st.Events)...)
	}
	if r.Stations == 0 {
		return result{}, invalid
	}
	return r, nil
}
func (s *service) poll(ctx context.Context) {
	var wg sync.WaitGroup
	for _, d := range districts {
		wg.Add(1)
		go func() {
			defer wg.Done()
			r, err := s.refresh(ctx, d)
			s.mu.Lock()
			defer s.mu.Unlock()
			if err != nil || r.End.Before(s.results[d].End) {
				log.Printf("district %s unavailable (%v)", d, err)
				s.results[d] = result{End: s.results[d].End}
				return
			}
			s.results[d] = r
		}()
	}
	wg.Wait()
}
func (s *service) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if r.Method != "GET" {
		w.WriteHeader(405)
		return
	}
	if r.URL.RawQuery != "" || r.URL.ForceQuery {
		w.WriteHeader(400)
		return
	}
	w.Header().Set("Vary", "Origin")
	if origins := r.Header.Values("Origin"); len(origins) > 0 {
		origin := origins[0]
		if len(origins) != 1 || (origin != "https://gps.themauris.org" && (origin == "" || origin != s.preview)) {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		w.Header().Set("Access-Control-Allow-Origin", origin)
	}
	switch r.URL.Path {
	case "/health":
		fmt.Fprintln(w, `{"ok":true}`)
		return
	case "/api/traffic/status", "/api/traffic/regional":
	default:
		w.WriteHeader(404)
		return
	}
	now := s.now()
	out := struct {
		Through     string   `json:"baselineThrough"`
		Districts   []result `json:"districts"`
		Unavailable []string `json:"unavailable"`
	}{s.catalog.Through, []result{}, []string{}}
	s.mu.RLock()
	for _, d := range districts {
		v := s.results[d]
		if !usableSpeed(v.End, now) || !fresh(v.Reported, now) {
			out.Unavailable = append(out.Unavailable, d)
			continue
		}
		if r.URL.Path == "/api/traffic/status" {
			v.Lines = nil
		}
		out.Districts = append(out.Districts, v)
	}
	s.mu.RUnlock()
	if len(out.Districts) == 0 {
		w.WriteHeader(503)
	}
	json.NewEncoder(w).Encode(out)
}
func main() {
	home, err := os.UserCacheDir()
	if err != nil {
		log.Fatal(err)
	}
	dir := flag.String("data", filepath.Join(home, "trafficgo"), "external data directory")
	port := flag.Int("port", 8090, "loopback port")
	flag.Parse()
	b, err := os.ReadFile(filepath.Join(*dir, "catalog.json"))
	if err != nil {
		log.Fatal(err)
	}
	s := &service{dir: *dir, now: time.Now, results: map[string]result{}, client: &http.Client{Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	s.preview = os.Getenv("TRAFFICGO_PREVIEW_ORIGIN")
	if s.preview != "" && !previewOrigin.MatchString(s.preview) {
		log.Fatal("Invalid TRAFFICGO_PREVIEW_ORIGIN")
	}
	if json.Unmarshal(b, &s.catalog) != nil || len(s.catalog.Roads) == 0 {
		log.Fatal(invalid)
	}
	for _, r := range s.catalog.Roads {
		if len(r.Edges) == 0 || r.Route <= 0 || len(r.Dir) != 1 || !strings.Contains("NSEW", r.Dir) {
			log.Fatal(invalid)
		}
	}
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", *port))
	if err != nil {
		log.Fatal(err)
	}
	log.Println("TrafficGo", ln.Addr())
	go func() {
		ticker := time.NewTicker(period)
		defer ticker.Stop()
		for {
			s.poll(context.Background())
			<-ticker.C
		}
	}()
	server := http.Server{Handler: s, ReadHeaderTimeout: 5 * time.Second, WriteTimeout: 10 * time.Second, IdleTimeout: 30 * time.Second}
	log.Fatal(server.Serve(ln))
}
