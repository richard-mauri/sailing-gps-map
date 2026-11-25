# Cloudflare Worker — historical Saved View export proof of concept

**Historical reference only.** Superseded by `worker/sailing-map-library.mjs` and the current deployment procedure in DEVELOPMENT.md. Do not deploy this legacy script or configure the old token.

Owner dashboard evidence, 2026-11-25: active version 2889d7e2. This is a reconstruction of the owner-pasted original source plus the exact proposed export handler and the applied TextDecoder correction; not a byte-for-byte independent retrieval of deployed code. Reference only, not loaded by the PWA or deployed by this PR.

Worker: sailing-map-library. KV namespace: sailing-navigation-data. Binding: NAVIGATION_DATA. Encrypted production secret: NAVIGATION_EXPORT_TOKEN (value intentionally omitted). Preview shares production KV; the owner subsequently approved this for single-user testing. Rotate test token before further authenticated use.

## Reference source

```javascript
const BASE =
  "https://github.com/richard-mauri/sailing-gps-map/releases/download/maps-001/";

const MAPS = {
  "noaa": {
    name: "NOAA Nautical Chart",
    file: "sailinggo-noaa-z14-z15.pmtiles",
    size: 58594534
  },
  "usgs": {
    name: "USGS Topographic Map",
    file: "sailinggo-usgs-topo-z14-z15.pmtiles",
    size: 186115818
  }
};

async function exportViews(request, env) {
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  };

  const reply = (data, status) =>
    Response.json(data, { status, headers });

  if (request.method !== "POST") {
    return reply({ error: "Method not allowed" }, 405);
  }

  if (!env.NAVIGATION_EXPORT_TOKEN ||
      !env.NAVIGATION_DATA) {
    return reply({ error: "Export unavailable" }, 503);
  }

  if (request.headers.get("Authorization") !==
      `Bearer ${env.NAVIGATION_EXPORT_TOKEN}`) {
    return reply({ error: "Unauthorized" }, 401);
  }

  const contentType =
    request.headers.get("Content-Type") || "";

  if (contentType.split(";")[0].trim().toLowerCase()
      !== "application/json") {
    return reply({ error: "JSON required" }, 415);
  }

  try {
    const limit = 65536;
    const reader = request.body.getReader();
    const decoder = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: false
    });

    let size = 0;
    let body = "";

    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      size += value.byteLength;

      if (size > limit) {
        await reader.cancel();
        return reply({ error: "File too large" }, 413);
      }

      body += decoder.decode(value, { stream: true });
    }

    body += decoder.decode();

    const data = JSON.parse(body);

    if (!data ||
        data.format !== "sailing-gps-map-saved-views" ||
        data.version !== 1 ||
        !Array.isArray(data.views) ||
        data.views.length !== 1) {
      return reply({ error: "Invalid Saved View format" }, 400);
    }

    const view = data.views[0];

    if (!view ||
        typeof view.name !== "string" ||
        !view.name.trim() ||
        view.name.length > 40 ||
        !Number.isFinite(view.lat) ||
        !Number.isFinite(view.lng) ||
        !Number.isFinite(view.zoom) ||
        Math.abs(view.lat) > 90 ||
        Math.abs(view.lng) > 180 ||
        view.zoom < 0 ||
        view.zoom > 22) {
      return reply({ error: "Invalid Saved View" }, 400);
    }

    const key = `test/views/${crypto.randomUUID()}.json`;

    const record = {
      format: data.format,
      version: data.version,
      views: [{
        name: view.name,
        lat: view.lat,
        lng: view.lng,
        zoom: view.zoom
      }]
    };

    try {
      await env.NAVIGATION_DATA.put(
        key,
        JSON.stringify(record, null, 2)
      );
    } catch {
      return reply({ error: "Storage write failed" }, 502);
    }

    return reply({
      success: true,
      key,
      name: view.name
    }, 201);

  } catch {
    return reply({ error: "Invalid JSON" }, 400);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // New navigation export endpoint
    if (url.pathname === "/navigation/views") {
      return exportViews(request, env);
    }

    // Existing map import functionality
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Expose-Headers": "Content-Length, Content-Disposition",
      "X-Content-Type-Options": "nosniff"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response("Method not allowed", {
        status: 405, headers
      });
    }

    if (url.pathname === "/catalog.json") {
      const catalog = Object.entries(MAPS).map(([id, item]) => ({
        id,
        ...item,
        url: `${url.origin}/maps/${id}`
      }));

      return Response.json({
        version: 1,
        maps: catalog
      }, { headers });
    }

    const id = url.pathname.split("/")[2];

    if (url.pathname !== `/maps/${id}` ||
        !Object.hasOwn(MAPS, id)) {
      return new Response("Map not found", {
        status: 404, headers
      });
    }

    const item = MAPS[id];

    try {
      const upstream = await fetch(BASE + item.file, {
        method: request.method,
        redirect: "follow"
      });

      if (upstream.status !== 200) {
        return new Response("Map unavailable", {
          status: 502, headers
        });
      }

      headers["Content-Type"] = "application/octet-stream";
      headers["Content-Disposition"] =
        `attachment; filename="${item.file}"`;

      const length = upstream.headers.get("Content-Length");
      if (length) headers["Content-Length"] = length;

      return new Response(upstream.body, {
        status: 200,
        headers
      });

    } catch {
      return new Response("Map download failed", {
        status: 502, headers
      });
    }
  }
};
```

## Reproduction and observed results

With owner authorization for another synthetic write, use the Cloudflare Worker HTTP panel, POST /navigation/views, headers Authorization: Bearer [private token] and Content-Type: application/json. Never include the token in screenshots or logs. Test payload:

```json
{
  "format": "sailing-gps-map-saved-views",
  "version": 1,
  "views": [
    {
      "name": "Test View",
      "lat": 0,
      "lng": 0,
      "zoom": 14
    }
  ]
}
```

Observed: catalog GET 200, POST without authorization 401, authorized synthetic POST 201, matching JSON visible under test/views/<UUID>.json in KV Pairs. Close inspection using Cancel. No real records, no online import, no browser CORS or per-user authorization yet. Full map downloads and invalid input cases not verified after deployment. This reference is not a production authentication design; the test route is not suitable for real data. See [architecture](ARCHITECTURE.md) and [development](DEVELOPMENT.md).
