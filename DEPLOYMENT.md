# Koraa — Deployment Guide

This document describes the full production stack and how to deploy each component.

---

## Architecture Overview

```
Browser → Vercel Edge (Next.js frontend) → api.koraa.cm → nginx → Django backend
                                                              └─→ /media/* files (served by nginx from Docker volume)
EC2 host: 44.215.174.165
```

| Component | Where | Branch/Source |
|-----------|-------|---------------|
| Frontend (Next.js) | Vercel, auto-deploy | `main` branch → Vercel |
| Backend (Django) | EC2 (Docker) | Manual: pull + rebuild |
| Database | PostgreSQL 16 (Docker) | EC2, volume `postgres_data` |
| Cache/Queue | Redis 7 (Docker) | EC2, volume `redis_data` |
| Media files | EC2 Docker volume | `media_files` volume |
| Celery worker | Docker container | EC2 |
| Celery beat | Docker container | EC2 |
| SSL certs | Vercel (wildcard `*.koraa.cm`) | Auto-renewed |

---

## SSH Access

```bash
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165
```

All app files live at `/home/ubuntu/koraa/`. The `.env.prod` file at the root is owned by root (permissions 600) — use `sudo` if needed.

---

## Environment Variables

There are two env files on EC2:

### `/home/ubuntu/koraa/.env.prod` (root-level, Docker Compose vars)
Used by docker-compose and passed to containers via `--env-file`.

Key variables:
```
POSTGRES_USER=koraa
POSTGRES_PASSWORD=<secret>
POSTGRES_DB=koraa

SECRET_KEY=<django-secret-key>
ALLOWED_HOSTS=api.koraa.cm,koraa.cm,*.koraa.cm,127.0.0.1,localhost
KORAA_API_URL=https://api.koraa.cm
KORAA_DASHBOARD_URL=https://koraa.cm

DATABASE_URL=postgresql://koraa:<password>@db:5432/koraa
REDIS_URL=redis://redis:6379/0

FAPSHI_BASE_URL=https://live.fapshi.com
FAPSHI_API_USER=<api-user>
FAPSHI_API_KEY=<api-key>

AI_API_URL=https://emtf.aipm9527.site/v1/chat/completions
AI_API_KEY=<key>
AI_API_MODEL=claude-sonnet-5

AWS_ACCESS_KEY_ID=<key>
AWS_SECRET_ACCESS_KEY=<secret>
AWS_STORAGE_BUCKET_NAME=<bucket>
AWS_S3_REGION_NAME=<region>
```

### `/home/ubuntu/koraa/backend/.env.prod`
Loaded directly into the backend container. Contains the same keys above plus Firebase config.

> **Note:** `DATABASE_URL` and `REDIS_URL` must be in the root `.env.prod` (not just the backend one) when starting the container manually with `--env-file`.

---

## Frontend Deployment (Vercel)

Vercel auto-deploys on every push to `main`.

**Manual trigger:**
```bash
# From local machine
git push origin main
```

**Check deployment status:**
```bash
vercel list --scope guys-projects-b05e23e9 --limit 3
```

**Environment variables** are managed in the Vercel dashboard under `koraa-web` → Settings → Environment Variables. The 10 `KORAA_PUBLIC_*` values live there only.

---

## Backend Deployment (EC2)

The backend has **no CI**. Changes only take effect when you manually pull and rebuild on EC2.

### Full rebuild and deploy

```bash
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 << 'EOF'
cd /home/ubuntu/koraa

# 1. Pull latest code
git pull origin main

# 2. Build new image
docker build -t koraa-backend:latest backend/

# 3. Stop old container
docker rm -f koraa_backend

# 4. Start new container
docker run -d \
  --name koraa_backend \
  --restart unless-stopped \
  --env-file .env.prod \
  -v media_files:/app/media \
  --network docker_default \
  -e DJANGO_SETTINGS_MODULE=config.settings.production \
  koraa-backend:latest

# 5. Run migrations (if any)
docker exec koraa_backend python manage.py migrate --no-input

# 6. Verify
docker ps | grep koraa_backend
curl -s http://localhost:8000/api/health/
EOF
```

### Quick code-only update (no dependency changes)

If you only changed Python files (no new pip packages), skip the full rebuild:

```bash
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 << 'EOF'
cd /home/ubuntu/koraa
git pull origin main

# Copy changed files directly into running container
docker cp backend/apps/<app>/<file>.py koraa_backend:/app/apps/<app>/<file>.py

# Clear pyc cache and restart workers
docker exec koraa_backend find /app -name "*.pyc" -delete
docker restart koraa_backend
EOF
```

### Run migrations only

```bash
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 \
  'docker exec koraa_backend python manage.py migrate --no-input'
```

### Restart without rebuild

```bash
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 'docker restart koraa_backend'
```

---

## Database

PostgreSQL runs in the `koraa_db` container on the same Docker network.

```bash
# Connect to DB
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 \
  'docker exec -it koraa_db psql -U koraa -d koraa'

# Create a superuser
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 \
  'docker exec koraa_backend python manage.py createsuperuser'

# Backup database
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 \
  'docker exec koraa_db pg_dump -U koraa koraa > /tmp/koraa_backup_$(date +%Y%m%d).sql'
```

---

## Celery Workers

Celery worker and beat run as separate containers. They share the backend image and `.env.prod`.

```bash
# Check status
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 \
  'docker ps | grep koraa_celery'

# Restart workers after a code change
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 \
  'docker restart koraa_celery_worker koraa_celery_beat'
```

---

## SSL Certificates

The `*.koraa.cm` wildcard cert is managed by **Vercel** (not Let's Encrypt on EC2).

**Renew if expired:**
```bash
# Via Vercel MCP (Claude can do this)
# Or via CLI:
vercel certs issue '*.koraa.cm' koraa.cm --scope guys-projects-b05e23e9
```

The cert issued by EC2's certbot (at `/home/ubuntu/koraa/infrastructure/docker/certs/`) is for `api.koraa.cm` served by nginx — separate from the Vercel wildcard cert.

---

## Nginx (EC2)

Nginx proxies `api.koraa.cm` → backend container and serves `/media/` files.

```bash
# Reload nginx config (after cert renewal)
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 \
  'docker exec koraa_nginx nginx -s reload'

# View nginx logs
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 \
  'docker logs koraa_nginx --tail 50'
```

---

## Viewing Logs

```bash
# Backend logs (live)
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 \
  'docker logs koraa_backend -f'

# Last 100 lines
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 \
  'docker logs koraa_backend --tail 100'

# Filter for errors only
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 \
  'docker logs koraa_backend 2>&1 | grep ERROR'

# Celery worker logs
ssh -i ~/.ssh/koraa-ec2.pem ubuntu@44.215.174.165 \
  'docker logs koraa_celery_worker --tail 50'
```

---

## Git Workflow

```
feature/* or fix/*
      ↓
  PR → staging
      ↓  (test on staging.koraa.cm)
  PR → main
      ↓
  Vercel auto-deploys frontend
  EC2 deploy is manual (see Backend Deployment above)
```

**Active branch on EC2:** The EC2 server currently tracks `main`. Always run `git pull origin main` before rebuilding.

---

## Health Checks

```bash
# Backend API
curl -s https://api.koraa.cm/api/health/

# Stats (live user/store counts)
curl -s https://api.koraa.cm/api/v1/stats/live/

# Frontend
curl -sI https://www.koraa.cm | head -2

# Admin panel
curl -sI https://api.koraa.cm/admin/
```

---

## Common Issues & Fixes

| Symptom | Cause | Fix |
|---------|-------|-----|
| Backend 500 on all routes | `SECRET_KEY` or `ALLOWED_HOSTS` not in `.env.prod` | Add missing vars, restart container |
| `connect_timeout` SQLite error | `DATABASE_URL` not set | Add to `.env.prod`, restart |
| `payment gateway not configured` | `FAPSHI_BASE_URL` missing | Add to `.env.prod`, restart |
| Images return `localhost:8000/media/...` | `KORAA_API_URL` not set | Add `KORAA_API_URL=https://api.koraa.cm` to `.env.prod`, clear pyc, restart |
| `NET::ERR_CERT_DATE_INVALID` on `*.koraa.cm` | Wildcard cert expired | Run `vercel certs issue '*.koraa.cm' koraa.cm` |
| Stats endpoint returns 401 | `AllowAny` permission not in running image | `docker cp` updated views.py into container, clear pyc, restart |
| AI endpoints 502 | Wrong model names or streaming response | Check `AI_API_MODEL` in `.env.prod`; ensure `stream=False` in `ai.py` |
| Django admin 500 | Old image doesn't have latest migrations | Copy migration file into container, run `migrate` |

---

## DNS (Vercel Nameservers)

The domain `koraa.cm` uses Vercel nameservers (`ns1.vercel-dns.com`, `ns2.vercel-dns.com`). DNS records are managed in the Vercel dashboard under the `koraa-web` project → Domains.

Storefront subdomains (`*.koraa.cm`) route to Vercel. The `api.koraa.cm` subdomain has an A record pointing to the EC2 IP (`44.215.174.165`).

---

*Last updated: 2026-12-05*
