# AI Provider Router & Forwarder

Aplikasi berbasis Bun yang berfungsi sebagai API forwarder dan router untuk multiple AI provider model. Routing request ke provider yang sesuai berdasarkan konfigurasi model, dengan dukungan **automatic failover** jika provider gagal.

## Fitur

- Config-driven provider routing via `config.json`
- Model-based routing (deteksi model dari query param, header `x-model`, atau JSON body)
- Automatic failover: coba provider berikutnya jika provider saat ini gagal (network error atau HTTP non-2xx)
- Forwarding request ke provider API dengan autentikasi yang benar
- Timeout 30 detik per upstream request
- Respons JSON bersih (bukan raw HTML upstream) saat semua provider gagal
- Console log: model terdeteksi, provider yang dicoba, status HTTP, sukses/gagal per provider
- Endpoint `GET /health`, `GET /models`, `GET /v1/models`
- Dapat dijalankan langsung dengan Bun (tanpa build) atau sebagai standalone executable

## File Struktur

```
amet-ai-router/
├── index.ts          # Source code utama (TypeScript)
├── config.json       # Konfigurasi provider & model (TIDAK di-commit, berisi API key)
├── config.json.sample # Template konfigurasi — copy jadi config.json
├── .gitignore        # Mengabaikan config.json & build output
├── ai-router         # Standalone executable (build hasil)
├── README.md         # Petunjuk penggunaan (file ini)
└── READY.md          # Dokumentasi rilis
```

## Instalasi Bun

Pastikan Bun sudah terinstall di sistem kamu:

```bash
curl -fsSL https://bun.sh/install | bash
```

Verifikasi:

```bash
bun --version
```

## Setup Konfigurasi (wajib, sekali saja)

`config.json` **tidak di-commit** ke repo karena berisi API key. Setelah clone, copy dari template:

```bash
cp config.json.sample config.json
```

Lalu isi `apiKey` tiap provider di `config.json` dengan key asli kamu. Lihat [bagian Konfigurasi](#konfigurasi-configjson) untuk penjelasan tiap field.

> ℹ️ `config.json` sudah masuk `.gitignore`, jadi aman diisi API key dan tidak akan ikut ter-commit.

## Cara Menjalankan

### 1. Tanpa Build (langsung dari source)

```bash
cd /Users/ametsuramet/AMETORY/PRODUCT/amet-ai-router
bun run index.ts
```

atau lebih singkat:

```bash
bun index.ts
```

Aplikasi akan listening di `http://localhost:3033` dan membaca `config.json` dari direktori yang sama.

### 2. Sebagai Standalone Executable

Jika sudah ada executable `ai-router` yang di-build:

```bash
./ai-router
```

### 3. Build Executable (opsional)

```bash
bun build --compile --outfile ai-router index.ts
```

## Konfigurasi (`config.json`)

Edit file `config.json` untuk menambah/menghapus provider dan model.

**Jika `config.json` belum ada** (baru clone repo), copy dulu dari template:

```bash
cp config.json.sample config.json
```

Isi `config.json.sample`:

```json
{
  "localPort": 3033,
  "providers": [
    {
      "name": "FreeLLMAPI",
      "baseUrl": "http://localhost:3001/v1",
      "models": ["claude-haiku-4-5", "claude-sonnet-4-5", "claude-opus-4-5"],
      "apiKey": "your-freellmapi-key-here"
    },
    {
      "name": "OPEN AGENTIC FREE",
      "baseUrl": "https://openagentic.id/api/v1",
      "models": ["deepseek-v4.1-flash-free"],
      "apiKey": "your-openagentic-key-here"
    },
    {
      "name": "GEMINI AI STUDIO",
      "baseUrl": "https://generativelanguage.googleapis.com/v1beta/openai",
      "models": ["gemma-4-31b-it", "gemini-2.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash-lite"],
      "apiKey": "your-gemini-key-here"
    }
  ]
}
```

Ganti semua `your-...-key-here` dengan API key asli.

| Field | Keterangan |
|-------|------------|
| `localPort` | Port router (default: 3033) |
| `providers.name` | Nama provider (tampilan log) |
| `providers.baseUrl` | Base URL API provider |
| `providers.models` | Daftar model yang ditangani provider |
| `providers.apiKey` | API key untuk autentikasi (kosongkan untuk testing) |

> 🔒 **`config.json` tidak di-commit.** File ini ada di `.gitignore` karena berisi API key. Yang di-commit hanya `config.json.sample` (berisi placeholder). Jangan pernah commit `config.json` berisi key asli.

## Endpoint

| Endpoint | Method | Keterangan |
|----------|--------|------------|
| `/health` | GET | Cek status router |
| `/models` | GET | Daftar model yang tersedia |
| `/v1/models` | GET | Daftar model (OpenAI-compatible) |
| `/v1/chat/completions?model=X` | POST | Forward chat completion ke provider. Parameter `?model=X` opsional — jika tidak ada, model diambil otomatis dari field `model` di JSON body. |

## Contoh Penggunaan

### Health check

```bash
curl http://localhost:3033/health
```

### Lihat daftar model

```bash
curl http://localhost:3033/models
```

### Chat completion dengan model tertentu (via query param)

```bash
curl -s "http://localhost:3033/v1/chat/completions?model=gpt-4" \
  -X POST \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"Hello"}]}'
```

### Chat completion tanpa parameter `?model=` (model diambil otomatis dari JSON body)

```bash
curl -s "http://localhost:3033/v1/chat/completions" \
  -X POST \
  -H "Content-Type: application/json" \
  -d '{"model":"gpt-4","messages":[{"role":"user","content":"Hello"}]}'
```

Field yang dideteksi otomatis dari body: `model`, `model_name`, atau `modelName`.

### Chat completion dengan model melalui header `x-model`

```bash
curl -s "http://localhost:3033/v1/chat/completions" \
  -X POST \
  -H "Content-Type: application/json" \
  -H "x-model: gpt-4o" \
  -d '{"messages":[{"role":"user","content":"Hello"}]}'
```

### Lihat response lengkap dengan status code (verbose)

```bash
curl -i -s "http://localhost:3033/health"
```

### Pretty-print JSON response

```bash
curl -s "http://localhost:3033/models" | python3 -m json.tool
```

atau dengan `jq`:

```bash
curl -s "http://localhost:3033/models" | jq .
```

### Chat completion dengan model unknown (trigger failover ke semua provider)

```bash
curl -s "http://localhost:3033/v1/chat/completions" \
  -X POST \
  -H "Content-Type: application/json" \
  -d '{"model":"unknown-model","messages":[{"role":"user","content":"Hello"}]}'
```

Router akan mencoba semua provider secara berurutan sampai ada yang sukses atau semua gagal.

### Failover log contoh

```bash
curl -s "http://localhost:3033/v1/chat/completions" \
  -X POST \
  -H "Content-Type: application/json" \
  -d '{"model":"nonexistent-model","messages":[{"role":"user","content":"Hello"}]}'
```

Ketika failover terjadi, console akan menampilkan:

```
🚀 AI Provider Router running at http://localhost:3033
🔍 Detected model: "nonexistent-model" from request POST /v1/chat/completions
📋 Model "nonexistent-model" not found in any provider configuration
📋 Will try all 2 providers in order for failover
🎯 Trying provider: "openai" (base: https://api.openai.com/v1)
❌ Provider "openai" failed for model "nonexistent-model" (HTTP status 404)
   Error body: {"error":{"code":"model_not_found","message":"The model 'nonexistent-model' does not exist..."}}
🎯 Trying provider: "anthropic" (base: https://api.anthropic.com/v1)
❌ Provider "anthropic" failed for model "nonexistent-model" (HTTP status 404)
   Error body: {"error":{"code":"model_not_found","message":"No matching model found..."}}
⚠️ All providers failed - returning error response to client
```

### Mengubah konfigurasi model di `config.json`

Edit file `config.json`:

```bash
nano config.json
```

Contoh konfigurasi untuk menambahkan model baru:

```json
{
  "localPort": 3033,
  "providers": [
    {
      "name": "openai",
      "baseUrl": "https://api.openai.com/v1",
      "models": [
        "gpt-4",
        "gpt-4o",
        "gpt-4o-mini",
        "gpt-3.5-turbo",
        "gpt-4.5",
        "o1-preview"
      ],
      "apiKey": "sk-your-openai-api-key-here"
    },
    {
      "name": "anthropic",
      "baseUrl": "https://api.anthropic.com/v1",
      "models": [
        "claude-3-opus-20240229",
        "claude-3-sonnet-20240229",
        "claude-3-haiku-20240307",
        "claude-3.5-sonnet"
      ],
      "apiKey": "sk-your-anthropic-api-key-here"
    },
    {
      "name": "mistral",
      "baseUrl": "https://api.mistral.ai/v1",
      "models": [
        "mistral-large-latest",
        "mistral-medium",
        "mistral-small"
      ],
      "apiKey": "your-mistral-api-key"
    }
  ]
}
```

### Tambah provider baru

1. Copy provider yang sudah ada
2. Ubah field `name`, `baseUrl`, `models`, dan `apiKey`
3. Restart aplikasi

### Testing failover secara manual

```bash
# Test dengan provider yang salah (simulasi fail)
curl -s -X POST "http://localhost:3033/v1/chat/completions" \
  -H "Content-Type: application/json" \
  -d '{"model":"gpt-4","messages":[{"role":"user","content":"Test"}]}"

# Atau test dengan model yang tidak ada untuk trigger failover
curl -s -X POST "http://localhost:3033/v1/chat/completions" \
  -H "Content-Type: application/json" \
  -d '{"model":"fake-model-123","messages":[{"role":"user","content":"Test"}]}"
```

```bash
curl -s "http://localhost:3033/v1/chat/completions?model=unknown-model" \
  -X POST \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"Hello"}]}'
```

## Penggunaan di OpenCode

Router ini kompatibel dengan API OpenAI (`/v1/chat/completions`, `/v1/models`), jadi bisa didaftarkan sebagai **custom provider** di OpenCode.

### 1. Pastikan router berjalan

```bash
cd /Users/ametsuramet/AMETORY/PRODUCT/amet-ai-router
bun run index.ts
# → 🚀 AI Provider Router running at http://localhost:3033
```

Cek cepat:

```bash
curl http://localhost:3033/health
# {"status":"ok","port":3033,"providers":3}
```

### 2. Tambahkan ke config OpenCode (`opencode.json`)

Edit file config OpenCode (lokasi umum: `~/.config/opencode/opencode.json` atau `opencode.json` di root project):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "amet-router": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "AMET AI Router",
      "options": {
        "baseURL": "http://localhost:3033/v1",
        "apiKey": "not-needed"
      },
      "models": {
        "claude-haiku-4-5": {
          "name": "Claude Haiku 4.5 (Router)"
        },
        "claude-sonnet-4-5": {
          "name": "Claude Sonnet 4.5 (Router)"
        },
        "claude-opus-4-5": {
          "name": "Claude Opus 4.5 (Router)"
        },
        "deepseek-v4.1-flash-free": {
          "name": "DeepSeek 4.1 Flash (Free)"
        },
        "gemma-4-31b-it": {
          "name": "Gemma 4 31B IT"
        }
      }
    }
  }
}
```

**Catatan penting:**

| Field | Nilai | Keterangan |
|-------|-------|------------|
| `provider.<id>` | `amet-router` | Provider ID, dipakai sebagai prefix model: `amet-router/claude-haiku-4-5` |
| `npm` | `@ai-sdk/openai-compatible` | **WAJIB ADA.** Tanpa ini OpenCode error `Unsupported package for amet-router/<model>` |
| `options.baseURL` | `http://localhost:3033/v1` | **Wajib ada `/v1` di akhir** — OpenCode akan memanggil `.../v1/chat/completions` |
| `options.apiKey` | `not-needed` | Router tidak memvalidasi API key dari client; isian apa pun boleh (string harus ada) |
| `models` | map model | Key di sini = ID model yang dikirim ke router. Harus sama dengan nama model di `config.json` router |

> ⚠️ **Model key harus sama persis dengan `config.json` router.** OpenCode mengirim body `{"model": "<key>"}` ke router. Kalau key-nya `claude-haiku-4-5`, router akan menemukan provider `FreeLLMAPI` lewat `modelToProviders`.

> 🚨 **Jangan pakai field `settings` atau `package`.** Format yang benar adalah `options` + `npm`. `settings`/`package` adalah nama field yang salah dan menyebabkan error:
> - `Unsupported package for amet-router/<model>` → `npm` tidak ada / salah
> - provider tidak terbaca → `settings` dipakai alih-alih `options`

### 3. Pilih model di OpenCode

Setelah config tersimpan, jalankan:

```text
/models
```

Pilih salah satu model dari provider `amet-router`, misalnya `amet-router/claude-haiku-4-5`.

Atau set default di config:

```jsonc
{
  "model": "amet-router/claude-haiku-4-5"
}
```

### Alternatif: satu model label untuk semua (auto-rotasi)

Kalau kamu tidak mau menulis semua model, cukup satu model **label** — namanya bebas:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "amet-router": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "AMET AI ROUTER",
      "options": {
        "baseURL": "http://localhost:3033/v1",
        "apiKey": "not-needed"
      },
      "models": {
        "whatever": { "name": "AMET AI ROUTER" }
      }
    }
  }
}
```

Nama `whatever` (atau apa pun) **tidak ada di `config.json` router** → router menganggapnya
label → menghapus field `model` dari body → memakai **rotasi normal** ke semua provider
sesuai urutan `config.json` sampai ada yang berhasil. Lihat
[Model tidak terdaftar](#model-tidak-terdaftar-di-configjson-mis-whatever) untuk detailnya.

> 💡 Cocok kalau kamu ingin "satu model" di OpenCode yang otomatis memilih provider mana pun yang tersedia — tanpa perlu tahu nama model asli.

### 4. Model harus dideklarasikan manual di `models`

> 🚨 **OpenCode tidak punya field `discovery`.** Kalau kamu menulis provider tanpa blok `models` (atau hanya mengandalkan field `discovery`), OpenCode **tidak bisa membaca model apa pun** — model jadi tidak muncul di `/models`.

Daftar model harus ditulis eksplisit. Cara cepat membuatnya: ambil dari endpoint `/v1/models` router.

```bash
curl -s http://localhost:3033/v1/models
```

```json
{
  "object": "list",
  "data": [
    { "id": "claude-haiku-4-5", "object": "model", "owned_by": "FreeLLMAPI" },
    { "id": "claude-sonnet-4-5", "object": "model", "owned_by": "FreeLLMAPI" },
    { "id": "claude-opus-4-5", "object": "model", "owned_by": "FreeLLMAPI" },
    { "id": "deepseek-v4.1-flash-free", "object": "model", "owned_by": "OPEN AGENTIC FREE" },
    { "id": "gemma-4-31b-it", "object": "model", "owned_by": "GEMINI AI STUDIO" },
    { "id": "gemini-2.5-flash-lite", "object": "model", "owned_by": "GEMINI AI STUDIO" },
    { "id": "gemini-3.1-flash-lite", "object": "model", "owned_by": "GEMINI AI STUDIO" },
    { "id": "gemini-3.5-flash-lite", "object": "model", "owned_by": "GEMINI AI STUDIO" }
  ]
}
```

Lalu salin semua `id` itu ke blok `models`:

```jsonc
{
  "provider": {
    "amet-router": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "AMET AI Router",
      "options": {
        "baseURL": "http://localhost:3033/v1",
        "apiKey": "not-needed"
      },
      "models": {
        "claude-haiku-4-5": { "name": "Claude Haiku 4.5 (Router)" },
        "claude-sonnet-4-5": { "name": "Claude Sonnet 4.5 (Router)" },
        "claude-opus-4-5": { "name": "Claude Opus 4.5 (Router)" },
        "deepseek-v4.1-flash-free": { "name": "DeepSeek 4.1 Flash (Free)" },
        "gemma-4-31b-it": { "name": "Gemma 4 31B IT" },
        "gemini-2.5-flash-lite": { "name": "Gemini 2.5 Flash Lite" },
        "gemini-3.1-flash-lite": { "name": "Gemini 3.1 Flash Lite" },
        "gemini-3.5-flash-lite": { "name": "Gemini 3.5 Flash Lite" }
      }
    }
  }
}
```

Kalau menambah model baru di `config.json` router, tambahkan juga entri model itu di `models` OpenCode lalu restart OpenCode.

### 5. Verifikasi

Setelah setup, request dari OpenCode akan terlihat di log router:

```
🔍 Detected model: "claude-haiku-4-5" from request POST /v1/chat/completions
📋 Model "claude-haiku-4-5" is configured, will try 1 provider(s) in order
🎯 Trying provider: "FreeLLMAPI" (base: http://localhost:3001/v1...)
✅ Provider "FreeLLMAPI" succeeded for model "claude-haiku-4-5" (status 200)
```

Jika log muncul seperti ini, berarti OpenCode berhasil terhubung ke router. ✅

### Troubleshooting

| Gejala | Penyebab & solusi |
|--------|-------------------|
| `Detected model: (none)` di log | OpenCode tidak mengirim field `model`. Pastikan model dipilih di `/models` dan key di `models` config sama dengan `config.json` router |
| **Model tidak terbaca / kosong di OpenCode** | Blok `models` tidak ada atau kosong. Field `discovery` **tidak dikenal** OpenCode — deklarasikan model manual (lihat langkah 4) |
| Ingin nama model bebas di OpenCode (mis. `whatever`) | Tulis saja di `models` OpenCode. Karena tidak ada di `config.json` router, nama itu diabaikan dan router memakai rotasi normal |
| `Unsupported package for <provider>/<model>` | Field `npm` tidak ada. Tambahkan `"npm": "@ai-sdk/openai-compatible"` |
| `Failed to fetch` / connection refused | Router belum jalan. Jalankan `bun run index.ts` di folder `amet-ai-router` |
| 502 `ALL_PROVIDERS_FAILED` | Provider upstream gagal/timeout. Cek log router untuk nama provider & error-nya |
| Model tidak muncul di `/models` OpenCode | Pastikan `baseURL` berakhiran `/v1` dan `models` sudah diisi, lalu restart OpenCode |

### Model tidak terdaftar di `config.json` (mis. `whatever`)

Router ini **tidak memvalidasi nama model**. Kalau nama model yang dikirim tidak ada di
daftar model provider mana pun di `config.json`, router menganggapnya sekadar **label
dari client** — bukan nama model AI sungguhan.

```
model TIDAK ada di config.json
        │
        ▼
  abaikan model  →  hapus field "model" dari body
        │
        ▼
  rotasi normal: coba SEMUA provider berurutan
        │
        ├── ada provider yang menerima → 200 ✅
        └── semua menolak             → 502 ALL_PROVIDERS_FAILED ❌
```

Contoh:

```bash
curl -X POST http://localhost:3033/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"whatever","messages":[{"role":"user","content":"hi"}]}'
```

Log router:

```
🔍 Detected model: "whatever" from request POST /v1/chat/completions
🔁 Model "whatever" is not handled by any provider — ignoring it and using normal rotation
📋 Rotating across all 3 providers (model "whatever" ignored)
🎯 Trying provider: "FreeLLMAPI" (base: http://localhost:3001/v1... [no model hint])
✅ Provider "FreeLLMAPI" succeeded for model (none) (status 200)
```

**Body yang dikirim ke upstream** (field `model` sudah dihapus):

```json
{ "messages": [ { "role": "user", "content": "hi" } ] }
```

Hasilnya: provider upstream auto-routing → **200 OK** ✅

> 💡 Inilah yang membuat kamu bisa menulis **nama model apa saja** di config OpenCode
> (mis. `whatever`) dan router tetap jalan — ia memakai rotasi normal ke semua provider.

#### Ringkasan perilaku routing

| Skenario | Provider yang dicoba | Body dikirim | Hasil |
|----------|----------------------|--------------|-------|
| Model **terdaftar** di `config.json` | Hanya provider yang punya model itu, urut sesuai config | `model` dikirim apa adanya | 200 / 502 setelah failover |
| Model **tidak terdaftar** (mis. `whatever`) | **Semua provider** — rotasi normal | `model` dihapus | 200 kalau ada yang menerima, selain itu 502 |
| `model` **kosong** (`Detected model: (none)`) | Semua provider | (tidak ada field model) | 200 kalau ada yang menerima, selain itu 502 |

> ⚠️ **Konsekuensi:** kalau kamu mengirim nama model yang *tidak* terdaftar di
> `config.json` tapi sebenarnya valid di provider upstream, router tetap mengabaikannya
> dan memakai rotasi — bukan mengirim nama itu. Untuk memakai model tertentu secara
> spesifik, **daftarkan dulu di `config.json`**.

#### Menambah model baru

Daftarkan di `config.json` (pada provider yang tepat) lalu tambahkan juga entrinya di
blok `models` OpenCode:

```json
{
  "name": "FreeLLMAPI",
  "baseUrl": "http://localhost:3001/v1",
  "models": ["claude-haiku-4-5", "nama-model-baru"],
  "apiKey": "sk-..."
}
```

## Log Console

Saat berjalan, router akan mencetak log seperti:

```
🚀 AI Provider Router running at http://localhost:3033
🔍 Detected model: "gpt-4" from request POST /v1/chat/completions
📋 Model "gpt-4" is configured, will try 1 provider(s) in order
🎯 Trying provider: "openai" (base: https://api.openai.com/v1...)
✅ Provider "openai" succeeded for model "gpt-4" (status 200)
```

## Menghentikan Aplikasi

Tekan `Ctrl+C` untuk menghentikan router.

## Catatan

- Semua `apiKey` dalam `config.json` masih kosong (testing only). Isi dengan API key asli untuk panggilan ke provider nyata.
- Router membaca `config.json` dari direktori yang sama dengan executable/source.
- Default port: `3033`.