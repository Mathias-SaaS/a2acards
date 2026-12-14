// Cloudflare Worker for a2acards.com.
//
// Static files are served by Workers Static Assets. Only /a2a and /a2a/* reach
// this script (see `run_worker_first` in wrangler.jsonc); it serves the site's
// A2A v1.0 agent at /a2a/v1 over JSON-RPC and HTTP+JSON. The main module may
// export only handlers, so the code lives in http.js and a2a-agent.js.

import { handleA2A } from "./http.js";

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/a2a" || pathname.startsWith("/a2a/")) return handleA2A(request, env);
    return env.ASSETS.fetch(request);
  },
};
