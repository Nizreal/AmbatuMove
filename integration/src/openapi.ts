export function openApiSpec(origin: string) {
  return {
    openapi: "3.0.3",
    info: {
      title: "AmbatuMove Integration API",
      version: "1.1.0",
      description:
        "External partner orchestration service for AmbatuMove (deployed on Cloudflare Workers outside the STB). Combines AmbatuMove core endpoints with AmbatuNourish and AmbatuFit while keeping partner API keys server-side.",
    },
    servers: [{ url: origin }],
    tags: [
      { name: "Health", description: "Service status" },
      { name: "Combined", description: "Cross-service orchestration with fallback" },
      { name: "AmbatuNourish", description: "Nutrition & barcode lookup" },
      { name: "AmbatuFit", description: "Medical professionals, slots & triage" },
    ],
    paths: {
      "/health": {
        get: {
          tags: ["Health"],
          summary: "Health check",
          responses: { "200": { description: "Service is healthy" } },
        },
      },
      "/api/v1/combined/post-workout-nutrition": {
        post: {
          tags: ["Combined"],
          summary: "Post-workout calorie burn vs meal nutrition",
          description:
            "Calls AmbatuMove /calories/estimate and AmbatuNourish (barcode or generic-estimate) in parallel. Falls back gracefully if one upstream is unavailable.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    activity: { type: "string", example: "walking" },
                    intensity: { type: "string", enum: ["low", "moderate", "vigorous"], example: "moderate" },
                    duration_minutes: { type: "integer", example: 30 },
                    weight_kg: { type: "number", example: 70 },
                    barcode: { type: "string", example: "3017620422003" },
                    query: { type: "string", example: "Mi Kocok" },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "Combined burn & nutrition summary (includes degraded flag on partial fallback)" },
            "502": { description: "Both upstream services unavailable" },
          },
        },
      },
      "/api/v1/combined/safe-workout-guidance": {
        post: {
          tags: ["Combined"],
          summary: "Safety triage, doctor referral & workout preview",
          description:
            "Calls AmbatuFit (injury-check + professionals) and AmbatuMove /workouts/generate in parallel. Withholds workout preview if triage indicates stop/high risk, and degrades gracefully if AmbatuFit is down.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    complaint: { type: "string", example: "nyeri lutut ringan saat squat" },
                    symptom: { type: "string", description: "Alias for complaint" },
                    goal: { type: "string", example: "strength" },
                    workout_type: { type: "string", example: "strength" },
                    duration_minutes: { type: "integer", example: 30 },
                    experience_level: { type: "string", example: "beginner" },
                    environment: { type: "string", example: "gym" },
                    equipment_source: { type: "string", example: "assumed_common_gym" },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "Combined safety guidance, doctors, and optional workout preview" },
            "502": { description: "Both upstream services unavailable" },
          },
        },
      },
      "/api/v1/nutrition/products/barcode/{barcode}": {
        get: {
          tags: ["AmbatuNourish"],
          summary: "Lookup product nutrition by barcode (cached 5m)",
          parameters: [
            { name: "barcode", in: "path", required: true, schema: { type: "string" }, example: "3017620422003" },
          ],
          responses: {
            "200": { description: "Product nutrition" },
            "404": { description: "Product not found" },
          },
        },
      },
      "/api/v1/nutrition/products/generic-estimate": {
        post: {
          tags: ["AmbatuNourish"],
          summary: "Estimate nutrition from food name",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { type: "object", required: ["query"], properties: { query: { type: "string", example: "Mi Kocok" } } },
              },
            },
          },
          responses: {
            "200": { description: "Estimated nutrition" },
            "404": { description: "Food not recognized" },
          },
        },
      },
      "/api/v1/nutrition/assessment/product": {
        post: {
          tags: ["AmbatuNourish"],
          summary: "Assess product nutrition for a portion",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["barcode", "portion"],
                  properties: {
                    barcode: { type: "string", example: "3017620422003" },
                    portion: { type: "object", properties: { quantity: { type: "number", example: 30 }, unit: { type: "string", example: "g" } } },
                    preferences: { type: "array", items: { type: "object" } },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Portion assessment" } },
        },
      },
      "/api/v1/professionals": {
        get: {
          tags: ["AmbatuFit"],
          summary: "List medical professionals (cached 5m)",
          parameters: [
            { name: "specialty", in: "query", required: false, schema: { type: "string" }, example: "doctor" },
          ],
          responses: { "200": { description: "Professionals directory" } },
        },
      },
      "/api/v1/professionals/{id}/slots": {
        get: {
          tags: ["AmbatuFit"],
          summary: "Get available consultation slots",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" }, example: "pro-doc-001" },
          ],
          responses: { "200": { description: "Available slots" } },
        },
      },
      "/api/v1/bookings": {
        get: {
          tags: ["AmbatuFit"],
          summary: "List consultation bookings",
          responses: { "200": { description: "Bookings list" } },
        },
        post: {
          tags: ["AmbatuFit"],
          summary: "Create a consultation booking",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["complaint"],
                  properties: {
                    complaint: { type: "string", example: "nyeri lutut ringan setelah lari" },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Booking created" } },
        },
      },
      "/api/v1/health/recommendations/physical-activity": {
        get: {
          tags: ["AmbatuFit"],
          summary: "Get physical activity recommendations with safety gate",
          responses: { "200": { description: "Activity recommendations" } },
        },
      },
      "/api/v1/health/injury-check": {
        post: {
          tags: ["AmbatuFit"],
          summary: "Initial sports injury symptom triage",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["complaint"],
                  properties: {
                    complaint: { type: "string", example: "nyeri lutut ringan setelah lari" },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Triage result" } },
        },
      },
    },
  };
}

export function swaggerHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>AmbatuMove Integration API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({ url: '/openapi.json', dom_id: '#swagger-ui' });
  </script>
</body>
</html>`;
}
