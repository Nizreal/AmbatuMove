export interface Env {
  AMBATUFIT_BASE_URL: string;
  AMBATUNOURISH_BASE_URL: string;
  AMBATUFIT_API_KEY?: string;
  AMBATUNOURISH_API_KEY?: string;
}

type PartnerSource = "ambatufit" | "ambatunourish";

const SERVICE_NAME = "ambatumove-integration";
const UPSTREAM_TIMEOUT_MS = 10_000;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept",
};

function jsonResponse(
  status: number,
  body: unknown,
  requestId: string,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Request-ID": requestId,
      ...CORS_HEADERS,
    },
  });
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  requestId: string,
  upstreamStatus?: number,
): Response {
  const errObj: Record<string, unknown> = { code, message };
  if (upstreamStatus !== undefined) {
    errObj.upstream_status = upstreamStatus;
  }
  return jsonResponse(
    status,
    {
      error: errObj,
      meta: {
        request_id: requestId,
        service: SERVICE_NAME,
      },
    },
    requestId,
  );
}

async function forwardToPartner(
  request: Request,
  source: PartnerSource,
  baseUrl: string,
  apiKey: string | undefined,
  upstreamPath: string,
  requestId: string,
): Promise<Response> {
  if (!apiKey) {
    return errorResponse(
      503,
      "PARTNER_NOT_CONFIGURED",
      `${source} partner API key is not configured.`,
      requestId,
    );
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = `${baseUrl.replace(/\/+$/, "")}${upstreamPath}${incomingUrl.search}`;

  const headers = new Headers({
    Accept: "application/json",
    "X-API-Key": apiKey,
    "X-Request-ID": requestId,
  });

  let body: string | undefined;
  if (request.method === "POST") {
    headers.set("Content-Type", "application/json");
    body = await request.text();
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(targetUrl, {
      method: request.method,
      headers,
      body,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      return errorResponse(
        504,
        "PARTNER_TIMEOUT",
        `Upstream ${source} service timed out.`,
        requestId,
      );
    }
    return errorResponse(
      502,
      "PARTNER_UNAVAILABLE",
      `Could not reach upstream ${source} service.`,
      requestId,
    );
  }

  const rawText = await upstreamRes.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return errorResponse(
        upstreamRes.status >= 400 ? upstreamRes.status : 502,
        upstreamRes.status === 429 ? "RATE_LIMITED" : "PARTNER_INVALID_RESPONSE",
        `Upstream ${source} returned a non-JSON response (HTTP ${upstreamRes.status}).`,
        requestId,
        upstreamRes.status,
      );
    }
  }

  if (!upstreamRes.ok) {
    const obj =
      parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>)
        : {};
    const nestedErr =
      obj.error && typeof obj.error === "object"
        ? (obj.error as Record<string, unknown>)
        : undefined;
    const code =
      (typeof nestedErr?.code === "string" && nestedErr.code) ||
      (typeof obj.code === "string" && obj.code) ||
      (upstreamRes.status === 404
        ? "NOT_FOUND"
        : upstreamRes.status === 422
          ? "VALIDATION_ERROR"
          : upstreamRes.status === 429
            ? "RATE_LIMITED"
            : "PARTNER_ERROR");
    const message =
      (typeof nestedErr?.message === "string" && nestedErr.message) ||
      (typeof obj.message === "string" && obj.message) ||
      `Upstream ${source} returned HTTP ${upstreamRes.status}.`;
    return errorResponse(
      upstreamRes.status,
      code,
      message,
      requestId,
      upstreamRes.status,
    );
  }

  const unwrapped =
    parsed &&
    typeof parsed === "object" &&
    "data" in (parsed as Record<string, unknown>) &&
    Object.keys(parsed as Record<string, unknown>).length <= 2
      ? (parsed as Record<string, unknown>).data
      : parsed;

  return jsonResponse(
    upstreamRes.status,
    {
      data: unwrapped,
      meta: {
        request_id: requestId,
        source,
      },
    },
    requestId,
  );
}

const handler: ExportedHandler<Env> = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const requestId =
      request.headers.get("X-Request-ID")?.trim() || crypto.randomUUID();

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "X-Request-ID": requestId,
          ...CORS_HEADERS,
        },
      });
    }

    const { pathname } = new URL(request.url);
    const method = request.method;

    if (method === "GET" && pathname === "/health") {
      return jsonResponse(
        200,
        { status: "ok", service: SERVICE_NAME },
        requestId,
      );
    }

    // --- AmbatuNourish routes ---
    if (method === "GET") {
      const barcodeMatch = pathname.match(
        /^\/api\/v1\/nutrition\/products\/barcode\/([^/]+)$/,
      );
      if (barcodeMatch) {
        return forwardToPartner(
          request,
          "ambatunourish",
          env.AMBATUNOURISH_BASE_URL,
          env.AMBATUNOURISH_API_KEY,
          `/partner/products/barcode/${barcodeMatch[1]}`,
          requestId,
        );
      }
    }

    if (
      method === "POST" &&
      pathname === "/api/v1/nutrition/products/generic-estimate"
    ) {
      return forwardToPartner(
        request,
        "ambatunourish",
        env.AMBATUNOURISH_BASE_URL,
        env.AMBATUNOURISH_API_KEY,
        "/partner/products/generic-estimate",
        requestId,
      );
    }

    if (
      method === "POST" &&
      pathname === "/api/v1/nutrition/assessment/product"
    ) {
      return forwardToPartner(
        request,
        "ambatunourish",
        env.AMBATUNOURISH_BASE_URL,
        env.AMBATUNOURISH_API_KEY,
        "/partner/assessment/product",
        requestId,
      );
    }

    // --- AmbatuFit routes ---
    if (method === "GET" && pathname === "/api/v1/professionals") {
      return forwardToPartner(
        request,
        "ambatufit",
        env.AMBATUFIT_BASE_URL,
        env.AMBATUFIT_API_KEY,
        "/partner/professionals",
        requestId,
      );
    }

    if (method === "GET") {
      const slotsMatch = pathname.match(
        /^\/api\/v1\/professionals\/([^/]+)\/slots$/,
      );
      if (slotsMatch) {
        return forwardToPartner(
          request,
          "ambatufit",
          env.AMBATUFIT_BASE_URL,
          env.AMBATUFIT_API_KEY,
          `/partner/professionals/${slotsMatch[1]}/slots`,
          requestId,
        );
      }
    }

    if (
      (method === "GET" || method === "POST") &&
      pathname === "/api/v1/bookings"
    ) {
      return forwardToPartner(
        request,
        "ambatufit",
        env.AMBATUFIT_BASE_URL,
        env.AMBATUFIT_API_KEY,
        "/partner/bookings",
        requestId,
      );
    }

    if (
      method === "GET" &&
      pathname === "/api/v1/health/recommendations/physical-activity"
    ) {
      return forwardToPartner(
        request,
        "ambatufit",
        env.AMBATUFIT_BASE_URL,
        env.AMBATUFIT_API_KEY,
        "/partner/recommendations/physical-activity",
        requestId,
      );
    }

    if (method === "POST" && pathname === "/api/v1/health/injury-check") {
      return forwardToPartner(
        request,
        "ambatufit",
        env.AMBATUFIT_BASE_URL,
        env.AMBATUFIT_API_KEY,
        "/partner/injury-check",
        requestId,
      );
    }

    return errorResponse(
      404,
      "RESOURCE_NOT_FOUND",
      `Route ${method} ${pathname} was not found.`,
      requestId,
    );
  },
};

export default handler;
