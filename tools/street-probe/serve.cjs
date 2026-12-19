// Serve exactly four files. The browser contacts Stadia directly.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

function createServer() {
  const assets = new Map([
    ["/", "index.html"],
    ["/probe.js", "probe.js"],
    ["/stadia.js", "stadia.js"],
    ["/street-directions.js", "../../assets/js/street-directions.js"]
  ].map(([url, file]) => [url, fs.readFileSync(path.join(__dirname, file))]));
  return http.createServer((req, res) => {
    if (req.headers.host !== "127.0.0.1:" + req.socket.localPort ||
        req.method !== "GET" || !assets.has(req.url)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": (req.url === "/" ? "text/html" : "text/javascript") + "; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      "Permissions-Policy": "geolocation=()",
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; " +
        "connect-src https://api.stadiamaps.com; frame-ancestors 'none'; base-uri 'none'"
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
