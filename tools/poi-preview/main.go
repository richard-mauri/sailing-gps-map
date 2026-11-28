// Development-only Mac loopback preview. Not part of the static application.
package main

import (
	"bytes"
	"context"
 "crypto/rand"
 "encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

const (
	previewAddr = "127.0.0.1:8765"
	previewOrigin = "http://" + previewAddr
	bodyCap = 512 * 1024
 marineDigest = "830225558ed19e950e58d577db6fad41a46521c2f3023ee98b4d1c6c31f26fc3"
 marineHeader = "X-POI-Local-Preview"
)

// Explicit, reviewed browser asset inventory; never serve the checkout directory.
var staticFiles = []string{
	"assets/css/app.css",
	"assets/img/1024.png",
	"assets/img/180.png",
	"assets/img/32.png",
	"assets/img/87.png",
	"assets/img/maskable-icon.png",
	"assets/js/app.js",
	"assets/js/map-library.js",
	"assets/js/navigation-library.js",
	"assets/js/online-waypoints-ui.js",
	"assets/js/online-waypoints.js",
	"assets/js/street-map.js",
	"assets/js/waypoints-ui.js",
	"assets/js/waypoints.js",
	"assets/vendor/icomoon-v1.0/fonts/icomoon.svg",
	"assets/vendor/icomoon-v1.0/fonts/icomoon.ttf",
	"assets/vendor/icomoon-v1.0/fonts/icomoon.woff",
	"assets/vendor/icomoon-v1.0/style.css",
	"assets/vendor/leaflet-1.9.4/images/layers-2x.png",
	"assets/vendor/leaflet-1.9.4/images/layers.png",
	"assets/vendor/leaflet-1.9.4/images/marker-icon-2x.png",
	"assets/vendor/leaflet-1.9.4/images/marker-icon.png",
	"assets/vendor/leaflet-1.9.4/images/marker-shadow.png",
	"assets/vendor/leaflet-1.9.4/leaflet.css",
	"assets/vendor/leaflet-1.9.4/leaflet.js",
	"assets/vendor/leaflet-locatecontrol-0.90.0/L.Control.Locate.min.css",
	"assets/vendor/leaflet-locatecontrol-0.90.0/L.Control.Locate.min.js",
	"assets/vendor/leaflet-rotate-0.3.0/leaflet-rotate.umd.min.js",
	"assets/vendor/localForage-1.10.0/localforage.min.js",
	"assets/vendor/pmtiles-4.4.1/pmtiles.js",
	"assets/vendor/pmtiles-4.4.1/pmtiles.js.map",
	"assets/vendor/sweetalert2-11.26.25/sweetalert2.all.min.js",
	"assets/vendor/workbox-7.4.0/workbox-core.prod.js",
	"assets/vendor/workbox-7.4.0/workbox-precaching.prod.js",
	"assets/vendor/workbox-7.4.0/workbox-routing.prod.js",
	"assets/vendor/workbox-7.4.0/workbox-strategies.prod.js",
	"assets/vendor/workbox-7.4.0/workbox-sw.js",
	"guide.html",
	"index.html",
	"manifest.json",
	"service-worker.js",
}

var apiPaths = map[string]bool{
	"/api/poi/status": true,
	"/api/poi/categories": true,
	"/api/poi/bbox": true,
	"/api/poi/attribution": true,
}

func loadAssets(root string, paths []string) (map[string][]byte, error) {
	root, err := filepath.Abs(root)
	if err != nil { return nil, err }
	root, err = filepath.EvalSymlinks(root)
	if err != nil { return nil, err }
	out := make(map[string][]byte, len(paths))
	total := 0
	for _, name := range paths {
		p := filepath.Join(root, filepath.FromSlash(name))
		real, err := filepath.EvalSymlinks(p)
		if err != nil || real != p { return nil, fmt.Errorf("missing or symlinked preview asset: %s", name) }
		f, err := os.Open(p)
		if err != nil { return nil, err }
		info, err := f.Stat()
		if err != nil || !info.Mode().IsRegular() || info.Size() > 4*1024*1024 {
			f.Close()
			return nil, fmt.Errorf("invalid preview asset: %s", name)
		}
		b, err := io.ReadAll(io.LimitReader(f, 4*1024*1024+1))
		f.Close()
		if err != nil || len(b) > 4*1024*1024 { return nil, fmt.Errorf("cannot read preview asset: %s", name) }
		total += len(b)
		if total > 32*1024*1024 { return nil, errors.New("preview assets exceed total cap") }
		out["/"+name] = b
	}
	return out, nil
}

func wireClient() *http.Client {
	return &http.Client{
		Transport: &http.Transport{Proxy: nil, DisableCompression: true, MaxConnsPerHost: 4, MaxIdleConnsPerHost: 4, ResponseHeaderTimeout: 3*time.Second},
		Timeout: 4*time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}

type preview struct {
	assets map[string][]byte
	base string // Set only from the verified child loopback socket in main.
	client *http.Client
	childDone <-chan struct{}
	slots chan struct{}
 marineToken string
}

func (p *preview) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Cache-Control", "no-store")
	if r.Host != previewAddr || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != previewOrigin) {
		http.Error(w, "Forbidden", http.StatusForbidden); return
	}
	site := r.Header.Get("Sec-Fetch-Site")
	if site != "" && site != "same-origin" && site != "none" {
		http.Error(w, "Forbidden", http.StatusForbidden); return
	}
	if r.Method != http.MethodGet || r.ContentLength != 0 || len(r.TransferEncoding) != 0 {
		http.Error(w, "GET only", http.StatusMethodNotAllowed); return
	}
	if r.URL.RawPath != "" || r.URL.EscapedPath() != r.URL.Path || r.URL.IsAbs() {
		http.NotFound(w,r); return
	}
	path := r.URL.Path
	if apiPaths[path] {
		if len(r.URL.RawQuery) > 1024 || (path != "/api/poi/bbox" && r.URL.RawQuery != "") {
			http.Error(w, "Invalid query", http.StatusBadRequest); return
		}
		p.proxy(w,r); return
	}
	if path == "/" { path = "/index.html" }
	b, ok := p.assets[path]
	if !ok { http.NotFound(w,r); return }
	switch filepath.Ext(path) {
	case ".js": w.Header().Set("Content-Type","application/javascript; charset=utf-8")
	case ".css": w.Header().Set("Content-Type","text/css; charset=utf-8")
	case ".html": w.Header().Set("Content-Type","text/html; charset=utf-8")
	case ".json", ".map": w.Header().Set("Content-Type","application/json")
	case ".woff": w.Header().Set("Content-Type","font/woff")
	case ".ttf": w.Header().Set("Content-Type","font/ttf")
	case ".svg": w.Header().Set("Content-Type","image/svg+xml")
	case ".png": w.Header().Set("Content-Type","image/png")
	}
	http.ServeContent(w,r,filepath.Base(path),time.Time{},bytes.NewReader(b))
}

func (p *preview) proxy(w http.ResponseWriter,r *http.Request) {
	select {
	case <-p.childDone: http.Error(w,"Local provider stopped",http.StatusServiceUnavailable); return
	default:
	}
	select {
	case p.slots <- struct{}{}: defer func(){ <-p.slots }()
	default:
		w.Header().Set("Retry-After","1")
		http.Error(w,"Local preview busy",http.StatusTooManyRequests); return
	}
	ctx,cancel := context.WithTimeout(r.Context(),4*time.Second)
	defer cancel()
	url := p.base + r.URL.Path
	if r.URL.RawQuery != "" { url += "?" + r.URL.RawQuery }
	req,err := http.NewRequestWithContext(ctx,http.MethodGet,url,nil)
	if err != nil { http.Error(w,"Invalid query",400); return }
	// Construct a new request. Never forward cookies, authorization, Origin,
	// Referer, forwarding headers, or any user-selected upstream address.
	if p.marineToken!="" { req.Header.Set(marineHeader,p.marineToken) } else if v := r.Header.Get("If-None-Match"); v != "" && len(v) <= 1024 { req.Header.Set("If-None-Match",v) }
	resp,err := p.client.Do(req)
	if err != nil { http.Error(w,"Local provider unavailable",502); return }
	defer resp.Body.Close()
	switch resp.StatusCode {
	case 200,304,400,403,429,503:
	default: http.Error(w,"Unexpected local provider response",502); return
	}
	if enc:=resp.Header.Get("Content-Encoding"); enc!="" && enc!="identity" {
		http.Error(w,"Unexpected encoding",502); return
	}
	b,err:=io.ReadAll(io.LimitReader(resp.Body,bodyCap+1))
	if err!=nil || len(b)>bodyCap || (resp.StatusCode==304 && len(b)!=0) {
		http.Error(w,"Invalid local provider body",502); return
	}
	if resp.StatusCode != 304 {
		want:="application/json"
		if r.URL.Path=="/api/poi/attribution" && resp.StatusCode==200 { want="text/plain" }
		got,_,err:=mime.ParseMediaType(resp.Header.Get("Content-Type"))
		if err!=nil || got!=want { http.Error(w,"Unexpected content type",502); return }
		w.Header().Set("Content-Type",want+"; charset=utf-8")
	}
	for _, h:=range []string{"Cache-Control","ETag","Retry-After"} {
		if p.marineToken!="" && (h=="Cache-Control"||h=="ETag"){continue};if v:=resp.Header.Get(h);v!="" { w.Header().Set(h,v) }
	}
	w.WriteHeader(resp.StatusCode)
	if resp.StatusCode!=304 { _,_=w.Write(b) }
}

// The owner launches only a freshly built binary from the verified provider
// checkout. Match the already accepted disposable provider test environment.
func validWebsiteDigest(v string) bool {
 if len(v)!=64{return false};for _,c:=range v{if !strings.ContainsRune("0123456789abcdef",c){return false}};return true
}
func run(ctx context.Context, root, binary, generation, websiteDigest, marineAsset string) error {
 if websiteDigest!=""&&!validWebsiteDigest(websiteDigest){return errors.New("invalid reviewed website SHA-256")}
	assets,err:=loadAssets(root,staticFiles)
	if err!=nil{return err}
	binary,err=filepath.Abs(binary);if err!=nil{return err}
	generation,err=filepath.Abs(generation);if err!=nil{return err}
 marineToken:=""
 if marineAsset!=""{marineAsset,err=filepath.Abs(marineAsset);if err!=nil{return err};var secret [32]byte;if _,err=rand.Read(secret[:]);err!=nil{return err};marineToken=hex.EncodeToString(secret[:])}
	info,err:=os.Stat(binary);if err!=nil||!info.Mode().IsRegular(){return errors.New("fresh provider binary required")}
	info,err=os.Stat(generation);if err!=nil||!info.IsDir(){return errors.New("reviewed generation directory required")}
	lsof,err:=exec.LookPath("lsof");if err!=nil{return errors.New("lsof required for exact child ownership verification")}
	listener,err:=net.Listen("tcp4",previewAddr);if err!=nil{return fmt.Errorf("preview port unavailable: %w",err)}
	defer listener.Close()
	probe,err:=net.Listen("tcp4","127.0.0.1:0");if err!=nil{return err}
	port:=strconv.Itoa(probe.Addr().(*net.TCPAddr).Port)
	addr:="127.0.0.1:"+port
	if err=probe.Close();err!=nil{return err}
	scratch,err:=os.MkdirTemp("","gps-poi-preview-");if err!=nil{return err}
	defer os.RemoveAll(scratch)
	log,err:=os.OpenFile(filepath.Join(scratch,"child.log"),os.O_CREATE|os.O_EXCL|os.O_WRONLY,0600);if err!=nil{return err}
	defer log.Close()
	childCtx,cancel:=context.WithCancel(ctx)
	defer cancel()
	cmd:=exec.CommandContext(childCtx,binary,"-server","-port",port)
	cmd.Dir=scratch
	cmd.Env=[]string{"PATH=/usr/bin:/bin:/usr/sbin:/sbin","HOME="+scratch,"TMPDIR="+scratch,
		"SAILING_ACTIVITY_TEST_LISTEN="+addr,"SAILING_ACTIVITY_URL=","HOMEPAGE_ACTIVITY_KEY_SAILING=",
		"SAILING_STREET_TILE_UPSTREAM=disabled-for-loopback-test","SAILING_NAUTICAL_TILE_DIR="+filepath.Join(scratch,"no-chart-cache"),
		"SAILING_POI_GENERATION="+generation,"SAILING_POI_WEBSITES_SHA256="+websiteDigest,
 "SAILING_POI_MARINE_PREVIEW_ASSET="+marineAsset,"SAILING_POI_MARINE_PREVIEW_TOKEN="+marineToken}
	cmd.Stdout=log;cmd.Stderr=log
	if err=cmd.Start();err!=nil{return err}
	done:=make(chan struct{})
	go func(){ _=cmd.Wait();close(done) }()
	defer func(){cancel();<-done}()
	client:=wireClient()
	defer client.CloseIdleConnections()
	base:="http://"+addr
	owned:=false
	deadline:=time.Now().Add(15*time.Second)
	for time.Now().Before(deadline) && ctx.Err()==nil {
		select{case <-done:return errors.New("disposable provider exited before readiness");default:}
		lc,cc:=context.WithTimeout(ctx,2*time.Second)
		raw,e:=exec.CommandContext(lc,lsof,"-nP","-a","-p",strconv.Itoa(cmd.Process.Pid),"-iTCP:"+port,"-sTCP:LISTEN","-Fn").Output()
		cc()
		if e==nil {
			for _,line:=range strings.Split(string(raw),"\n") { if line=="n"+addr {owned=true} }
		}
		if owned {
			select{case <-done:return errors.New("disposable provider exited before health check");default:}
			resp,e:=client.Get(base+"/health")
			if e==nil {
				b,e:=io.ReadAll(io.LimitReader(resp.Body,32));resp.Body.Close()
				if e==nil&&resp.StatusCode==200&&strings.TrimSpace(string(b))=="OK" {break}
			}
			owned=false
		}
		select{case <-ctx.Done():return ctx.Err();case <-time.After(100*time.Millisecond):}
	}
	if !owned {return errors.New("verified loopback readiness not established")}
	select{case <-done:return errors.New("disposable provider stopped");default:}
	req,err:=http.NewRequestWithContext(ctx,http.MethodGet,base+"/api/poi/status",nil);if err!=nil{return err};if marineToken!=""{req.Header.Set(marineHeader,marineToken)}
 resp,err:=client.Do(req)
	if err!=nil{return errors.New("local dataset status unavailable")}
	b,err:=io.ReadAll(io.LimitReader(resp.Body,bodyCap+1));resp.Body.Close()
	var status struct{Version int `json:"version"`;Available bool `json:"available"`;DatasetVersion string `json:"dataset_version"`;Counts map[string]int `json:"category_counts"`}
	if err!=nil||len(b)>bodyCap||resp.StatusCode!=200||json.Unmarshal(b,&status)!=nil||status.Version!=1||!status.Available||status.DatasetVersion==""{return errors.New("reviewed dataset not available")}
	n:=0;for _,v:=range status.Counts{n+=v}
 if marineAsset!="" {if n!=199940||len(status.Counts)!=10||status.Counts["marina"]!=234||status.Counts["boat_ramp"]!=151||status.Counts["marine_fuel"]!=80||!strings.HasSuffix(status.DatasetVersion,"-marine-"+marineDigest){return errors.New("reviewed regional marine layer not available")}}else if n!=199475||len(status.Counts)!=7{return errors.New("reviewed dataset count mismatch")}
 version:=strings.TrimSuffix(status.DatasetVersion,"-marine-"+marineDigest)
 if websiteDigest!=""&&!strings.HasSuffix(version,"-web-"+websiteDigest){return errors.New("reviewed website enrichment not available")}
	p:=&preview{assets:assets,base:base,client:client,childDone:done,slots:make(chan struct{},4),marineToken:marineToken}
	server:=&http.Server{Handler:p,ReadHeaderTimeout:3*time.Second,ReadTimeout:5*time.Second,WriteTimeout:8*time.Second,IdleTimeout:30*time.Second,MaxHeaderBytes:8192}
	served:=make(chan error,1)
	go func(){served<-server.Serve(listener)}()
	defer server.Close()
	fmt.Printf("Verified local provider: %d points. Open %s/ in Mac Safari. Ctrl-C stops both processes.\n",n,previewOrigin)
	select {
	case <-ctx.Done():return nil
	case <-done:return errors.New("disposable provider exited")
	case err:=<-served:if !errors.Is(err,http.ErrServerClosed){return err};return nil
	}
}

func main() {
	binary:=flag.String("provider-binary","","freshly built SailingGo executable")
	generation:=flag.String("generation","","reviewed immutable generation directory")
	websiteDigest:=flag.String("website-sha256","","explicitly reviewed optional local website index SHA-256")
	marineAsset:=flag.String("marine-preview-asset","","local-only reviewed curated marine asset")
 flag.Parse()
	if *binary==""||*generation==""||flag.NArg()!=0 {flag.Usage();os.Exit(2)}
	ctx,stop:=signal.NotifyContext(context.Background(),os.Interrupt,syscall.SIGTERM)
	defer stop()
	if err:=run(ctx,".",*binary,*generation,*websiteDigest,*marineAsset);err!=nil {fmt.Fprintln(os.Stderr,"Preview:",err);os.Exit(1)}
}
