# STORVA: VPS deployment

The app is built for the domain **storva.online** (fixed in the code and in `frontend/nginx.conf`).

## 1. Server
Ubuntu 24.04, 4 GB RAM recommended (the frontend build needs memory), a public IPv4 address.

```bash
ssh root@SERVER_IP
apt update && apt upgrade -y
apt install -y unzip cron ufw certbot
curl -fsSL https://get.docker.com | sh
ufw allow 22 && ufw allow 80 && ufw allow 443 && ufw --force enable
```
Copy the project ZIP to the server, then:
```bash
mkdir -p /opt/storva && unzip STORVA-FINAL.zip -d /opt/storva && cd /opt/storva
```

## 2. Domain and wildcard DNS
At your DNS provider, add two **A** records pointing to the server IP:

| Name | Value |
|---|---|
| `@` | SERVER_IP |
| `*` | SERVER_IP |

## 3. Wildcard SSL
A wildcard certificate needs a DNS challenge.

```bash
certbot certonly --manual --preferred-challenges dns -d storva.online -d '*.storva.online'
```
Certbot asks you to create `_acme-challenge` TXT records. Add them, wait a few minutes, continue.
**Manual certificates do not renew by themselves** (they last 90 days). Use your DNS provider's
certbot plugin (for example `python3-certbot-dns-cloudflare`) for automatic renewal.

Copy the certificate where Docker can read it (real files, not links):
```bash
cd /opt/storva && mkdir -p certs
cp -L /etc/letsencrypt/live/storva.online/{fullchain.pem,privkey.pem} certs/
chmod 600 certs/privkey.pem
```
With automatic renewal, save this as `/etc/letsencrypt/renewal-hooks/deploy/storva.sh` and `chmod +x` it:
```bash
#!/bin/sh
cp -L /etc/letsencrypt/live/storva.online/fullchain.pem /etc/letsencrypt/live/storva.online/privkey.pem /opt/storva/certs/
cd /opt/storva && docker compose -f docker-compose.prod.yml exec -T frontend nginx -s reload
```

## 4. .env
```bash
cp .env.example .env && chmod 600 .env
openssl rand -hex 32    # run once per MongoDB password (two different values)
openssl rand -hex 48    # run once each for JWT_SECRET and JWT_REFRESH_SECRET
nano .env
```
Required: `MONGO_ROOT_PASSWORD`, `MONGO_APP_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`,
`GOOGLE_CLIENT_ID`, `APP_URL`, `CORS_ORIGIN`. Set `ADMIN_EMAILS` to your Google email.

Optional, each feature stays off while empty:
- Email (order mails, cart reminders): `MAIL_FROM` plus `BREVO_API_KEY` or `RESEND_API_KEY`
- AI: `GEMINI_API_KEY`
- Payments: the three `RAZORPAY_*` values (section 7)
- WhatsApp: the four `WHATSAPP_*` values and `STORVA_WHATSAPP_NUMBER` (section 8)

Also fill in `frontend/src/app/core/config/business.config.ts` **before building**.

## 5. Start
```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
curl https://storva.online/api/v1/health
```
`db-init` should show as exited with code 0; the other services should be healthy.
Logs: `docker compose -f docker-compose.prod.yml logs --tail 100 backend`

## 6. Google login
In Google Cloud Console create an OAuth client of type **Web application** with these
Authorized JavaScript origins: `https://storva.online` and `https://www.storva.online`.
Do not add store subdomains. Publish the consent screen. Put the client ID in `GOOGLE_CLIENT_ID`,
then rebuild (step 5).

## 7. Razorpay
**Test first, before the site is public.** In `.env` set `RAZORPAY_ALLOW_TEST_KEYS=true`, the
`rzp_test_` key ID and secret, and a webhook secret you choose. In the Razorpay dashboard (Test Mode)
add a webhook:
- URL: `https://storva.online/api/v1/webhooks/razorpay`
- Secret: the same value as `RAZORPAY_WEBHOOK_SECRET`
- Events: `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed`, `refund.failed`

Set payment capture to automatic. Apply with `docker compose -f docker-compose.prod.yml up -d`.

**Going live:** replace with `rzp_live_` keys, create the same webhook in Live Mode, set
`RAZORPAY_ALLOW_TEST_KEYS=false`, and run `up -d` again.

## 8. WhatsApp
In Meta for Developers, add the WhatsApp product to a business app and register the STORVA number.
- `WHATSAPP_ACCESS_TOKEN`: a permanent System User token (the temporary one expires in a day)
- `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`: from the app dashboard
- `WHATSAPP_VERIFY_TOKEN`: any long random string you choose
- `STORVA_WHATSAPP_NUMBER`: the public number, digits with country code

Webhook callback: `https://storva.online/api/v1/whatsapp/webhook`, with the same verify token.
Subscribe to the `messages` field. Run `up -d` after editing `.env`.

## 9. Backups
```bash
cd /opt/storva
bash scripts/install-backup-cron.sh      # daily at 02:30 server time, keeps 14 days
bash scripts/daily-backup.sh             # take one now
bash scripts/test-restore.sh             # safe: restores into a temporary database
```
Backups sit on the same server. **Copy `backups/` and `.env` somewhere else regularly.**
Real restore (overwrites data): `bash scripts/restore.sh backups/db-<stamp>.archive.gz backups/uploads-<stamp>.tar.gz`

## 10. Updating
```bash
bash scripts/daily-backup.sh
# replace the project files, keeping .env, certs/ and backups/
docker compose -f docker-compose.prod.yml up -d --build
```

## Checking health, non-root and uploads after a restart
```bash
C="docker compose -f docker-compose.prod.yml"
$C ps
curl -s https://storva.online/api/v1/health
$C exec -T backend id -u                       # must not be 0
$C exec -T mongodb stat -c %u /proc/1          # must not be 0
$C exec -T frontend ps -o user,args            # nginx workers must not be root (master is)

# upload a product photo in the app, copy its /uploads/... path, then:
$C restart backend && sleep 30
curl -I https://storva.online/uploads/tenants/<store-id>/<file>    # expect 200
$C up -d --force-recreate backend && sleep 40
curl -I https://storva.online/uploads/tenants/<store-id>/<file>    # expect 200
curl -s https://storva.online/api/v1/health
```
