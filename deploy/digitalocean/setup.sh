#!/usr/bin/env bash
# Clario single-droplet setup (Ubuntu 24.04, 4 GB). Run as root ON THE DROPLET:
#   DOMAIN=clario.example.com EMAIL=you@example.com bash setup.sh
# Does not create cloud resources and contains no secrets.
# Repeat-run safe: existing /etc/clario/clario.env is never overwritten; the repo is updated with
# fast-forward only; nothing is deleted except the nginx "default" site symlink.
set -euo pipefail

: "${DOMAIN:?Set DOMAIN (e.g. clario.example.com or <droplet-ip>.sslip.io)}"
: "${EMAIL:?Set EMAIL for certificate expiry notices}"
if ! [[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || [[ "$DOMAIN" != *.* ]]; then
  echo "DOMAIN must be a bare hostname (no scheme, path or spaces), e.g. clario.example.com" >&2
  exit 1
fi
if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root." >&2
  exit 1
fi
REPO_URL="${REPO_URL:-https://github.com/gajit9147-dev/Clario.git}"
REF="${REF:-main}"
APP_DIR=/opt/clario
APP_USER=clario

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl gnupg git nginx certbot python3-certbot-nginx ufw build-essential

# Node 22 (repo requires >=22)
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

# 2 GB swap as a safety net for OCR memory spikes
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"

# Whole repo, built from the repo root (OCR language data lives in root node_modules)
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --all --tags
else
  git clone "$REPO_URL" "$APP_DIR"
fi
git -C "$APP_DIR" checkout "$REF"
# Fast-forward only when REF is a branch (a tag or commit SHA stays pinned)
if git -C "$APP_DIR" show-ref --verify --quiet "refs/remotes/origin/$REF"; then
  git -C "$APP_DIR" merge --ff-only "origin/$REF"
fi
echo "Deploying commit: $(git -C "$APP_DIR" rev-parse HEAD)"
cd "$APP_DIR"
npm ci
npm run build   # frontend uses same-origin /api/v1 (do NOT set VITE_API_BASE_URL on this single-domain setup)
chown -R "$APP_USER":"$APP_USER" "$APP_DIR"

# Env file (no secrets written; add GEMINI_API_KEY yourself if wanted)
install -d -m 750 -o root -g "$APP_USER" /etc/clario
if [ ! -f /etc/clario/clario.env ]; then
  sed "s#__DOMAIN__#${DOMAIN}#g" "$APP_DIR/deploy/digitalocean/clario.env.template" > /etc/clario/clario.env
  chown root:"$APP_USER" /etc/clario/clario.env
  chmod 640 /etc/clario/clario.env
fi

install -m 644 "$APP_DIR/deploy/digitalocean/clario.service" /etc/systemd/system/clario.service
systemctl daemon-reload
systemctl enable --now clario

# Nginx: HTTP first so certbot can validate, then certbot adds HTTPS
sed "s#__DOMAIN__#${DOMAIN}#g" "$APP_DIR/deploy/digitalocean/nginx-clario.conf" > /etc/nginx/sites-available/clario
ln -sf /etc/nginx/sites-available/clario /etc/nginx/sites-enabled/clario
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
certbot --nginx -d "$DOMAIN" -m "$EMAIL" --agree-tos --no-eff-email --redirect -n

# Firewall: only SSH (22), HTTP (80) and HTTPS (443). Node listens on 4000 but is not opened.
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

echo "Done. Verify: curl -fsS https://${DOMAIN}/api/v1/health"
