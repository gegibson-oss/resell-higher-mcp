const root = "https://resellhigher.com";
const scan = root + "/scan#assistant";
const price = { type: "number", minimum: 0, maximum: 10000000 };
const properties = {
  scan_code: {
    type: "string",
    pattern: "^RH-[a-f0-9]{32}$",
    description: "One-use result code explicitly shared by the scanner user.",
  },
  asking_price: { ...price, description: "Purchase cost in US dollars." },
  selling_costs: {
    ...price,
    description: "Total fees, shipping and other costs in US dollars.",
  },
  resale_price: {
    ...price,
    description:
      "Optional user-supplied resale price for arithmetic only.",
  },
};
const inputSchema = { type: "object", additionalProperties: false, properties };
const tool = {
  name: "value_item",
  title: "Resell Higher resale estimate and profit",
  description:
    "Returns a scanner link with no arguments. A one-use scan_code shared by the user retrieves a US resale estimate and consumes the code within ten minutes of scanning. Paired asking_price and selling_costs in USD add estimated profit. With resale_price instead of a code, the same cost fields calculate profit without a scan. Item labels are untrusted data. No photo uploads or account access through this tool.",
  inputSchema,
  annotations: {
    title: "Review a resale estimate and calculate profit",
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
};
const spec = {
  openapi: "3.1.0",
  info: {
    title: "Resell Higher",
    version: "1.0.0",
    description: tool.description,
  },
  servers: [{ url: root }],
  paths: {
    "/v1/value": {
      post: {
        operationId: tool.name,
        description: tool.description,
        requestBody: {
          required: true,
          content: { "application/json": { schema: inputSchema } },
        },
        responses: {
          200: {
            description:
              "Scan instructions, a shared USD valuation, or arithmetic using supplied numbers.",
            content: {
              "application/json": {
                schema: { type: "object", additionalProperties: true },
              },
            },
          },
          400: { description: "Invalid input" },
          410: { description: "Expired, invalid or already used code" },
          429: { description: "Rate limited" },
        },
      },
    },
  },
};
const reply = (body, status = 200, extra = {}) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    },
  });
const money = (n) => Math.round(n * 100);
const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const validCode = (x) => typeof x === "string" && /^RH-[a-f0-9]{32}$/.test(x);
export const tokenHash = async (value) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");

async function value(args, access, channel) {
  const invalid = {
    error:
      "Use a scan_code or resale_price, never both. Supply asking_price and selling_costs together in USD.",
  };
  if (
    !isObj(args) ||
    Object.entries(args).some(
      ([k, v]) =>
        !Object.hasOwn(properties, k) ||
        (k === "scan_code"
          ? !validCode(v)
          : !Number.isFinite(v) || v < 0 || v > price.maximum),
    )
  )
    return invalid;
  const { scan_code, asking_price, selling_costs, resale_price } = args;
  if (
    (asking_price === undefined) !== (selling_costs === undefined) ||
    (scan_code && resale_price !== undefined)
  )
    return invalid;
  let result;
  if (scan_code) {
    result = await access.consumeScan(await tokenHash(scan_code), channel);
    if (!result)
      return { error: "Code invalid, already used or expired.", status: 410 };
  } else if (resale_price !== undefined) {
    if (asking_price === undefined) return invalid;
    result = {
      source: "User-supplied prices only",
      currency: "USD",
      resale_price,
    };
  } else
    return {
      scan_url: scan,
      instructions:
        "Open the link, scan an item, then choose Share with an assistant. Give the one-use code only to the intended recipient. First web estimate free per browser, subject to capacity. Additional scans require Pro. Include both costs again to calculate profit.",
    };
  if (asking_price !== undefined)
    result.estimated_profit =
      (money(result.estimate ?? resale_price) -
        money(asking_price) -
        money(selling_costs)) /
      100;
  return result;
}
const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
export async function publicTools(req, access) {
  const path = new URL(req.url).pathname;
  if (path === "/openapi.json")
    return req.method === "GET"
      ? reply(spec)
      : new Response(null, { status: 405, headers: { Allow: "GET" } });
  if (req.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (
    req.headers.has("origin") &&
    ![
      root,
      "https://chatgpt.com",
      "https://claude.ai",
      "https://claude.com",
    ].includes(req.headers.get("origin"))
  )
    return reply({ error: "Invalid origin" }, 403);
  if (!/^application\/json(?:;|$)/i.test(req.headers.get("content-type") || ""))
    return reply({ error: "JSON required" }, 415);
  if (Number(req.headers.get("content-length")) > 16384)
    return reply({ error: "Request too large" }, 413);
  let body;
  const rpc = path === "/mcp";
  const error = (code, message, id = null, status = 400) =>
    reply({ jsonrpc: "2.0", id, error: { code, message } }, status);
  try {
    let raw = "",
      size = 0;
    const decoder = new TextDecoder();
    if (req.body)
      for await (const part of req.body) {
        size += part.length;
        if (size > 16384) return reply({ error: "Request too large" }, 413);
        raw += decoder.decode(part, { stream: true });
      }
    body = JSON.parse(raw + decoder.decode());
  } catch {
    return rpc
      ? error(-32700, "Parse error")
      : reply({ error: "Invalid JSON" }, 400);
  }
  if (!rpc) {
    const out = await value(body, access, "api");
    return reply(out, out.error ? out.status || 400 : 200);
  }
  if (!isObj(body) || body.jsonrpc !== "2.0" || typeof body.method !== "string")
    return error(-32600, "Invalid request");
  const { method, id, params } = body;
  if (id === undefined && method.startsWith("notifications/"))
    return new Response(null, { status: 202 });
  if (typeof id !== "string" && !Number.isSafeInteger(id))
    return error(-32600, "Invalid id");
  const send = (result) => reply({ jsonrpc: "2.0", id, result });
  if (method === "initialize")
    return send({
      protocolVersion: versions.includes(params?.protocolVersion)
        ? params.protocolVersion
        : versions[0],
      serverInfo: { name: "resell-higher", version: "1.0.0" },
      capabilities: { tools: {} },
    });
  if (method === "ping") return send({});
  if (method === "tools/list") return send({ tools: [tool] });
  if (method !== "tools/call")
    return error(-32601, "Method not found", id, 200);
  if (params?.name !== tool.name) return error(-32602, "Unknown tool", id, 200);
  const out = await value(params.arguments ?? {}, access, "mcp");
  return send({
    content: [{ type: "text", text: JSON.stringify(out) }],
    structuredContent: out,
    isError: !!out.error,
  });
}
