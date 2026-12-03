# Clario on one DigitalOcean 4 GB droplet (staging)

NOT tested on a real DigitalOcean Droplet. Nothing here has been run or deployed.
Droplet creation and payment are the owner's steps. A droplet is billed until destroyed.

## Architecture

Single droplet, single domain. nginx (80/443, Let's Encrypt via certbot) serves the built frontend
`/opt/clario/client/dist` with SPA fallback to `index.html`, and proxies `/api/` to the Node server on
127.0.0.1:4000 (`server/dist/server.js`, systemd unit `clario`, user `clario`, restart on failure).
Because the site and API share one origin, the frontend keeps the default `/api/v1`
(leave `VITE_API_BASE_URL` unset) and `CORS_ORIGIN` equals the site origin. `TRUST_PROXY=1`
(exactly one proxy hop: nginx). Sessions are in memory, so run one process only.
Firewall (ufw): only 22, 80, 443. Env file: `/etc/clario/clario.env`, `root:clario`, mode 640, created from
`clario.env.template` (no secrets; `GEMINI_API_KEY` blank, add it on the server only).

## DNS / hostname (needed for HTTPS)

Option A, own domain: create an `A` record `clario.example.com -> <droplet IPv4>` and wait until
`dig +short clario.example.com` shows the IP. Ports 80 and 443 must be reachable for Let's Encrypt.
Option B, IP only: use `<ip-with-dashes>.sslip.io`, e.g. droplet 203.0.113.5 -> `203-0-113-5.sslip.io`
(resolves to that IP with no DNS setup). Let's Encrypt rate limits are shared on sslip.io, so a real domain is better for anything lasting.

## Deploy

1. DigitalOcean: create Droplet, Ubuntu 24.04 LTS, 4 GB RAM / 2 vCPU, SSH key. (Owner: account and payment.)
2. Set up DNS or note the sslip.io hostname (above).
3. `ssh root@<droplet-ip>`
4. Fetch the kit and run it (use `main` once this PR is merged; before that use the feature branch):
   ```
   git clone --branch feature/staging-api-config https://github.com/gajit9147-dev/Clario.git /tmp/clario-src
   REF=feature/staging-api-config DOMAIN=<hostname> EMAIL=<your email> bash /tmp/clario-src/deploy/digitalocean/setup.sh
   ```
   After merge: `git clone https://github.com/gajit9147-dev/Clario.git /tmp/clario-src` and `DOMAIN=... EMAIL=... bash /tmp/clario-src/deploy/digitalocean/setup.sh`.
5. Verify: `systemctl status clario`, `curl -fsS https://<hostname>/api/v1/health`, open `https://<hostname>`.
6. Test OCR with a scanned PDF (production `node dist` OCR is untested): `journalctl -u clario -f`, `free -m`.
7. Optional `GEMINI_API_KEY`: `nano /etc/clario/clario.env`, then `systemctl restart clario`.

## Update

```
cd /opt/clario && git fetch origin && git merge --ff-only origin/main && npm ci && npm run build \
  && chown -R clario:clario /opt/clario && systemctl restart clario
```

(setup.sh can also be re-run; it keeps the existing env file.)

## Rollback

```
cd /opt/clario && git log --oneline -5            # pick the previous good commit
git checkout <previous-sha> && npm ci && npm run build \
  && chown -R clario:clario /opt/clario && systemctl restart clario
```

Full teardown: destroy the droplet in the DigitalOcean console (stops billing).

## Risks / limitations

- Not tested on a real droplet; nginx config not validated with `nginx -t` in CI (setup.sh runs it on the droplet).
- Sessions are in memory: restart wipes them; single process only.
- Knowledge is `PENDING_REVIEW`: keep staging private.
- OCR needs about 1.5 GB free; 4 GB plus 2 GB swap is enough, `MemoryMax=2800M` caps the service.
- `qa:browser` has not been run against a deployed build.
- HTTPS issuance fails if DNS is not pointing at the droplet yet.
