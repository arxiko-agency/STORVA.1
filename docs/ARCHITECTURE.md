# STORVA — Part 1: Foundation & Project Architecture

## 1. Architectural Overview

STORVA is architected as a decoupled **MEAN stack** monorepo with strict TypeScript across both client and server:

1. **Presentation Layer (`frontend/`)**:
   - **Angular** standalone components with strict TypeScript (`strict: true`, `strictTemplates: true`).
   - Clean separation into `core/` (singleton services, HTTP interceptors, typed API contracts), `shared/` (reusable UI components), and `features/` (lazy-loaded route views).
   - Plain **CSS** with CSS custom properties (`--color-*`, `--space-*`, `--radius-*`) for consistent theming without external UI-framework lock-in.

2. **Application & API Layer (`backend/`)**:
   - **Node.js + Express.js + TypeScript** with layered architecture:
     - `config/` — Typed environment parsing (`env.ts`) and Mongoose lifecycle management (`database.ts`).
     - `controllers/` — HTTP request/response orchestration delegating to services.
     - `middleware/` — Centralized error handler, 404 handler, and request logging.
     - `routes/` — Versioned REST endpoints mounted under `/api/v1`.
     - `services/` — Domain and application business logic.
     - `models/` — Mongoose schemas with standardized JSON serialization (`_id` -> `id`, `__v` stripped).
     - `utils/` — `AppError` operational error class and `asyncHandler` wrapper.

3. **Persistence Layer (MongoDB + Mongoose)**:
   - **MongoDB** document database accessed exclusively through **Mongoose** ODM.
   - Connection pooling, explicit index management, and graceful `SIGINT`/`SIGTERM` disconnect handling.

## 2. API Conventions

- **Base URL:** `/api/v1`
- **Success Envelope:**
  ```json
  {
    "success": true,
    "data": {},
    "meta": {
      "timestamp": "2026-12-17T00:00:00.000Z"
    }
  }
  ```
- **Error Envelope:**
  ```json
  {
    "success": false,
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "Human-readable error description"
    }
  }
  ```

## 3. Multi-Tenant Database Architecture (MongoDB + Mongoose)

STORVA uses a **shared-database, discriminator-key (`tenantId`)** multi-tenant architecture:

- **Tenant Root (`TenantModel`)**: Represents each SaaS organization/workspace (`slug`, `plan`, `status`, `settings`).
- **Tenant Isolation Plugin (`tenantScopedPlugin`)**: Every tenant-owned Mongoose schema applies `tenantScopedPlugin`, enforcing a required, indexed `tenantId: ObjectId` reference to `Tenant`.
- **Compound Uniqueness**: Tenant-scoped uniqueness (such as `UserModel` emails) is enforced via compound indexes (`{ tenantId: 1, email: 1 }`) rather than global uniqueness, allowing the same user email to belong to multiple workspaces if needed.
- **Health Checks**: `checkDatabaseHealth()` reports Mongoose `readyState` and executes a live `admin().ping()` to measure round-trip latency (`latencyMs`).

## 4. Security & Reliability Baseline

- `helmet` for HTTP security headers.
- `cors` restricted to configured `CORS_ORIGIN`.
- `express.json({ limit: '1mb' })` payload limit.
- Operational vs. unexpected error distinction in `errorHandler.ts` so stack traces are never leaked in production.
- Health probe at `GET /api/v1/health` reporting API uptime and live Mongoose `readyState`.
