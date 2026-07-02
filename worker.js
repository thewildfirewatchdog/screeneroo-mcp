// ═══════════════════════════════════════════════════════════
// Screeneroo MCP Worker for Claude.ai Custom Connector
// Deploy this to Cloudflare Workers (free tier)
// ═══════════════════════════════════════════════════════════

const SCREENEROO_BASE = "https://screeneroo.com";
const SCREENEROO_KEY  = "ScreenerooKey2026";

// ── MCP manifest ────────────────────────────────────────────
const MANIFEST = {
  schema_version: "v1",
  name_for_human: "Screeneroo",
  name_for_model: "screeneroo",
  description_for_human: "Ask Claude about your Screeneroo worker activity — hours, sessions, status.",
  description_for_model: "Query live Screeneroo worker monitoring data. Use these tools to answer questions about worker online/offline status, hours worked today or yesterday, weekly summaries, and app usage.",
  auth: { type: "none" },
  api: { type: "openapi", url: "https://YOUR_WORKER_URL/openapi.json" },
  tools: [
    {
      name: "get_worker_status",
      description: "Get the current online/offline status of all workers right now.",
      input_schema: { type: "object", properties: {}, required: [] }
    },
    {
      name: "get_hours_today",
      description: "Get how many hours a worker has been active today.",
      input_schema: {
        type: "object",
        properties: {
          worker: { type: "string", description: "Worker ID, e.g. oaxaca_worker_pc. Omit for all workers." }
        },
        required: []
      }
    },
    {
      name: "get_hours_yesterday",
      description: "Get how many hours a worker was active yesterday.",
      input_schema: {
        type: "object",
        properties: {
          worker: { type: "string", description: "Worker ID. Omit for all workers." }
        },
        required: []
      }
    },
    {
      name: "get_weekly_summary",
      description: "Get a summary of hours and activity for the past 7 days.",
      input_schema: {
        type: "object",
        properties: {
          worker: { type: "string", description: "Worker ID. Omit for all workers." }
        },
        required: []
      }
    },
    {
      name: "get_app_usage",
      description: "Get which apps a worker has been using and for how long today.",
      input_schema: {
        type: "object",
        properties: {
          worker: { type: "string", description: "Worker ID. Omit for all workers." }
        },
        required: []
      }
    }
  ]
};

// ── Fetch helpers ────────────────────────────────────────────
async function screenerooGet(path) {
  const url = `${SCREENEROO_BASE}${path}`;
  const res = await fetch(url, {
    headers: { "X-Screeneroo-Key": SCREENEROO_KEY }
  });
  if (!res.ok) throw new Error(`Screeneroo returned ${res.status} for ${path}`);
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { raw: text }; }
}

async function screenerooPost(path, body) {
  const form = new URLSearchParams({ key: SCREENEROO_KEY, ...body });
  const res = await fetch(`${SCREENEROO_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString()
  });
  if (!res.ok) throw new Error(`Screeneroo returned ${res.status} for ${path}`);
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { raw: text }; }
}

// ── Tool handlers ────────────────────────────────────────────
async function handleTool(name, input) {
  const worker = input?.worker || null;

  if (name === "get_worker_status") {
    const data = await screenerooGet("/api/status.php?key=" + SCREENEROO_KEY);
    return { status: data };
  }

  if (name === "get_hours_today") {
    const params = worker ? `?key=${SCREENEROO_KEY}&worker=${worker}&period=today`
                          : `?key=${SCREENEROO_KEY}&period=today`;
    const data = await screenerooGet("/api/usage.php" + params);
    return { hours_today: data };
  }

  if (name === "get_hours_yesterday") {
    const params = worker ? `?key=${SCREENEROO_KEY}&worker=${worker}&period=yesterday`
                          : `?key=${SCREENEROO_KEY}&period=yesterday`;
    const data = await screenerooGet("/api/usage.php" + params);
    return { hours_yesterday: data };
  }

  if (name === "get_weekly_summary") {
    const params = worker ? `?key=${SCREENEROO_KEY}&worker=${worker}&period=week`
                          : `?key=${SCREENEROO_KEY}&period=week`;
    const data = await screenerooGet("/api/usage.php" + params);
    return { weekly_summary: data };
  }

  if (name === "get_app_usage") {
    const params = worker ? `?key=${SCREENEROO_KEY}&worker=${worker}`
                          : `?key=${SCREENEROO_KEY}`;
    const data = await screenerooGet("/api/usage.php" + params);
    return { app_usage: data };
  }

  throw new Error(`Unknown tool: ${name}`);
}

// ── MCP request handler ──────────────────────────────────────
async function handleMCP(req) {
  const body = await req.json();
  const { method, params, id } = body;

  try {
    if (method === "initialize") {
      return mcpOk(id, {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "screeneroo", version: "1.0.0" }
      });
    }

    if (method === "tools/list") {
      return mcpOk(id, { tools: MANIFEST.tools.map(t => ({
        name: t.name,
        description: t.description,
        inputSchema: t.input_schema
      }))});
    }

    if (method === "tools/call") {
      const result = await handleTool(params.name, params.arguments || {});
      return mcpOk(id, {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }]
      });
    }

    return mcpError(id, -32601, "Method not found");
  } catch (err) {
    return mcpError(id, -32603, err.message);
  }
}

function mcpOk(id, result) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), {
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
  });
}

function mcpError(id, code, message) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }), {
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }
  });
}

// ── Main fetch handler ───────────────────────────────────────
export default {
  async fetch(req) {
    const url = new URL(req.url);

    // CORS preflight
    if (req.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization"
        }
      });
    }

    // MCP endpoint
    if (req.method === "POST" && url.pathname === "/mcp") {
      return handleMCP(req);
    }

    // Health check
    if (url.pathname === "/" || url.pathname === "/health") {
      return new Response(JSON.stringify({ ok: true, service: "Screeneroo MCP" }), {
        headers: { "Content-Type": "application/json" }
      });
    }

    return new Response("Not found", { status: 404 });
  }
};
