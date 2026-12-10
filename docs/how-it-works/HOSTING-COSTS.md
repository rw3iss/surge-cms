# Minimal hosting costs

What a new site on Surge CMS costs to run, with the cheapest option for each
service. A full site runs for **about $10–12 a year (the domain) plus $0–7 a
month (the server)**. The domain is the only cost you cannot avoid. Google
Workspace is not needed for any CMS feature.

> Prices are approximate (late 2026). Providers change their prices and free
> tiers — check each one before you buy.

For the install itself, see [DEPLOYMENT.md](DEPLOYMENT.md).

## Required services

| Need | Cheapest option | Cost | Notes |
|---|---|---|---|
| **Domain** | Cloudflare Registrar (sold at cost) or Porkbun | ~$10–12/yr (.com, .org) | The only cost you cannot avoid. |
| **Server** (Node, PostgreSQL, Valkey/Redis, nginx) | **Free:** Oracle Cloud "Always Free" ARM (up to 4 CPU / 24 GB RAM). **Cheap:** Hetzner CX22 or a similar VPS (2 CPU / 4 GB) | $0, or ~$4–7/mo | 2 GB RAM is enough without video; 4 GB is better. The Oracle free tier is real, but signup can be difficult, capacity can be full, and idle machines can be taken back. A $5 VPS is more reliable. On ARM, use the npm install (or build the Docker image on the server): the published `ghcr.io` image is x86-64 only. |
| **Database + cache** | PostgreSQL + Valkey on the same server | $0 | No managed database is necessary. |
| **DNS, SSL, CDN, DDoS protection** | Cloudflare free plan + a Cloudflare origin certificate or Let's Encrypt | $0 | |
| **Media storage** | Local disk, or Cloudflare R2 | $0 (R2: 10 GB free, then ~$0.015/GB-month; downloads always free) | Self-hosted video (`video` feature) needs S3-type storage — use R2. |
| **Backups** | Settings → Admin → Backup & Restore, destination R2 or a local folder | $0 within the free 10 GB | |
| **Transactional email** (sign-up, receipts, notifications, replies) | Any SMTP service: Brevo (300/day free, no time limit), SMTP2GO (1,000/mo free), Resend (3,000/mo, 100/day free) | $0 | The CMS sends through plain SMTP (`SMTP_*` env), so any provider works. |
| **Payments** (donations, memberships, shop) | Stripe | No monthly fee; 2.9% + 30¢ per charge | 501(c)(3) nonprofits can apply for a lower donation rate. Stripe Tax (shop checkout) adds ~0.5% per transaction. |

## Built in, no cost

| Feature | How |
|---|---|
| Event maps + address lookup | OpenStreetMap / Nominatim |
| Desktop push notifications | Web Push with VAPID keys (generated for you) |
| Analytics | Google Analytics 4 (Settings → General) |
| Uptime monitoring | UptimeRobot free, or Uptime Kuma on your server, against `/api/v1/health` |

## Email without Google Workspace

All free:

1. **Receive** — Cloudflare Email Routing forwards `info@yoursite.com` (and
   any other address) to a normal Gmail account.
2. **Send as your domain from Gmail** — Gmail → Settings → Accounts →
   "Send mail as". Gmail asks for an SMTP server: give it the same Brevo or
   SES SMTP details the CMS uses.
3. **DNS** — add the SPF, DKIM and DMARC records your sending service gives
   you. Without them, mail goes to spam. See [dns-records-required.md](dns-records-required.md).

Alternative: **Zoho Mail's free plan** gives real mailboxes at your domain
for up to 5 users (web and mobile apps only; no IMAP/POP on the free plan).

Do **not** use a personal Gmail account as the CMS sender: the From address
is @gmail.com, the limit is about 500 a day, and DMARC makes it look like
spoofing.

## Newsletters (mailing lists)

Free SMTP tiers have daily limits. When you send more, **Amazon SES** is the
cheapest: about **$0.10 per 1,000 emails** (new accounts get a free amount
for the first year). A weekly newsletter to 5,000 people costs about $2 a
month. Setup: [ses-setup-runbook.md](ses-setup-runbook.md).

## Sign-in providers without Workspace

A normal personal account is enough for each developer app:

- **Google** (YouTube connection) — create a free Google Cloud project, set the
  OAuth consent screen to **External** and its status to **In production**
  ("Testing" sign-ins expire after 7 days). Basic sign-in scopes need no
  review. The YouTube connection asks for `youtube.readonly` (a "sensitive"
  scope): without Google's free verification, the person who connects sees
  an "unverified app" warning. That is acceptable, because only your own admin
  connects YouTube.
- **Meta (Facebook / Instagram), TikTok, Patreon** — free developer apps.
  Business verification is not necessary to read your own Page or account.

Workspace is useful only for shared business inboxes, organization-wide admin
controls and Drive storage beyond 15 GB. No CMS feature needs it.

## Optional paid services

The site works without these.

| Feature | Paid part | Free alternative |
|---|---|---|
| Live shows | Cloudflare Stream (~$5/mo minimum, then by use) | Turn the feature off, or stream on YouTube/Rumble and embed it |
| AI summaries and digests | Claude subscription (claude-broker plugin) or Anthropic API, paid per use | Digests still build without AI, with excerpts instead of summaries |
| SMS notifications | Twilio (~$1/mo per number + per message) | Email and desktop push |
| X (Twitter) sync and posting | Paid X API plan | Free mode: paste post links by hand |
| Video encoding | CPU on your server | Free, but slow on 2 CPUs — keep `VIDEO_ENCODE_THREADS=1` so visitors are not slowed down |

## Totals

| Setup | First year | Each year after |
|---|---|---|
| Minimum (Oracle free server, all free tiers) | ~$11 | ~$11 |
| **Recommended** ($5 VPS, everything else free) | **~$70–85** | ~$70–85 |
| + weekly newsletter to ~5,000 people (SES) | + ~$25 | + ~$25 |

## Keeping costs low

- **Run one server for everything.** No managed database or Redis.
- **Put Cloudflare in front from day one.** It is free and takes most of the
  load, so a small server is enough.
- **Use R2, not AWS S3, for media.** R2 does not charge for downloads; on S3,
  video downloads become the largest cost.
- **Install with npm or Docker** (`npm create sitesurge`), not a source
  checkout. The admin's **Update & restart** button then works, so updates
  need no developer.
- **Turn off features you do not use** (shop, live, video, AI) in
  Settings → Features. Less load means a smaller server is enough.
- **Back up to R2 every day.** It is free within 10 GB and protects you when
  the server fails.
