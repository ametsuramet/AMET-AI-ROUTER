/**
 * AI Provider Router & Forwarder with Failover
 * 
 * A Bun-based application that routes AI model requests to the appropriate
 * provider based on configuration, with automatic failover to next provider
 * if the current one fails.
 * 
 * Features:
 * - Config-driven provider routing via config.json
 * - Model-based routing to determine which provider to use
 * - Automatic failover: if one provider fails, try the next one
 * - Forwarding requests to provider APIs with proper authentication
 * - Bun-compatible and buildable to standalone executable
 */

import { serve } from "bun";

// Load configuration from config.json
// Resolve path relative to the script/executable location
const configPath = new URL("./config.json", import.meta.url).pathname;
let configContent: any;
try {
  configContent = await Bun.file(import.meta.root + "/config.json").json();
} catch (e) {
  // Fallback: try relative to current working directory
  try {
    configContent = await Bun.file("config.json").json();
  } catch (e2) {
    configContent = {
      localPort: 3000,
      providers: []
    };
  }
}
const config = configContent || {
  localPort: 3000,
  providers: []
};

// Validate and set defaults
if (!config.localPort) config.localPort = 3000;

// Build a map of model -> list of providers (for failover)
// Normalize model names to lowercase for lookup
// Each model maps to an array of providers in preference order
const modelToProviders = new Map<string, Array<{ name: string; baseUrl: string; apiKey: string }>>();

(config.providers || []).forEach((provider: any, providerIndex: number) => {
  if (provider.models && Array.isArray(provider.models)) {
    provider.models.forEach((model: string) => {
      if (model) {
        const lowerModel = model.toLowerCase();
        if (!modelToProviders.has(lowerModel)) {
          modelToProviders.set(lowerModel, []);
        }
        modelToProviders.get(lowerModel)!.push({
          name: provider.name || "unknown",
          baseUrl: provider.baseUrl || "",
          apiKey: provider.apiKey || "",
          // Track which provider index this came from for failover ordering
          providerIndex
        });
      }
    });
  }
});

// Also maintain a global provider list for fallback when model is unknown
const allProviders = (config.providers || []).map((p: any, idx: number) => ({
  name: p.name || "unknown",
  baseUrl: p.baseUrl || "",
  apiKey: p.apiKey || "",
  providerIndex: idx
}));

// Models that are not listed in config.json are treated as *labels* rather than real
// model ids. When a client (e.g. OpenCode with "whatever") sends a model name that no
// provider handles, the router ignores it and falls back to its normal rotation across
// all providers. This lets users put an arbitrary key in their OpenCode config.
//
// Examples of such labels: "whatever", "amet-ai-router", "router", "default", ...
function isUnknownModel(model: string): boolean {
  if (!model) return false;
  return !modelToProviders.has(model.trim().toLowerCase());
}

const localPort: number = config.localPort;

serve({
  port: localPort,
  async fetch(request) {
    try {
      const url = new URL(request.url);

      // Health check endpoint
      if (url.pathname === "/health") {
        return new Response(
          JSON.stringify({ status: "ok", port: localPort, providers: allProviders.length }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      // Models listing endpoint (OpenAI-compatible /v1/models)
      // Useful for OpenCode to discover available models.
      if (url.pathname === "/models" || url.pathname === "/v1/models") {
        const list: Array<{ id: string; object: string; owned_by: string }> = [];
        const seen = new Set<string>();
        for (const [modelName, providers] of modelToProviders) {
          if (seen.has(modelName)) continue;
          seen.add(modelName);
          list.push({ id: modelName, object: "model", owned_by: providers[0]?.name || "router" });
        }
        return new Response(
          JSON.stringify({ object: "list", data: list }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      // Determine the model from the request.
      // Priority: query param ?model= -> header x-model -> JSON body field model/model_name/modelName.
      // The body is read once and cached so it can still be forwarded upstream.
      let model = "";

      // Check query parameter for model
      if (url.searchParams.has("model")) {
        model = url.searchParams.get("model") || "";
      }

      // Check for model in headers
      if (!model && request.headers.has("x-model")) {
        model = request.headers.get("x-model") || "";
      }

      // Read body once (cached) so we can both detect model and forward it upstream.
      let requestBody: BodyInit | null = null;
      let requestBodyText = "";

      if (!model) {
        try {
          requestBodyText = await request.text();
          requestBody = requestBodyText;

          if (requestBodyText) {
            try {
              const body = JSON.parse(requestBodyText);
              if (body && typeof body === "object") {
                model = body.model || body.model_name || body.modelName || "";
              }
            } catch {
              // Body is not JSON; model stays empty.
            }
          }
        } catch {
          // Body unreadable; continue without body.
        }
      }

      // Log the detected model (explicitly flag when nothing could be detected)
      if (model) {
        console.log(`🔍 Detected model: "${model}" from request ${request.method} ${url.pathname}`);
      } else {
        console.log(`🔍 Detected model: (none) from request ${request.method} ${url.pathname} — no ?model=, x-model header, or body.model field; routing without model hint`);
      }

      // A model that no provider handles is treated as a client-side label
      // (e.g. "whatever" from an OpenCode config). Ignore it and use normal rotation.
      const unknownModel = isUnknownModel(model);
      if (unknownModel) {
        console.log(`🔁 Model "${model}" is not handled by any provider — ignoring it and using normal rotation`);

        // Strip the unknown model from the JSON body so upstream providers
        // don't reject it with "model not found". They will auto-route instead.
        if (requestBodyText) {
          try {
            const parsed = JSON.parse(requestBodyText);
            if (parsed && typeof parsed === "object") {
              for (const key of ["model", "model_name", "modelName"]) {
                if (typeof parsed[key] === "string" && isUnknownModel(parsed[key])) {
                  delete parsed[key];
                }
              }
              requestBody = JSON.stringify(parsed);
            }
          } catch {
            // Not JSON — leave body untouched.
          }
        }
      }
      const effectiveModel = unknownModel ? "" : model;

      // Determine which providers to try for this model
      let providersToTry: Array<{ name: string; baseUrl: string; apiKey: string; providerIndex: number }>;

      if (effectiveModel) {
        // Use the ordered list of providers for this model
        providersToTry = modelToProviders.get(effectiveModel.toLowerCase())!;
        console.log(`📋 Model "${effectiveModel}" is configured, will try ${providersToTry.length} provider(s) in order`);
      } else {
        // No known model - try all providers in order (rotation)
        providersToTry = allProviders;
        console.log(
          model
            ? `📋 Rotating across all ${providersToTry.length} providers (model "${model}" ignored)`
            : `📋 No model hint given, will try all ${providersToTry.length} providers`
        );
      }

      // Try each provider in order until one succeeds
      let lastError: Error | null = null;
      let triedProviderNames: string[] = [];

      for (const provider of providersToTry) {
        triedProviderNames.push(provider.name);
        try {
          // Log which provider we're attempting
          console.log(`🎯 Trying provider: "${provider.name}" (base: ${provider.baseUrl.slice(0, 30)}...${effectiveModel ? "" : " [no model hint]"})`);

          // Build the upstream URL from the provider config.
          // Strip the leading /v1 prefix from the incoming path because baseUrl
          // already points at the provider's versioned API base (e.g. .../api/v1).
          const originalPath = url.pathname;
          const upstreamBase = provider.baseUrl.endsWith("/")
            ? provider.baseUrl.slice(0, -1)
            : provider.baseUrl;

          let forwardPath = originalPath;
          if (forwardPath === "/v1") {
            forwardPath = "/";
          } else if (forwardPath.startsWith("/v1/")) {
            forwardPath = forwardPath.slice(3); // keep leading slash: /v1/chat/completions -> /chat/completions
          }
          if (!forwardPath.startsWith("/")) forwardPath = "/" + forwardPath;

          const upstreamUrl = upstreamBase + forwardPath;

          // Create the upstream request (use cached body if we read it for model detection).
          // Forward headers but drop hop-by-hop / client-specific headers that can
          // make upstream CDNs reject the request (e.g. Host: localhost:3033 -> 403).
          const forwardHeaders = new Headers();
          const hopByHop = new Set([
            "host", "content-length", "connection", "transfer-encoding",
            "keep-alive", "upgrade", "te", "trailer", "proxy-authorization",
            "proxy-connection", "accept-encoding"
          ]);
          request.headers.forEach((value, key) => {
            if (!hopByHop.has(key.toLowerCase())) {
              forwardHeaders.set(key, value);
            }
          });

          // Some providers/CDNs block unknown clients; use a stable UA.
          if (!forwardHeaders.has("user-agent")) {
            forwardHeaders.set("User-Agent", "curl/8.7.1");
          }
          if (!forwardHeaders.has("accept")) {
            forwardHeaders.set("Accept", "application/json");
          }

          const upstreamRequest = new Request(upstreamUrl, {
            method: request.method,
            headers: forwardHeaders,
            body: requestBody ?? request.body,
            redirect: "follow"
          });

          // Add authorization header if we have an API key
          if (provider.apiKey) {
            upstreamRequest.headers.set("Authorization", `Bearer ${provider.apiKey}`);
            console.log(`   Added auth header for ${provider.name}`);
          }

          // Set content-type if body exists and not already set
          if (upstreamRequest.body && !upstreamRequest.headers.has("Content-Type")) {
            upstreamRequest.headers.set("Content-Type", "application/json");
          }

          // Make the upstream request with timeout
          const AbortController = globalThis.AbortController;
          const ac = new AbortController();
          let timedOut = false;
          const timeoutId = setTimeout(() => {
            timedOut = true;
            ac.abort();
          }, 30000); // 30s timeout

          let upstreamResponse: Response;
          try {
            upstreamResponse = await fetch(upstreamRequest, {
              signal: ac.signal
            });
          } catch (fetchError) {
            // Make timeout failures self-explanatory instead of a bare "aborted".
            if (timedOut) {
              const e = new Error("Upstream request timed out after 30s");
              e.name = "TimeoutError";
              throw e;
            }
            throw fetchError;
          } finally {
            clearTimeout(timeoutId);
          }

          // Treat non-2xx provider responses as a failure so failover kicks in.
          // 401/403/429/5xx usually mean this provider can't serve us right now,
          // so we rotate to the next configured provider/model.
          if (upstreamResponse.status < 200 || upstreamResponse.status >= 300) {
            const errBody = await upstreamResponse.text().catch(() => "");
            lastError = new Error(
              `HTTP ${upstreamResponse.status} ${upstreamResponse.statusText}` +
                (errBody ? ` - ${errBody.slice(0, 200)}` : "")
            );
            console.log(`⚠️ Provider "${provider.name}" returned status ${upstreamResponse.status} for model ${effectiveModel ? `"${effectiveModel}"` : "(none)"}`);
            console.log(`   Body: ${errBody.slice(0, 200)}`);
            continue; // try next provider
          }

          // Build response headers (exclude hop-by-hop headers)
          const responseHeaders = new Headers();
          upstreamResponse.headers.forEach((value, key) => {
            const lowerKey = key.toLowerCase();
            if (!["transfer-encoding", "content-length", "content-transfer-encoding", "te", "trailer", "host"].includes(lowerKey)) {
              responseHeaders.set(key, value);
            }
          });

          // Return the successful response to the client
          console.log(`✅ Provider "${provider.name}" succeeded for model ${effectiveModel ? `"${effectiveModel}"` : "(none)"} (status ${upstreamResponse.status})`);
          return new Response(upstreamResponse.body, {
            status: upstreamResponse.status,
            statusText: upstreamResponse.statusText,
            headers: responseHeaders
          });

        } catch (error) {
          // This provider failed, log and try next
          lastError = error instanceof Error ? error : new Error(String(error));
          const errMsg = lastError.name === "AbortError" || /aborted/i.test(lastError.message)
            ? `${lastError.message} (request aborted — check upstream availability or our 30s timeout)`
            : lastError.message;
          console.log(`⚠️ Provider "${provider.name}" failed for model ${effectiveModel ? `"${effectiveModel}"` : "(none)"}`);
          console.log(`   Error: ${errMsg}`);
          // Continue to next provider
        }
      }

      // All providers failed
      console.log(`❌ All ${triedProviderNames.length} providers failed for model ${effectiveModel ? `"${effectiveModel}"` : "(none)"}`);

      return new Response(
        JSON.stringify({
          error: "ALL_PROVIDERS_FAILED",
          message: `All providers failed for model ${effectiveModel ? `"${effectiveModel}"` : "(none)"}. ` +
            (effectiveModel ? "" : `No model was detected in the request — pass "model" in the JSON body, an x-model header, or a ?model= query param. `) +
            `Last error: ${lastError?.message || "unknown error"}`,
          triedProviders: triedProviderNames
        }),
        {
          status: 502, // Bad Gateway - all upstream providers failed
          headers: { "Content-Type": "application/json" }
        }
      );

    } catch (error) {
      console.error("Error processing request:", error);
      return new Response(
        JSON.stringify({
          error: "INTERNAL_ERROR",
          message: error.message
        }),
        {
          status: 500,
          headers: { "Content-Type": "application/json" }
        }
      );
    }
  }
}, (server) => {
  console.log(`🚀 AI Provider Router running at http://localhost:${localPort}`);
  console.log(`📡 Available providers with models:`);

  // Display providers and their models
  const displayedModels = new Set<string>();
  (config.providers || []).forEach((provider: any) => {
    console.log(`  - ${provider.name || "unnamed"}:`);
    if (provider.models && Array.isArray(provider.models)) {
      provider.models.forEach((model: string) => {
        const key = model.toLowerCase();
        if (!displayedModels.has(key)) {
          displayedModels.add(key);
          console.log(`    * ${model}`);
        }
      });
    }
  });

  console.log(`\n🌐 Local URL: http://localhost:${localPort}`);
  console.log(`🔧 Use this as your custom provider URL in OpenCode/`);
  console.log(`⚡ Automatic failover: if one provider fails, the next will be tried`);
  console.log(`⚡ Press Ctrl+C to stop\n`);
});

export { config };