import { openApiSpec, swaggerHtml } from "./openapi";

export interface Env {
  AMBATUMOVE_BASE_URL: string;
  AMBATUFIT_BASE_URL: string;
  AMBATUNOURISH_BASE_URL: string;
  AMBATUFIT_API_KEY?: string;
  AMBATUNOURISH_API_KEY?: string;
}

type PartnerSource = "ambatufit" | "ambatunourish" | "ambatumove";

const SERVICE_NAME = "ambatumove-integration";
const UPSTREAM_TIMEOUT_MS = 10_000;
const EDGE_CACHE_TTL_SECONDS = 300;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept",
};

function jsonResponse(
  status: number,
  body: unknown,
  requestId: string,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Request-ID": requestId,
      ...CORS_HEADERS,
      ...extraHeaders,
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
      meta: { request_id: requestId, service: SERVICE_NAME },
    },
    requestId,
  );
}

type FetchJsonResult =
  | { ok: true; status: number; data: unknown }
  | { ok: false; status: number; code: string; message: string };

async function fetchJson(
  url: string,
  method: "GET" | "POST",
  source: PartnerSource,
  requestId: string,
  apiKey?: string,
  body?: unknown,
): Promise<FetchJsonResult> {
  const headers = new Headers({
    Accept: "application/json",
    "X-Request-ID": requestId,
  });
  if (apiKey) headers.set("X-API-Key", apiKey);
  let serialized: string | undefined;
  if (method === "POST") {
    headers.set("Content-Type", "application/json");
    serialized = typeof body === "string" ? body : JSON.stringify(body ?? {});
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: serialized,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      return {
        ok: false,
        status: 504,
        code: "PARTNER_TIMEOUT",
        message: `Upstream ${source} timed out.`,
      };
    }
    return {
      ok: false,
      status: 502,
      code: "PARTNER_UNAVAILABLE",
      message: `Could not reach upstream ${source}.`,
    };
  }

  const rawText = await res.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        status: res.status >= 400 ? res.status : 502,
        code: res.status === 429 ? "RATE_LIMITED" : "PARTNER_INVALID_RESPONSE",
        message: `Upstream ${source} returned non-JSON (HTTP ${res.status}).`,
      };
    }
  }

  if (!res.ok) {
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
      (res.status === 404
        ? "NOT_FOUND"
        : res.status === 422
          ? "VALIDATION_ERROR"
          : res.status === 429
            ? "RATE_LIMITED"
            : "PARTNER_ERROR");
    const message =
      (typeof nestedErr?.message === "string" && nestedErr.message) ||
      (typeof obj.message === "string" && obj.message) ||
      `Upstream ${source} returned HTTP ${res.status}.`;
    return { ok: false, status: res.status, code, message };
  }

  const unwrapped =
    parsed &&
    typeof parsed === "object" &&
    "data" in (parsed as Record<string, unknown>) &&
    Object.keys(parsed as Record<string, unknown>).length <= 2
      ? (parsed as Record<string, unknown>).data
      : parsed;

  return { ok: true, status: res.status, data: unwrapped };
}

async function forwardToPartner(
  request: Request,
  ctx: ExecutionContext,
  source: "ambatufit" | "ambatunourish",
  baseUrl: string,
  apiKey: string | undefined,
  upstreamPath: string,
  requestId: string,
  cacheable = false,
): Promise<Response> {
  if (!apiKey) {
    return errorResponse(
      503,
      "PARTNER_NOT_CONFIGURED",
      `${source} partner API key is not configured.`,
      requestId,
    );
  }

  const cache = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(request.url, { method: "GET" });
  if (cacheable && request.method === "GET") {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const hitHeaders = new Headers(cached.headers);
      hitHeaders.set("X-Cache", "HIT");
      hitHeaders.set("X-Request-ID", requestId);
      return new Response(cached.body, {
        status: cached.status,
        headers: hitHeaders,
      });
    }
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = `${baseUrl.replace(/\/+$/, "")}${upstreamPath}${incomingUrl.search}`;
  const rawBody = request.method === "POST" ? await request.text() : undefined;
  const result = await fetchJson(
    targetUrl,
    request.method === "POST" ? "POST" : "GET",
    source,
    requestId,
    apiKey,
    rawBody,
  );

  if (!result.ok) {
    return errorResponse(
      result.status,
      result.code,
      result.message,
      requestId,
      result.status,
    );
  }

  const extra: Record<string, string> = cacheable
    ? {
        "Cache-Control": `public, max-age=${EDGE_CACHE_TTL_SECONDS}`,
        "X-Cache": "MISS",
      }
    : {};

  const response = jsonResponse(
    result.status,
    {
      data: result.data,
      meta: { request_id: requestId, source },
    },
    requestId,
    extra,
  );

  if (cacheable && request.method === "GET") {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

async function handlePostWorkoutNutrition(
  request: Request,
  env: Env,
  requestId: string,
): Promise<Response> {
  if (!env.AMBATUNOURISH_API_KEY) {
    return errorResponse(
      503,
      "PARTNER_NOT_CONFIGURED",
      "ambatunourish partner API key is not configured.",
      requestId,
    );
  }

  let input: Record<string, unknown> = {};
  try {
    input = (await request.json()) as Record<string, unknown>;
  } catch {
    return errorResponse(400, "VALIDATION_ERROR", "Invalid JSON body.", requestId);
  }

  const activity = typeof input.activity === "string" && input.activity.trim() ? input.activity.trim() : "walking";
  const intensity = typeof input.intensity === "string" && input.intensity.trim() ? input.intensity.trim() : "moderate";
  const durationMinutes = typeof input.duration_minutes === "number" && input.duration_minutes > 0 ? input.duration_minutes : 30;
  const weightKg = typeof input.weight_kg === "number" && input.weight_kg > 0 ? input.weight_kg : 70;
  const barcode = typeof input.barcode === "string" ? input.barcode.trim() : "";
  const query = typeof input.query === "string" && input.query.trim() ? input.query.trim() : "Mi Kocok";

  const calorieUrl = `${env.AMBATUMOVE_BASE_URL.replace(/\/+$/, "")}/calories/estimate?activity=${encodeURIComponent(activity)}&intensity=${encodeURIComponent(intensity)}&duration_minutes=${encodeURIComponent(String(durationMinutes))}&weight_kg=${encodeURIComponent(String(weightKg))}`;
  const nourishUrl = barcode
    ? `${env.AMBATUNOURISH_BASE_URL.replace(/\/+$/, "")}/partner/products/barcode/${encodeURIComponent(barcode)}`
    : `${env.AMBATUNOURISH_BASE_URL.replace(/\/+$/, "")}/partner/products/generic-estimate`;

  const [burnRes, mealRes] = await Promise.all([
    fetchJson(calorieUrl, "GET", "ambatumove", requestId),
    fetchJson(
      nourishUrl,
      barcode ? "GET" : "POST",
      "ambatunourish",
      requestId,
      env.AMBATUNOURISH_API_KEY,
      barcode ? undefined : { query },
    ),
  ]);

  if (!burnRes.ok && !mealRes.ok) {
    return errorResponse(
      502,
      "PARTNER_UNAVAILABLE",
      "Both AmbatuMove calorie service and AmbatuNourish are unavailable.",
      requestId,
    );
  }

  const fallbacks: string[] = [];
  if (!burnRes.ok) fallbacks.push(`ambatumove_calories:${burnRes.code}`);
  if (!mealRes.ok) fallbacks.push(`ambatunourish:${mealRes.code}`);

  const burnObj = burnRes.ok && burnRes.data && typeof burnRes.data === "object" ? (burnRes.data as Record<string, unknown>) : null;
  const mealObj = mealRes.ok && mealRes.data && typeof mealRes.data === "object" ? (mealRes.data as Record<string, unknown>) : null;
  const nutrients = mealObj?.nutrientsPer100 && typeof mealObj.nutrientsPer100 === "object" ? (mealObj.nutrientsPer100 as Record<string, unknown>) : null;

  const estimatedBurnKcal = typeof burnObj?.estimated_kcal === "number" ? burnObj.estimated_kcal : null;
  const mealProteinPer100 = typeof nutrients?.protein === "number" ? nutrients.protein : null;
  const mealEnergyPer100 = typeof nutrients?.energy === "number" ? nutrients.energy : null;

  return jsonResponse(
    200,
    {
      data: {
        workout_burn: burnRes.ok ? burnRes.data : null,
        meal_nutrition: mealRes.ok ? mealRes.data : null,
        summary: {
          estimated_burn_kcal: estimatedBurnKcal,
          meal_protein_per_100: mealProteinPer100,
          meal_energy_per_100: mealEnergyPer100,
          net_note:
            fallbacks.length > 0
              ? "Sebagian layanan mitra tidak merespons; menampilkan data yang tersedia."
              : "Perkiraan pembakaran kalori dan profil nutrisi berhasil digabungkan.",
        },
        degraded: fallbacks.length > 0,
        fallbacks_used: fallbacks,
      },
      meta: { request_id: requestId, source: "combined" },
    },
    requestId,
  );
}

async function handleSafeWorkoutGuidance(
  request: Request,
  env: Env,
  requestId: string,
): Promise<Response> {
  if (!env.AMBATUFIT_API_KEY) {
    return errorResponse(
      503,
      "PARTNER_NOT_CONFIGURED",
      "ambatufit partner API key is not configured.",
      requestId,
    );
  }

  let input: Record<string, unknown> = {};
  try {
    input = (await request.json()) as Record<string, unknown>;
  } catch {
    return errorResponse(400, "VALIDATION_ERROR", "Invalid JSON body.", requestId);
  }

  const symptom =
    typeof input.complaint === "string"
      ? input.complaint.trim()
      : typeof input.symptom === "string"
        ? input.symptom.trim()
        : "";
  const workoutReq = {
    goal: typeof input.goal === "string" && input.goal ? input.goal : "strength",
    workout_type: typeof input.workout_type === "string" && input.workout_type ? input.workout_type : "strength",
    duration_minutes: typeof input.duration_minutes === "number" && input.duration_minutes > 0 ? input.duration_minutes : 30,
    experience_level: typeof input.experience_level === "string" && input.experience_level ? input.experience_level : "beginner",
    environment: typeof input.environment === "string" && input.environment ? input.environment : "gym",
    equipment_source: typeof input.equipment_source === "string" && input.equipment_source ? input.equipment_source : "assumed_common_gym",
    save: false,
  };

  const fitBase = env.AMBATUFIT_BASE_URL.replace(/\/+$/, "");
  const moveBase = env.AMBATUMOVE_BASE_URL.replace(/\/+$/, "");

  const [doctorsRes, workoutRes, triageRes] = await Promise.all([
    fetchJson(`${fitBase}/partner/professionals?specialty=doctor`, "GET", "ambatufit", requestId, env.AMBATUFIT_API_KEY),
    fetchJson(`${moveBase}/workouts/generate`, "POST", "ambatumove", requestId, undefined, workoutReq),
    symptom
      ? fetchJson(`${fitBase}/partner/injury-check`, "POST", "ambatufit", requestId, env.AMBATUFIT_API_KEY, { complaint: symptom })
      : Promise.resolve(null),
  ]);

  if (!doctorsRes.ok && !workoutRes.ok) {
    return errorResponse(
      502,
      "PARTNER_UNAVAILABLE",
      "Both AmbatuFit and AmbatuMove workout services are unavailable.",
      requestId,
    );
  }

  const fallbacks: string[] = [];
  if (!doctorsRes.ok) fallbacks.push(`ambatufit_doctors:${doctorsRes.code}`);
  if (!workoutRes.ok) fallbacks.push(`ambatumove_workout:${workoutRes.code}`);
  if (triageRes && !triageRes.ok) fallbacks.push(`ambatufit_triage:${triageRes.code}`);

  const triageObj = triageRes && triageRes.ok && triageRes.data && typeof triageRes.data === "object"
    ? (triageRes.data as Record<string, unknown>)
    : null;
  const severity = typeof triageObj?.severity === "string" ? triageObj.severity.toLowerCase() : "";
  const stopWorkout = severity === "high" || severity === "urgent" || severity === "emergency";

  return jsonResponse(
    200,
    {
      data: {
        injury_triage: triageRes && triageRes.ok ? triageRes.data : null,
        professionals: doctorsRes.ok ? doctorsRes.data : null,
        workout_preview: !stopWorkout && workoutRes.ok ? workoutRes.data : null,
        workout_withheld_for_safety: stopWorkout,
        guidance: stopWorkout
          ? "Keluhan mengindikasikan risiko tinggi; latihan ditahan dan disarankan konsultasi dokter terlebih dahulu."
          : fallbacks.length > 0
            ? "Sebagian layanan tidak merespons; tetap utamakan kehati-hatian dan konsultasi bila keluhan berlanjut."
            : "Rencana latihan aman dan daftar tenaga profesional berhasil disiapkan.",
        degraded: fallbacks.length > 0,
        fallbacks_used: fallbacks,
      },
      meta: { request_id: requestId, source: "combined" },
    },
    requestId,
  );
}

const handler: ExportedHandler<Env> = {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const requestId =
      request.headers.get("X-Request-ID")?.trim() || crypto.randomUUID();

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: { "X-Request-ID": requestId, ...CORS_HEADERS },
      });
    }

    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method;

    if (method === "GET" && pathname === "/health") {
      return jsonResponse(200, { status: "ok", service: SERVICE_NAME }, requestId);
    }

    if (method === "GET" && pathname === "/openapi.json") {
      return jsonResponse(200, openApiSpec(url.origin), requestId);
    }

    if (method === "GET" && pathname === "/docs") {
      return new Response(swaggerHtml(), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "X-Request-ID": requestId,
        },
      });
    }

    // --- Combined Cross-Service Orchestration ---
    if (method === "POST" && pathname === "/api/v1/combined/post-workout-nutrition") {
      return handlePostWorkoutNutrition(request, env, requestId);
    }
    if (method === "POST" && pathname === "/api/v1/combined/safe-workout-guidance") {
      return handleSafeWorkoutGuidance(request, env, requestId);
    }

    // --- AmbatuNourish routes ---
    if (method === "GET") {
      const barcodeMatch = pathname.match(
        /^\/api\/v1\/nutrition\/products\/barcode\/([^/]+)$/,
      );
      if (barcodeMatch) {
        return forwardToPartner(
          request,
          ctx,
          "ambatunourish",
          env.AMBATUNOURISH_BASE_URL,
          env.AMBATUNOURISH_API_KEY,
          `/partner/products/barcode/${barcodeMatch[1]}`,
          requestId,
          true,
        );
      }
    }

    if (method === "POST" && pathname === "/api/v1/nutrition/products/generic-estimate") {
      return forwardToPartner(
        request,
        ctx,
        "ambatunourish",
        env.AMBATUNOURISH_BASE_URL,
        env.AMBATUNOURISH_API_KEY,
        "/partner/products/generic-estimate",
        requestId,
      );
    }

    if (method === "POST" && pathname === "/api/v1/nutrition/assessment/product") {
      return forwardToPartner(
        request,
        ctx,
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
        ctx,
        "ambatufit",
        env.AMBATUFIT_BASE_URL,
        env.AMBATUFIT_API_KEY,
        "/partner/professionals",
        requestId,
        true,
      );
    }

    if (method === "GET") {
      const slotsMatch = pathname.match(/^\/api\/v1\/professionals\/([^/]+)\/slots$/);
      if (slotsMatch) {
        return forwardToPartner(
          request,
          ctx,
          "ambatufit",
          env.AMBATUFIT_BASE_URL,
          env.AMBATUFIT_API_KEY,
          `/partner/professionals/${slotsMatch[1]}/slots`,
          requestId,
        );
      }
    }

    if ((method === "GET" || method === "POST") && pathname === "/api/v1/bookings") {
      return forwardToPartner(
        request,
        ctx,
        "ambatufit",
        env.AMBATUFIT_BASE_URL,
        env.AMBATUFIT_API_KEY,
        "/partner/bookings",
        requestId,
      );
    }

    if (method === "GET" && pathname === "/api/v1/health/recommendations/physical-activity") {
      return forwardToPartner(
        request,
        ctx,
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
        ctx,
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
