package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fixture(t *testing.T, handler http.HandlerFunc) *preview {
	t.Helper()
	s:=httptest.NewServer(handler);t.Cleanup(s.Close)
	c:=wireClient();t.Cleanup(c.CloseIdleConnections)
	return &preview{assets:map[string][]byte{"/index.html":[]byte("preview")},base:s.URL,client:c,slots:make(chan struct{},4)}
}
func request(p *preview, method,path string, headers map[string]string) *httptest.ResponseRecorder {
	r:=httptest.NewRequest(method,previewOrigin+path,nil)
	// Incoming HTTP server requests have relative request targets.
	r.URL.Scheme="";r.URL.Host=""
	for k,v:=range headers{r.Header.Set(k,v)}
	w:=httptest.NewRecorder();p.ServeHTTP(w,r);return w
}
func TestStaticAndBoundary(t *testing.T) {
	p:=fixture(t,func(w http.ResponseWriter,r *http.Request){t.Error("unexpected proxy call")})
	for _,tc:=range []struct{method,path string;headers map[string]string;code int}{
		{"GET","/",nil,200},{"GET","/index.html?__WB_REVISION__=test",nil,200},
		{"GET","/.git/config",nil,404},{"GET","/private/data",nil,404},{"GET","/assets/",nil,404},
		{"GET","/worker/sailing-map-library.mjs",nil,404},{"GET","/api/poi/status/",nil,404},
		{"GET","/api/poi/%73tatus",nil,404},{"GET","/api/poi/status?x=1",nil,400},
		{"GET","/api/poi/bbox?x="+strings.Repeat("x",1025),nil,400},
		{"POST","/api/poi/bbox",nil,405},{"OPTIONS","/api/poi/status",nil,405},
		{"GET","/api/poi/status",map[string]string{"Origin":"https://example.com"},403},
		{"GET","/api/poi/status",map[string]string{"Sec-Fetch-Site":"cross-site"},403},
	}{
		if w:=request(p,tc.method,tc.path,tc.headers);w.Code!=tc.code{t.Errorf("%s %s: %d want %d",tc.method,tc.path,w.Code,tc.code)}
	}
	r:=httptest.NewRequest("GET","http://attacker.example/api/poi/status",nil)
	w:=httptest.NewRecorder();p.ServeHTTP(w,r);if w.Code!=403{t.Fatal("host boundary failed")}
}
func TestExactProxyAndHeaders(t *testing.T) {
	p:=fixture(t,func(w http.ResponseWriter,r *http.Request){
		if !apiPaths[r.URL.Path]||r.Method!="GET"{t.Error("unexpected upstream request")}
		for _,h:=range []string{"Authorization","Cookie","Origin","Referer","X-Forwarded-For"}{if r.Header.Get(h)!=""{t.Errorf("forwarded %s",h)}}
		if r.Header.Get("If-None-Match")!="\"test\""{t.Error("conditional header lost")}
		if r.URL.Path=="/api/poi/bbox"&&r.URL.RawQuery!="bbox=1,2,3,4&category=coffee"{t.Error("query changed")}
		w.Header().Set("Set-Cookie","secret=1")
		w.Header().Set("Access-Control-Allow-Origin","*")
		w.Header().Set("ETag","\"test\"");w.Header().Set("Cache-Control","public, max-age=60")
		if r.URL.Path=="/api/poi/attribution"{w.Header().Set("Content-Type","text/plain");fmt.Fprint(w,"notice");return}
		if r.URL.Path=="/api/poi/categories"{w.WriteHeader(304);return}
		w.Header().Set("Content-Type","application/json");fmt.Fprint(w,"{}")
	})
	h:=map[string]string{"Authorization":"test","Cookie":"test=1","Origin":previewOrigin,"Referer":previewOrigin+"/","X-Forwarded-For":"test","If-None-Match":"\"test\""}
	for _,path:=range []string{"/api/poi/status","/api/poi/categories","/api/poi/bbox?bbox=1,2,3,4&category=coffee","/api/poi/attribution"}{
		w:=request(p,"GET",path,h);want:=200;if path=="/api/poi/categories"{want=304}
		if w.Code!=want||w.Header().Get("ETag")!="\"test\""||w.Header().Get("Set-Cookie")!=""||w.Header().Get("Access-Control-Allow-Origin")!=""{t.Errorf("bad proxy response: %s %d",path,w.Code)}
	}
}
func TestProxyFailures(t *testing.T) {
	p:=fixture(t,func(w http.ResponseWriter,r *http.Request){
		switch r.URL.Path{
		case "/api/poi/status":http.Redirect(w,r,"/private",302)
		case "/api/poi/bbox":w.Header().Set("Content-Type","application/json");fmt.Fprint(w,strings.Repeat("x",bodyCap+1))
		case "/api/poi/categories":w.Header().Set("Content-Type","text/html");fmt.Fprint(w,"<script>bad</script>")
		case "/api/poi/attribution":w.Header().Set("Content-Type","application/json");w.Header().Set("Retry-After","1");w.WriteHeader(429);fmt.Fprint(w,"{}")
		default:t.Error("redirect followed")
		}
	})
	for _,path:=range []string{"/api/poi/status","/api/poi/bbox","/api/poi/categories"}{if w:=request(p,"GET",path,nil);w.Code!=502{t.Errorf("expected fail closed: %s %d",path,w.Code)}}
	w:=request(p,"GET","/api/poi/attribution",nil);if w.Code!=429||w.Header().Get("Retry-After")!="1"{t.Fatal("rate limit lost")}
	done:=make(chan struct{});close(done);p.childDone=done
	if w:=request(p,"GET","/api/poi/status",nil);w.Code!=503{t.Fatal("stopped child not rejected")}
}
func TestAllowlist(t *testing.T) {
	root:=t.TempDir()
	if err:=os.WriteFile(filepath.Join(root,"index.html"),[]byte("ok"),0600);err!=nil{t.Fatal(err)}
	if err:=os.Symlink(filepath.Join(root,"index.html"),filepath.Join(root,"alias.html"));err!=nil{t.Fatal(err)}
	if _,err:=loadAssets(root,[]string{"alias.html"});err==nil{t.Fatal("symlink served")}
	if _,err:=loadAssets(root,[]string{"missing"});err==nil{t.Fatal("missing asset accepted")}
	root=".";if _,err:=os.Stat("index.html");err!=nil{root="../.."}
	a,err:=loadAssets(root,staticFiles);if err!=nil{t.Fatal(err)}
	for _,path:=range []string{"/index.html","/service-worker.js","/assets/js/online-waypoints.js","/assets/vendor/workbox-7.4.0/workbox-sw.js"}{if len(a[path])==0{t.Errorf("missing %s",path)}}
}

func TestWebsiteDigest(t *testing.T){
 if !validWebsiteDigest("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")||validWebsiteDigest("")||validWebsiteDigest("not-a-digest"){t.Fatal("website digest validation")}
}

func TestOrdinaryProxyPreservesPOICache(t *testing.T) {
 p:=fixture(t,func(w http.ResponseWriter,r *http.Request){
  if r.Header.Get("X-POI-Local-Preview")!="" {t.Fatal("obsolete preview header forwarded")}
  if r.Header.Get("If-None-Match")!="test" {t.Fatal("conditional lost")}
  w.Header().Set("Content-Type","application/json")
  w.Header().Set("Cache-Control","public, max-age=60")
  w.Header().Set("ETag","test")
  fmt.Fprint(w,"{}")
 })
 w:=request(p,"GET","/api/poi/status",map[string]string{"X-POI-Local-Preview":"browser-supplied","If-None-Match":"test"})
 if w.Code!=200||w.Header().Get("Cache-Control")!="public, max-age=60"||w.Header().Get("ETag")!="test"{t.Fatal(w.Code,w.Header())}
}
