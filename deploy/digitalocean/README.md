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
Firewall (ufw): only SSH (22 or the sshd port), 80, 443. setup.sh allows these, enables ufw and verifies it
_before_ it requests the certificate, so SSH is never locked out. nginx redirects HTTP to HTTPS; the HTTPS block sets
HSTS `max-age=86400` (1 day, exact host only; raise it later once HTTPS is confirmed stable). Env file: `/etc/clario/clario.env`, `root:clario`, mode 640, created from
`clario.env.template` (no secrets; `GEMINI_API_KEY` blank, add it on the server only).

## DNS / hostname (needed for HTTPS)

Option A, own domain: create an `A` record `clario.example.com -> <droplet IPv4>` and wait until
`dig +short clario.example.com` shows the IP. Ports 80 and 443 must be reachable for Let's Encrypt.
Option B, IP only: use `<ip-with-dashes>.sslip.io`, e.g. droplet 203.0.113.5 -> `203-0-113-5.sslip.io`
(resolves to that IP with no DNS setup).
`DOMAIN` must be a valid DNS hostname: 2+ labels, each 1-63 characters of `a-z 0-9 -`, no leading or trailing `-`,
no trailing dot, max 253 characters, not a raw IP. Anything else (scheme, path, spaces, `_`, `;`) is rejected before use. Let's Encrypt rate limits are shared on sslip.io, so a real domain is better for anything lasting.

## Private repo access: read-only deploy key

The repo is private, so the droplet needs read access without tokens in scripts or URLs. Use a GitHub _deploy key_
(read-only, bound to this one repo). `setup.sh` defaults to `git@github.com:gajit9147-dev/Clario.git` and refuses any
`REPO_URL` that contains credentials.

1. On the droplet (as root): `ssh-keygen -t ed25519 -N '' -C clario-droplet-deploy -f /root/.ssh/clario_deploy`
   (`chmod 600 /root/.ssh/clario_deploy`). The private key never leaves the droplet.
2. `cat /root/.ssh/clario_deploy.pub`, then in GitHub: repo > Settings > Deploy keys > Add deploy key.
   Paste it and leave "Allow write access" UNCHECKED.
3. Check: `GIT_SSH_COMMAND='ssh -i /root/.ssh/clario_deploy -o IdentitiesOnly=yes' git ls-remote git@github.com:gajit9147-dev/Clario.git`.
   On first connect, compare the host key fingerprint with the ones GitHub publishes at
   https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints
   (the script uses `StrictHostKeyChecking=accept-new`, trust on first use).
4. To revoke access, delete the deploy key in GitHub and `shred -u /root/.ssh/clario_deploy` on the droplet.
   A different key path: set `DEPLOY_KEY=/path/to/key`.

## Deploy

1. DigitalOcean: create Droplet, Ubuntu 24.04 LTS, 4 GB RAM / 2 vCPU, SSH key. (Owner: account and payment.)
2. Set up DNS or note the sslip.io hostname (above).
3. `ssh root@<droplet-ip>`, then install the deploy key (section above).
4. Fetch the kit and run it (use `main` once this PR is merged; before that use the feature branch):
   ```
   export GIT_SSH_COMMAND='ssh -i /root/.ssh/clario_deploy -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new'
   git clone --branch feature/staging-api-config git@github.com:gajit9147-dev/Clario.git /tmp/clario-src
   REF=feature/staging-api-config DOMAIN=<hostname> EMAIL=<your email> bash /tmp/clario-src/deploy/digitalocean/setup.sh
   ```
   After merge: clone without `--branch` and run `DOMAIN=... EMAIL=... bash /tmp/clario-src/deploy/digitalocean/setup.sh`.
   Order inside setup.sh: validate DOMAIN, install packages, build app, start service, configure ufw (SSH, 80, 443),
   verify ufw is active, HTTP-only nginx, `certbot certonly --nginx`, final nginx config with HTTPS and HSTS.
5. Verify: `systemctl status clario`, `ufw status`, `curl -fsS https://<hostname>/api/v1/health`,
   `curl -sI https://<hostname> | grep -i strict-transport`, open `https://<hostname>`.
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

- nginx syntax: the HTTPS server block uses `listen 443 ssl http2;` because Ubuntu 24.04 ships nginx 1.24, which does not know the standalone `http2 on;` directive (needs 1.25.1+). `nginx -t` was run on the generated config with the Ubuntu 24.04 nginx 1.24.0 binary (see PR), but the full script was not run on a Droplet.
- Not tested on a real droplet (including the deploy-key clone, ufw order and certbot flow); `nginx -t` is not part of CI (setup.sh runs it on the droplet).
- Sessions are in memory: restart wipes them; single process only.
- Knowledge is `PENDING_REVIEW`: keep staging private.
- OCR needs about 1.5 GB free; 4 GB plus 2 GB swap is enough, `MemoryMax=2800M` caps the service.
- `qa:browser` has not been run against a deployed build.
- HTTPS issuance fails if DNS is not pointing at the droplet yet.
