# AmbatuMove

AmbatuMove adalah platform Health & Wellbeing untuk tugas besar TST dan PWAM. Sistem ini terdiri dari:
1. **Core Microservice (`backend/`)** — Go + SQLite di belakang Nginx pada STB ARM64 (dengan backup failover VM AMD64).
2. **Integration Service (`integration/`)** — Cloudflare Worker di luar STB (`https://integration.nizreal.my.id`) untuk orkestrasi lintas kelompok dengan **AmbatuFit** dan **AmbatuNourish**.
3. **Aplikasi Mobile (`mobile/`)** — Expo / React Native (Android & Web).

## Tautan Layanan & Dokumentasi

- **Core API:** https://nizdri.stei.fun/api/v1
- **Core Swagger UI:** https://nizdri.stei.fun/docs
- **Core OpenAPI:** [JSON](docs/openapi.json) | [YAML](docs/openapi.yaml) | [Live](https://nizdri.stei.fun/openapi.json)
- **Integration Service:** https://integration.nizreal.my.id
- **Integration Swagger UI:** https://integration.nizreal.my.id/docs
- **Integration Guide (Mobile):** [integration.md](integration.md)
- **Operasional & Deployment Commands:** [commands.md](commands.md)
- **Release:** [v0.1.17](https://github.com/Nizreal/AmbatuMove/releases/tag/v0.1.17)

---

## Aplikasi Mobile (`mobile/`)

```sh
cd mobile
npm ci
npm start
```

- Pindai QR dengan Expo Go, jalankan `npm run android` untuk emulator Android, atau `npx expo start --web --port 18082` untuk preview web.
- **Akun Demo:** Anda dapat mendaftar langsung di halaman login, atau memakai akun demo hasil `amctl seed-demo` (`demo@ambatumove.id` / `DemoPass123!`).
- **Fitur Utama:**
  - Workout generator & **Weekly Planner** (gym inventory / `assumed_common_gym`, home equipment preset, outdoor cardio).
  - **83 latihan** berbahasa Indonesia lengkap dengan gambar lokal di `mobile/assets/exercises/` dan **13 gym di Bandung** dengan ulasan & favorit.
  - Pencatatan latihan manual/otomatis, riwayat, tren mingguan, **workout streak**, dan saran progresi.
  - **AI Exercise Coach** (`/api/v1/coach/chat`) dengan penyaringan keamanan Bahasa Indonesia & Inggris sebelum meneruskan ke Gemini (memerlukan persetujuan pemrosesan eksternal).
  - Integrasi mitra melalui `https://integration.nizreal.my.id`: pencarian nutrisi/barcode (**AmbatuNourish**) dan direktori profesional + cek cedera (**AmbatuFit**).
- Token sesi pada Android disimpan dengan `SecureStore`. Nilai kalori merupakan estimasi berbasis MET dan bukan pengukuran medis.

---

## Arsitektur & Deployment

```text
Mobile App / Partner Client
   |---> Core API (HTTPS) ---------> Cloudflare Tunnel ---> Nginx (:18081 -> :8080) ---> Go Core ---> SQLite (/data/ambatumove.sqlite)
   |                                 [Primary: STB ARM64 | Backup Failover: VM AMD64 via deploy/watchdog-failover.sh]
   |
   +---> Integration API (HTTPS) --> Cloudflare Worker (https://integration.nizreal.my.id, di luar STB)
                                       |--> AmbatuMove Core (https://nizdri.stei.fun/api/v1)
                                       |--> AmbatuFit (X-API-Key secret)
                                       +--> AmbatuNourish (X-API-Key secret)
```

### Batas Resource Container (`deploy/compose.yaml`)

| Container | Batas CPU | Batas RAM | Catatan |
|---|---:|---:|---|
| `core-service` (Go + SQLite) | `0.75` | `384 MiB` | `GOMEMLIMIT=256MiB`, `GOMAXPROCS=1` |
| `gateway` (Nginx Alpine) | `0.25` | `64 MiB` | Reverse proxy + rate limit global |

- **Primary STB (ARM64):** Data di `/mnt/storage/ambatumove`, deployment & config di `/mnt/storage/ambatumove-deployment`.
- **Backup VM (AMD64):** Didukung otomatis oleh `release.yml` (`linux-arm64` + `linux-amd64`), `AMBATUMOVE_ALLOW_LOCAL_STORAGE=1`, dan `deploy/watchdog-failover.sh` (~15–20 detik failover ke `cloudflared` VM saat STB tidak merespons).

---

## Fitur Backend & Akses API

### Core Microservice (`/api/v1`)
- **Workout & Weekly Planner:** Urutan latihan berbasis prinsip NSCA (compound → unilateral → isolation/core), bias kualitas latihan S/A-tier, auto-infer `space` dari `environment`, `assumed_common_gym`, `replace_workout_id`, dan `/weekly-plans/*`.
- **Tracking & Analytics:** Log manual idempoten (`POST /workout-logs/manual`), koreksi berversi (`PATCH /workout-logs/{log_id}`), tren mingguan + streak (`GET /stats/trends`), dan rekomendasi progresi (`GET /me/progression`).
- **Autentikasi & Otorisasi:**
  - **User JWT (`Authorization: Bearer <token>`):** Wajib untuk data privat (`/me`, `/workouts`, `/weekly-plans`, `/workout-logs`, `/coach/chat`).
  - **Admin JWT (`role=admin`):** Moderasi pengajuan & ulasan gym (`/admin/*`).
  - **Partner API Key (`X-API-Key`):** Khusus layanan mitra dengan pembatasan scope (`catalog:read`, `gyms:read`, `calories:estimate`, `planner:preview`), dapat dibuat, dirotasi, dan dicabut via `amctl keys`.

| Scope | Endpoint yang Diizinkan |
|---|---|
| `catalog:read` | Latihan, peralatan, kelompok otot, kategori |
| `gyms:read` | Direktori gym, peralatan, fasilitas |
| `calories:estimate` | Estimasi & rekomendasi kalori MET |
| `planner:preview` | Pratinjau workout/program, alternatif latihan |

### Integration Service (`https://integration.nizreal.my.id`)
Berjalan di Cloudflare Workers (di luar STB) dengan encrypted Secrets untuk API key mitra, timeout 10 detik, edge cache 5 menit untuk katalog/barcode, dan fallback terstruktur saat mitra gangguan:
- `GET /health`, `GET /docs`, `GET /openapi.json`
- **AmbatuFit Proxy:** `/api/v1/professionals`, `/api/v1/professionals/:id/slots`, `/api/v1/health/recommendations/physical-activity`, `/api/v1/health/injury-check`
- **AmbatuNourish Proxy:** `/api/v1/nutrition/products/barcode/:barcode`, `/api/v1/nutrition/products/generic-estimate`, `/api/v1/nutrition/assessment/product`
- **Combined Orchestration:**
  - `POST /api/v1/combined/post-workout-nutrition` (AmbatuMove MET calories + AmbatuNourish nutrition estimate)
  - `POST /api/v1/combined/safe-workout-guidance` (AmbatuFit injury triage + doctor referral + AmbatuMove workout preview)

---

## Data Referensi & Operasional

- **Data Referensi:** **83 latihan** (berbahasa Indonesia), **13 gym di Bandung**, peralatan, fasilitas, kelompok otot, dan profil MET (`backend/data/`).
- **CI/CD:** `.github/workflows/ci.yml` (test otomatis Go, Mobile, Worker) dan `.github/workflows/release.yml` (rilis binary `linux-arm64` dan `linux-amd64` saat push tag `v*.*.*`).
- **Helper CLI:**
  - Windows: `scripts/am.ps1` (`demo`, `test`, `web`, `backend`, `release`, `worker-deploy`, `smoke`)
  - STB / VM: `scripts/am.sh` / `amctl` (`status`, `demo`, `deploy`, `rollback`, `seed`, `seed-demo`, `wipe-users`, `backup`, `keys`, `logs`)
- Lihat [commands.md](commands.md) untuk daftar lengkap perintah operasional.
