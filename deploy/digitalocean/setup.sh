#!/usr/bin/env bash
# Clario single-droplet setup (Ubuntu 24.04, 4 GB). Run as root ON THE DROPLET:
#   DOMAIN=clario.example.com EMAIL=you@example.com bash setup.sh
# Private repo: put a READ-ONLY GitHub deploy key on the droplet first (see README), then REPO_URL defaults to SSH.
# Does not create cloud resources and contains no secrets.
# Repeat-run safe: existing /etc/clario/clario.env is never overwritten; the repo is updated with
# fast-forward only; nothing is deleted except the nginx "default" site symlink.
set -euo pipefail

: "${DOMAIN:?Set DOMAIN (e.g. clario.example.com or <droplet-ip>.sslip.io)}"
: "${EMAIL:?Set EMAIL for certificate expiry notices}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=validate-domain.sh
. "$SCRIPT_DIR/validate-domain.sh"
DOMAIN="$(printf '%s' "$DOMAIN" | tr 'A-Z' 'a-z')"
if ! is_valid_dns_hostname "$DOMAIN"; then
  echo "DOMAIN must be a valid DNS hostname (labels 1-63 chars of a-z, 0-9, '-', no leading/trailing '-', no IP address, no scheme/path), e.g. clario.example.com" >&2
  exit 1
fi
if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root." >&2
  exit 1
fi
REPO_URL="${REPO_URL:-git@github.com:gajit9147-dev/Clario.git}"
DEPLOY_KEY="${DEPLOY_KEY:-/root/.ssh/clario_deploy}"
# Never accept credentials embedded in the clone URL (https://user:token@host/...)
if [[ "$REPO_URL" =~ ^[a-z+]+://[^/]*@ ]] && [[ "$REPO_URL" != ssh://git@* ]]; then
  echo "REPO_URL must not contain credentials. Use the SSH deploy key (see README)." >&2
  exit 1
fi
if [[ "$REPO_URL" == git@* || "$REPO_URL" == ssh://* ]]; then
  if [ ! -f "$DEPLOY_KEY" ]; then
    echo "Deploy key $DEPLOY_KEY not found. Install a read-only deploy key first (see README)." >&2
    exit 1
  fi
  chmod 600 "$DEPLOY_KEY"
  export GIT_SSH_COMMAND="ssh -i $DEPLOY_KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
fi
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
  git -c safe.directory="$APP_DIR" -C "$APP_DIR" fetch --all --tags
else
  git clone "$REPO_URL" "$APP_DIR"
fi
git -c safe.directory="$APP_DIR" -C "$APP_DIR" checkout "$REF"
# Fast-forward only when REF is a branch (a tag or commit SHA stays pinned)
if git -c safe.directory="$APP_DIR" -C "$APP_DIR" show-ref --verify --quiet "refs/remotes/origin/$REF"; then
  git -c safe.directory="$APP_DIR" -C "$APP_DIR" merge --ff-only "origin/$REF"
fi
echo "Deploying commit: $(git -c safe.directory="$APP_DIR" -C "$APP_DIR" rev-parse HEAD)"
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

# Firewall FIRST (before certbot): allow SSH (every port sshd listens on, default 22), HTTP, HTTPS; then enable and verify.
SSH_PORTS="$( (sshd -T 2>/dev/null | awk '$1=="port"{print $2}') || true)"
[ -n "$SSH_PORTS" ] || SSH_PORTS=22
ufw default deny incoming
ufw default allow outgoing
for p in $SSH_PORTS; do ufw allow "${p}/tcp"; done
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
UFW_STATUS="$(ufw status)"
echo "$UFW_STATUS"
echo "$UFW_STATUS" | grep -q '^Status: active' || { echo "ufw is not active; aborting before certbot" >&2; exit 1; }
for p in $SSH_PORTS 80 443; do
  echo "$UFW_STATUS" | grep -Eq "^${p}/tcp +ALLOW" || { echo "ufw rule for ${p}/tcp missing; aborting" >&2; exit 1; }
done

# Start the API only after the firewall is verified, so port 4000 is never reachable from outside.
install -m 644 "$APP_DIR/deploy/digitalocean/clario.service" /etc/systemd/system/clario.service
systemctl daemon-reload
systemctl enable --now clario

# Nginx: HTTP-only bootstrap site, get the certificate, then install the final HTTPS site
sed "s#__DOMAIN__#${DOMAIN}#g" "$APP_DIR/deploy/digitalocean/nginx-bootstrap.conf" > /etc/nginx/sites-available/clario
ln -sf /etc/nginx/sites-available/clario /etc/nginx/sites-enabled/clario
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
# certonly: certbot only issues the cert; nginx config is written by us (HSTS lives in the 443 block)
certbot certonly --nginx -d "$DOMAIN" -m "$EMAIL" --agree-tos --no-eff-email -n \
  --deploy-hook "systemctl reload nginx"
sed "s#__DOMAIN__#${DOMAIN}#g" "$APP_DIR/deploy/digitalocean/nginx-clario.conf" > /etc/nginx/sites-available/clario
nginx -t && systemctl reload nginx

echo "Done. Verify: curl -fsS https://${DOMAIN}/api/v1/health"
