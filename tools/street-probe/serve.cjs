// Loopback test only. Stadia requests always originate in the browser.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const poi = require("../../assets/js/online-waypoints.js");
const search = require("../../assets/js/street-search.js");
const center = {lat: 37.993, lon: -121.81};

const allowed = new Set(["status", "categories", ...poi.KEYS.map(key =>
  "bbox?" + search.area(center, key).query)]);

function createServer(fetcher = fetch) {
  const assets = new Map([
    ["/", "index.html"],
    ["/probe.js", "probe.js"],
    ["/stadia.js", "../../assets/js/stadia.js"],
    ["/hybrid.js", "../../assets/js/street-search.js"],
    ["/waypoints.js", "../../assets/js/waypoints.js"],
    ["/online-waypoints.js", "../../assets/js/online-waypoints.js"],
    ["/street-directions.js", "../../assets/js/street-directions.js"]
  ].map(([url, file]) => [url, fs.readFileSync(path.join(__dirname, file))]));
  return http.createServer(async (req, res) => {
    const host = "127.0.0.1:" + req.socket.localPort;
    if (req.headers.host !== host || req.method !== "GET" ||
        (req.headers.origin && req.headers.origin !== "http://" + host)) {
      return res.writeHead(404).end();
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.url.startsWith("/api/poi/")) {
      const resource = req.url.slice("/api/poi/".length);
      if (!allowed.has(resource) || req.headers["x-street-probe"] !== "1") {
        return res.writeHead(404).end();
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      res.on("close", () => controller.abort());
      try {
        const data = await poi.getJSON(fetcher, poi.PRODUCTION, resource, controller.signal);
        res.writeHead(200, {"Content-Type": "application/json"}).end(JSON.stringify(data));
      } catch (error) {
        res.writeHead(error.code === "limited" ? 429 : 503).end();
      } finally {
        clearTimeout(timer);
      }
      return;
    }
    if (!assets.has(req.url)) return res.writeHead(404).end();
    res.writeHead(200, {
      "Content-Type": (req.url === "/" ? "text/html" : "text/javascript") + "; charset=utf-8",
      "X-Frame-Options": "DENY",
      "Permissions-Policy": "geolocation=()",
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; " +
        "connect-src 'self' https://api.stadiamaps.com; frame-ancestors 'none'; base-uri 'none'"
    });
    res.end(assets.get(req.url));
  });
}

if (require.main === module) {
  const server = createServer();
  server.listen(0, "127.0.0.1", () => {
    console.log("Open in Safari http://127.0.0.1:" + server.address().port + "/");
    console.log("Press Ctrl-C to stop.");
  });
}

module.exports = createServer;
