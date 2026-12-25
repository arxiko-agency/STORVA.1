# Phase 1 audit (2026-12-24). No code changed in this phase.

Code audited: STORVA-FINAL-new-home plus the 36 storefront templates added before this phase.
OLD (storva-fixed.zip) was not uploaded, so the OLD column is blank.
"Present" means a screen and API exist in the code. Nothing was tried in a browser.

| Feature | OLD | MAIN | Notes |
|---|---|---|---|
| Login | ? | present | Google sign-in with store-subdomain handoff |
| Dashboard | ? | present | |
| Orders | ? | present | includes refunds, invoices |
| Products | ? | present | |
| Customers | ? | present | |
| Analytics | ? | partial | on dashboard only, no own page |
| Discounts | ? | present | coupons |
| Marketing | ? | missing | no marketing page found |
| Payments | ? | present | Razorpay; live/test-mode keys not tried |
| Shipping | ? | partial | flat fee and free-above have UI; zones and methods exist in backend only |
| WhatsApp | ? | present | |
| Notifications | ? | present | |
| Billing | ? | present | subscriptions |
| Design editor | ? | present | draft bug, see below |
| AI studio | ? | partial | product assistant only, no studio page |
| Store | ? | present | |
| Settings | ? | present | |
| Admin | ? | present | |

## Bugs

### 1. Saved (unpublished) design changes go live at once
Files: backend/src/services/theme.service.ts (updateStoreTheme), backend/src/services/storefront.service.ts (reads theme with isPublished: true).
Cause: one theme document holds both draft and live. Saving does not reset or separate isPublished.
Reproduce: publish a theme; change the primary colour; save without publishing; reload the public store. The new colour shows.
Found by reading the code, not run end to end.
Fix: keep a published snapshot on the theme document. "Publish" copies the draft into it; the storefront reads only the snapshot. Already-published themes need the snapshot filled from current values.

## Test setup note (not a product bug)
payments.integration.test.ts needs RAZORPAY_WEBHOOK_SECRET set. Without it 2 tests fail; with a dummy value all 14 pass.

## Results
- Backend typecheck and lint: clean
- Frontend build: passes (one CSS size warning on storefront.component.css, added by the templates)
- Unit tests: all pass
- Database tests: 45 of 45 pass (8 files, throwaway local MongoDB 9.0.9, database storva_test)
- Frontend browser tests: not run

## Update: later phases
- Phase 2: draft/publish bug fixed (published snapshot). Test: backend/tests/theme-draft.test.ts.
- Phase 3: in-app browser warning added. Old login design not ported (OLD zip missing).
- Phase 4: today's numbers, fulfilment mix and setup progress added (GET /analytics/today, IST day).
- Phase 5: not done. The 37 OLD templates and photos were not supplied.
- Phase 6: waiting for the owner to choose.
