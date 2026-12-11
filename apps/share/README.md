# Topia Web Share (`@topia/share`)

Lightweight, read-only web viewer and publishing backend for **Topia (桃源)**.

Supports:
- Full page rendering (warm paper light/dark theme, cover images, callouts, KaTeX math, copyable code blocks, image lightbox, sticky TOC outline, nested subpages)
- Interactive multi-view databases (**Table**, **Board**, **Gallery**, **List**, tag filter chips, search, column sorting)
- Access passwords (PBKDF2 + `HttpOnly` cookie), expiry (7/30/90 days or permanent), one-click unpublish, and SHA-256 deduplicated attachments

---

## Option 1: Deploy to Cloudflare Pages (Free Tier — Workers + D1 + R2)

```bash
cd apps/share
npm run build

# 1. Create D1 database & apply schema
npx wrangler d1 create topia-share
npx wrangler d1 migrations apply topia-share --remote

# 2. For a new deployment, create the private R2 bucket named in wrangler.jsonc
npx wrangler r2 bucket create topia

# 3. Deploy & set your publishing secret
npx wrangler pages deploy dist --project-name topia-share
npx wrangler pages secret put PUBLISH_TOKEN --project-name topia-share
```

Then open **Topia → Settings → Sharing** and enter:
- **Service URL**: `https://topia-share.pages.dev` (or your custom domain)
- **Publishing key**: the `PUBLISH_TOKEN` you set above

---

## Option 2: Self-Host with Docker Compose (VPS / NAS / Private Intranet)

Zero external database required — uses Node 22 built-in `node:sqlite` + local `/data` volume, implementing the exact same API protocol as the Cloudflare backend.

```bash
cd apps/share
PUBLISH_TOKEN="replace-with-your-strong-secret" docker compose up -d --build
```

The server listens on `http://localhost:8787`. Put Caddy or Nginx in front for HTTPS, then enter your URL and `PUBLISH_TOKEN` in **Topia → Settings → Sharing**.
