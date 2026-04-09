# Production Runbook

## 1. What was added

- `backend/Dockerfile`
- `frontend/Dockerfile`
- `deploy/docker-compose.prod.yml`
- `deploy/nginx/conf.d/app.conf`
- `deploy/env/*.example`
- `deploy/backup/backup-postgres.sh`
- `deploy/backup/restore-postgres.sh`

This is a baseline for prod launch with Docker, Nginx + SSL, backups, and optional monitoring.

## 2. Server prerequisites

1. Ubuntu 22.04+ (or compatible Linux)
2. Docker Engine + Docker Compose plugin
3. Domain DNS A-record to your server IP
4. Open ports `80` and `443`

## 3. Prepare secrets and env

1. Copy examples:

```bash
cd deploy/env
cp postgres.env.example postgres.env
cp backend.env.example backend.env
cp frontend.env.example frontend.env
```

2. Replace all `CHANGE_ME_*` values.
3. In `frontend.env`, set `NUXT_PUBLIC_API_BASE_URL=https://your-domain.tld`.
4. In `backend.env`, set strict `CORS_ORIGINS` to your real domain.

## 4. Configure domain in Nginx config

Edit `deploy/nginx/conf.d/app.conf`:

- Replace `your-domain.tld`
- Replace certificate paths if needed

## 5. First SSL issue (Let's Encrypt)

Important: `deploy/nginx/conf.d/app.conf` references real certificate files.
If certificates are not issued yet, `nginx` will fail to start.

For first issuance, temporarily keep only HTTP server block in `app.conf`:

1. Open `deploy/nginx/conf.d/app.conf`.
2. Temporarily remove (or comment out) the whole `server { listen 443 ... }` block.
3. Keep the `server { listen 80 ... }` block with `/.well-known/acme-challenge/`.

Then run:

```bash
cd deploy
docker compose -f docker-compose.prod.yml up -d db redis backend frontend nginx

docker compose -f docker-compose.prod.yml run --rm certbot certonly \
  --webroot -w /var/www/certbot \
  -d your-domain.tld -d www.your-domain.tld \
  --email you@your-domain.tld --agree-tos --no-eff-email
```

After successful certificate issuance:

1. Restore the HTTPS `server { listen 443 ... }` block in `deploy/nginx/conf.d/app.conf`.
2. Restart nginx.

Commands:

```bash
docker compose -f docker-compose.prod.yml restart nginx
```

Optional auto-renew daemon:

```bash
docker compose -f docker-compose.prod.yml --profile ops up -d certbot
```

## 6. Launch app

```bash
cd deploy
docker compose -f docker-compose.prod.yml up -d --build
```

Check status:

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs --tail=100 backend
docker compose -f docker-compose.prod.yml logs --tail=100 frontend
```

## 7. Backups

### Manual backup

```bash
cd deploy
chmod +x backup/backup-postgres.sh backup/restore-postgres.sh
./backup/backup-postgres.sh
```

### Cron (daily at 03:10)

```bash
crontab -e
```

Add:

```cron
10 3 * * * cd /opt/dvsouvenir/deploy && ./backup/backup-postgres.sh >> /var/log/dvsouvenir-backup.log 2>&1
```

### Restore

```bash
cd deploy
./backup/restore-postgres.sh /absolute/path/to/backup.sql.gz
```

## 8. Monitoring baseline

- Health endpoints:
  - Backend: `/health/ready`
  - Frontend: `/`
- Container healthchecks are enabled in compose.
- Optional UI monitoring (Uptime Kuma):

```bash
cd deploy
docker compose -f docker-compose.prod.yml --profile monitoring up -d uptime-kuma
```

Uptime Kuma will be on `http://SERVER_IP:3001` (lock this down via firewall/VPN).

## 9. Security hardening checklist

1. Set strong secrets in all env files.
2. Set `NODE_ENV=production`.
3. Keep DB/Redis unexposed publicly (done in compose).
4. Keep only 80/443 open externally.
5. Restrict SSH, use key auth.
6. Rotate backups and test restore monthly.
7. Update images regularly:

```bash
cd deploy
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

## 10. Go-live smoke test

1. Open `https://your-domain.tld`.
2. Login to admin and open catalog page.
3. Check product images and upload one new image.
4. Create test order end-to-end.
5. Check logs for errors in backend/frontend containers.
