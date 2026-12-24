# AI Provider Router - Ready Documentation

## Overview
A Node.js/Bun application that routes AI model requests to appropriate providers with failover capability, usable as a custom provider URL by OpenCode.

## Quick Start

### Run Without Build
```bash
cd /Users/ametsuramet/AMETORY/PRODUCT/amet-ai-router
bun index.ts
# or: bun run index.ts
```

### Run as Standalone Executable
```bash
# Build first (if not already built)
bun build --compile --outfile ai-router index.ts

# Then run the compiled binary
./ai-router
```

### Default Configuration
- **Port**: 3033 (changed from 3000 to avoid port conflicts)
- **Provider**: FreeLLMAPI with Claude models
- **Config file**: `config.json` in the same directory

## API Endpoints

### Health Check
```
GET http://localhost:3033/health
```
Returns: `{"status":"ok","port":3033,"providers":1}`

### List Models
```
GET http://localhost:3033/models
GET http://localhost:3033/v1/models
```
Returns available Claude models: haiku-4-5, sonnet-4-5, opus-4-5

### Chat Completions (POST)
```
POST http://localhost:3033/v1/chat/completions
```

**Model Detection Priority:**
1. Query parameter: `?model=claude-haiku-4-5`
2. Header: `x-model: claude-haiku-4-5`
3. JSON body: `model`, `model_name`, or `modelName` field

**Example Requests:**

Query param routing:
```bash
curl -s -X POST http://localhost:3033/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model": "claude-haiku-4-5", "messages": [{"role": "user", "content": "Hello"}]}'
```

Header routing:
```bash
curl -s -X POST http://localhost:3033/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "x-model: claude-sonnet-4-5" \
  -d '{"messages": [{"role": "user", "content": "Hello"}]}'
```

Body auto-detection:
```bash
curl -s -X POST http://localhost:3033/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model_name": "claude-opus-4-5", "messages": [{"role": "user", "content": "Hello"}]}'
```

## Failover Behavior
- Automatically tries providers in configuration order
- Triggers on HTTP non-2xx responses (4xx/5xx) AND network errors
- 30s timeout per upstream request
- Returns clean JSON error when all providers fail:
```json
{"error":"ALL_PROVIDERS_FAILED","message":"All providers failed for model \"gpt-4\". Last error: HTTP 404 Not Found..."}
```

## OpenCode Usage
Use as custom provider URL:
```
http://localhost:3033
```

OpenCode will route requests through this router to the appropriate AI provider based on model specification.

## Development

### Prerequisites
- Bun runtime (v1.5+ recommended)

### Project Structure
```
amet-ai-router/
├── index.ts          # Main application source
├── config.json       # Provider configurations
├── README.md         # Full documentation
├── READY.md          # This file
└── ai-router         # Compiled executable (generated)
```

### Without Build (`bun run index.ts`)
The app reads `config.json` from the same directory as the script using `import.meta.root`.

### Building to Executable
```bash
bun build --compile --outfile ai-router index.ts
```
Produces a standalone Mach-O 64-bit executable (~140MB) that runs without Bun installed.

### Port Configuration
Edit `config.json` to change the port:
```json
{
  "localPort": 3033,
  "providers": {
    "FreeLLMAPI": {
      "baseUrl": "https://api.freellmapi.com/v1",
      "apiKey": "your-api-key-here",
      "models": {
        "claude-haiku-4-5": "claude-3-haiku-20240307",
        "claude-sonnet-4-5": "claude-3-5-sonnet-20240620",
        "claude-opus-4-5": "claude-3-opus-20240229"
      }
    }
  }
}
```

## curl Samples Reference (README.md)
Full curl examples are documented in README.md including:
- Query param, header, and body model detection
- Unknown model failover behavior
- Config edit examples
- Verbose and pretty-print options

## Verification
All endpoints tested and confirmed working:
- ✅ `/health` - returns status JSON
- ✅ `/models` - lists available models  
- ✅ `/v1/models` - lists available models
- ✅ `POST /v1/chat/completions` - routes by model detection
- ✅ Failover on 403/404 errors
- ✅ Auto model detection from JSON body
- ✅ Startup log shows app name and port