# Clario on one DigitalOcean 4 GB droplet (staging)

Nothing here has been run or deployed. Droplet creation and payment are the owner's steps.
Single domain: nginx serves `client/dist` and proxies `/api/` to Node on 127.0.0.1:4000, so the
frontend keeps the default `/api/v1` (leave `VITE_API_BASE_URL` unset) and CORS is same-origin.

## Steps

1. DigitalOcean: create a Droplet, Ubuntu 24.04 LTS, 4 GB RAM / 2 vCPU (Basic), add your SSH key. (Owner: account and payment.)
2. Hostname for HTTPS: a domain with an A record to the droplet IP, or `<droplet-ip-with-dashes>.sslip.io` (e.g. `203-0-113-5.sslip.io`).
3. `ssh root@<droplet-ip>`
4. `git clone https://github.com/gajit9147-dev/Clario.git /tmp/clario-src` then
   `DOMAIN=<hostname> EMAIL=<your email> bash /tmp/clario-src/deploy/digitalocean/setup.sh`
   (use `REF=<branch>` if this kit is not on main yet).
5. Check: `systemctl status clario`, `curl -fsS https://<hostname>/api/v1/health`, open `https://<hostname>` in a browser.
6. Test OCR with a scanned PDF (production `node dist` OCR is untested): upload, then watch `journalctl -u clario -f` and `free -m`.
7. Optional `GEMINI_API_KEY`: `nano /etc/clario/clario.env` then `systemctl restart clario`. Server-side only.
8. Update: `cd /opt/clario && git pull --ff-only && npm ci && npm run build && systemctl restart clario` (as root, then `chown -R clario:clario /opt/clario`).

## Risks

- Sessions are in memory: restart wipes them; run one process only.
- Knowledge is `PENDING_REVIEW`: keep staging private, not public.
- OCR needs ~1.5 GB free; 4 GB + 2 GB swap is fine, `MemoryMax=2800M` caps the service.
- `qa:browser` has not been run against a deployed build.
- Droplet is billed until destroyed.
