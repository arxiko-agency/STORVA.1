# STORVA

Multi-tenant online store builder: Angular 22, Express + TypeScript, MongoDB 7.
Sign-in is Google only. Stores live at `<slug>.storva.online`.

| Document | Use it for |
| --- | --- |
| `DEPLOY.md` | Production server, Docker, DNS, SSL, keys, backups |
| `MOBILE_TEST_CHECKLIST.md` | Manual phone testing |
| `API_DOCUMENTATION.md` | API endpoints |
| `docs/ARCHITECTURE.md` | How the code is organised |

**Before launch** fill in `frontend/src/app/core/config/business.config.ts`.

## Local development
Needs Node `^22.22.3`, `^24.15.0` or `>=26`, and MongoDB 7+.

```bash
npm run install:all
cp backend/.env.example backend/.env    # set GOOGLE_CLIENT_ID to use sign-in
docker compose up -d                    # or run your own MongoDB
npm run dev:backend                     # http://localhost:4000
npm run dev:frontend                    # http://localhost:4200
```
For Google sign-in also put the client ID in `frontend/src/environments/environment.ts`.

## Checks
```bash
npm run typecheck:backend && npm run lint:backend && npm run build
npm --prefix frontend run lint
npm --prefix frontend test              # needs Chrome
npm --prefix backend run test:unit
RAZORPAY_WEBHOOK_SECRET=local_test_secret PAYMENT_TEST_MODE=true \
  MONGODB_URI=mongodb://127.0.0.1:27017/storva_test npm --prefix backend run test:db
```
Database tests write and delete records. They only run on a database ending in `_test`.

## Existing MongoDB volume (created without authentication)
Copy the data first, then create the users once:
```bash
docker compose -f docker-compose.prod.yml stop
mkdir -p backups
docker run --rm -v <project>_storva_mongo_prod:/data:ro -v "$PWD/backups":/out alpine tar -C /data -czf /out/pre-auth-volume.tar.gz .
docker compose -f docker-compose.prod.yml up -d mongodb   # unhealthy until users exist
docker compose -f docker-compose.prod.yml exec mongodb mongosh --quiet --norc /docker-entrypoint-initdb.d/10-users.js
docker compose -f docker-compose.prod.yml up -d --build
```
Find `<project>` with `docker volume ls`. To change the app password later, edit `.env`,
run `up -d mongodb`, rerun the `mongosh` line, then `up -d`.

## Known limits
- Rate limits and the duplicate-checkout guard are held in memory: run one backend instance.
- MongoDB and uploaded images sit on one server: copy backups elsewhere.
- Orders partially refunded by an older version show as fully refunded.

## Docker check without a server
`.github/workflows/release-check.yml` builds and starts the production stack on GitHub, then checks
health, uploads after a restart, non-root processes and backup/restore.
Push the project to GitHub, then **Actions > Release check > Run workflow**.
