# STORVA — Backend API Documentation (`/api/v1`)

All endpoints (except webhooks) return the standard JSON envelope:
- Success: `{ "success": true, "data": ... }`
- Error: `{ "success": false, "error": { "code": "...", "message": "...", "details"?: ... } }`

Protected store endpoints require `Authorization: Bearer <accessToken>` and tenant context (`x-tenant-slug`, `x-tenant-id`, or `<slug>.storva.online` host).

---

## 1. Health & Discovery
- `GET /api/v1` — API metadata and endpoint directory
- `GET /api/v1/health` — Server status, uptime, and live MongoDB ping check

## 2. Authentication (`/api/v1/auth`)
- `POST /api/v1/auth/google` — Google sign-in, the only sign-in method; sets `httpOnly` refresh cookie
- `POST /api/v1/auth/handoff` | `POST /api/v1/auth/exchange` — Google sign-in for store subdomains
- `POST /api/v1/auth/refresh` — Rotate refresh cookie and issue new access token (`authRateLimiter`)
- `POST /api/v1/auth/logout` — Revoke refresh token and clear cookie
- `GET /api/v1/auth/me` — Get current authenticated user (`authenticate`)
- `PATCH /api/v1/auth/me` — Update full name (`authenticate`)

## 3. Stores & Tenants (`/api/v1/stores`, `/api/v1/tenants`)
- `GET /api/v1/stores/availability` — Check store name/slug availability
- `GET /api/v1/stores/mine` — List stores owned by current user
- `GET /api/v1/stores` — List all stores (`super_admin` only)
- `POST /api/v1/stores` — Create store (`store_owner`, `super_admin`)
- `GET /api/v1/stores/:storeId` — Get store details
- `PATCH /api/v1/stores/:storeId` — Update store info & settings
- `PATCH /api/v1/stores/:storeId/status` — Update store status (`trial`, `active`, `inactive`, `suspended`)
- `POST /api/v1/tenants` — Register tenant (`store_owner`, `super_admin`)
- `GET /api/v1/tenants/current` — Get active tenant context (`requireTenantContext`)

## 4. Products, Categories & Uploads (`/api/v1/products`, `/api/v1/categories`, `/api/v1/uploads`)
- `GET /api/v1/products` — List/filter/paginate store products
- `GET /api/v1/products/inventory-summary` — Low-stock & out-of-stock summary
- `GET /api/v1/products/:productId` — Get product details
- `POST /api/v1/products` — Create product
- `PATCH /api/v1/products/:productId` — Update product
- `PATCH /api/v1/products/:productId/status` — Enable/disable or change status (`draft`, `active`, `archived`)
- `PATCH /api/v1/products/:productId/inventory` — Update stock quantity & thresholds
- `DELETE /api/v1/products/:productId` — Soft-delete product
- `GET /api/v1/categories` | `POST /api/v1/categories` | `PATCH /api/v1/categories/:categoryId` | `DELETE /api/v1/categories/:categoryId`
- `POST /api/v1/uploads/product-images` — Multipart upload (max 6 images, 5 MB each, JPEG/PNG/WEBP/GIF + magic-byte validation)

## 5. Storefront, Cart, Checkout & Payments (`/api/v1/storefront`)
- `GET /api/v1/storefront/resolve/by-host` — Resolve store from custom/subdomain host
- `GET /api/v1/storefront/:slug` — Public storefront, published theme, categories & active products
- `GET /api/v1/storefront/:slug/products/:productSlug` — Public product detail
- `GET|POST|DELETE /api/v1/storefront/:slug/cart` & `POST|PATCH|DELETE /api/v1/storefront/:slug/cart/items` — Session-isolated cart (`x-cart-session`)
- `POST /api/v1/storefront/:slug/coupons/validate` — Validate coupon for cart subtotal
- `POST /api/v1/storefront/:slug/checkout/quote` — Server-side shipping, discount & GST quote
- `POST /api/v1/storefront/:slug/checkout` — Place order (`x-idempotency-key` supported)
- `GET /api/v1/storefront/:slug/orders` — Customer order history
- `GET /api/v1/storefront/:slug/orders/:orderId/invoice` — Customer GST invoice
- `POST /api/v1/storefront/:slug/orders/:orderId/cancel` — Customer self-cancellation
- `POST /api/v1/storefront/:slug/orders/:orderId/pay/create` — Create Razorpay order
- `POST /api/v1/storefront/:slug/orders/:orderId/pay/verify` — Verify Razorpay HMAC signature
- `POST /api/v1/storefront/:slug/orders/:orderId/pay/fail` — Record failed/cancelled payment

## 6. Orders, Coupons, Customers, Themes & Subscriptions
- `GET /api/v1/orders` | `GET /api/v1/orders/:orderId` | `GET /api/v1/orders/:orderId/invoice`
- `PATCH /api/v1/orders/:orderId/status` | `PATCH /api/v1/orders/:orderId/payment-status` | `POST /api/v1/orders/:orderId/refund`
- `GET|POST /api/v1/coupons` | `PATCH /api/v1/coupons/:couponId` | `PATCH /api/v1/coupons/:couponId/status` | `DELETE /api/v1/coupons/:couponId`
- `GET /api/v1/customers` | `GET /api/v1/customers/:customerId` | `PATCH /api/v1/customers/:customerId`
- `GET /api/v1/themes/presets` | `GET|PUT /api/v1/themes/current` | `POST /api/v1/themes/current/publish`
- `GET /api/v1/subscriptions/plans` | `GET /api/v1/subscriptions/current` | `POST /api/v1/subscriptions/{trial,checkout,verify,change-plan,cancel}`

## 7. Notifications, Analytics, Admin & Webhooks
- `GET /api/v1/notifications` | `POST /api/v1/notifications/read` | `DELETE /api/v1/notifications/read` | `GET|PUT /api/v1/notifications/preferences` | `GET /api/v1/notifications/deliveries`
- `GET /api/v1/analytics` — Store owner analytics (`days`, `granularity`, `from`, `to`)
- `GET /api/v1/admin/overview` | `PATCH /api/v1/admin/stores/:storeId/status` | `PATCH /api/v1/admin/subscriptions/:ownerId` (`super_admin` only)
- `POST /api/v1/webhooks/razorpay` — Raw-body HMAC-SHA256 verified Razorpay webhook handler
