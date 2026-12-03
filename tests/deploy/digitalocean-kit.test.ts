import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dir = 'deploy/digitalocean';
const read = (f: string) => readFileSync(`${dir}/${f}`, 'utf8');

function valid(host: string): boolean {
  const r = spawnSync('bash', [
    '-c',
    `. ${dir}/validate-domain.sh; is_valid_dns_hostname "$1"`,
    '_',
    host,
  ]);
  return r.status === 0;
}

describe('DOMAIN validation (validate-domain.sh)', () => {
  it.each([
    'clario.example.com',
    'a.io',
    'my-app.example.co.uk',
    '203-0-113-5.sslip.io',
    'a'.repeat(63) + '.com',
  ])('accepts %s', (h) => {
    expect(valid(h)).toBe(true);
  });

  it.each([
    '',
    'localhost',
    '-bad.example.com',
    'bad-.example.com',
    'a..b.com',
    '.example.com',
    'example.com.',
    'exa_mple.com',
    'exa mple.com',
    'https://example.com',
    'example.com/path',
    'example.com;rm -rf',
    'a#b.example.com',
    'a&b.example.com',
    'a\\b.example.com',
    'a|b.example.com',
    '203.0.113.5',
    'a.123',
    'a'.repeat(64) + '.com',
    `${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.${'e'.repeat(20)}.com`,
  ])('rejects %j', (h) => {
    expect(valid(h)).toBe(false);
  });
});

describe('setup.sh', () => {
  const s = read('setup.sh');

  it('has valid bash syntax', () => {
    expect(() => execFileSync('bash', ['-n', `${dir}/setup.sh`])).not.toThrow();
  });

  it('defaults to SSH deploy key and rejects credentials in REPO_URL', () => {
    expect(s).toContain('REPO_URL="${REPO_URL:-git@github.com:gajit9147-dev/Clario.git}"');
    expect(s).toContain('IdentitiesOnly=yes');
    expect(s).toMatch(/REPO_URL must not contain credentials/);
    expect(s).not.toMatch(/ghp_|github_pat_|x-access-token/);
  });

  it('starts the clario service only after ufw is enabled so port 4000 is never exposed', () => {
    expect(s.indexOf('systemctl enable --now clario')).toBeGreaterThan(
      s.indexOf('ufw --force enable'),
    );
  });

  it('enables and verifies ufw (SSH, 80, 443) before requesting the certificate', () => {
    const enable = s.indexOf('ufw --force enable');
    const verify = s.indexOf("grep -q '^Status: active'");
    const certbot = s.indexOf('certbot certonly');
    expect(enable).toBeGreaterThan(-1);
    expect(verify).toBeGreaterThan(enable);
    expect(certbot).toBeGreaterThan(verify);
    expect(s.indexOf('ufw allow "${p}/tcp"')).toBeLessThan(enable);
    expect(s.indexOf('ufw allow 80/tcp')).toBeLessThan(enable);
    expect(s.indexOf('ufw allow 443/tcp')).toBeLessThan(enable);
    expect(s).not.toMatch(/ufw allow 4000/);
  });

  it('validates DOMAIN before it is used in sed templates', () => {
    expect(s.indexOf('is_valid_dns_hostname "$DOMAIN"')).toBeLessThan(
      s.indexOf('sed "s#__DOMAIN__'),
    );
  });
});

describe('nginx config', () => {
  const conf = read('nginx-clario.conf');
  const [httpBlock, httpsBlock] = conf.split(/\n(?=server \{)/).slice(1, 3);

  it('sets HSTS in the HTTPS block only, without includeSubDomains or preload', () => {
    expect(httpsBlock).toContain('listen 443 ssl');
    expect(httpsBlock).toMatch(/add_header Strict-Transport-Security "max-age=\d+" always;/);
    expect(httpBlock).not.toMatch(/add_header Strict-Transport-Security/);
    expect(httpsBlock).not.toMatch(/add_header Strict[^\n]*(includeSubDomains|preload)/);
  });

  it('sends security headers with the static app and keeps HSTS in that location', () => {
    if (httpsBlock === undefined) {
      throw new Error('HTTPS server block not found');
    }
    const staticLocation = httpsBlock.slice(httpsBlock.indexOf('location / {'));
    for (const header of [
      'Strict-Transport-Security',
      'X-Content-Type-Options "nosniff"',
      'X-Frame-Options "DENY"',
      'Referrer-Policy',
      'Content-Security-Policy',
    ]) {
      expect(staticLocation).toContain(`add_header ${header}`.replace(/ "nosniff"| "DENY"/, ''));
    }
    expect(staticLocation).toContain("frame-ancestors 'none'");
    expect(staticLocation).toContain("object-src 'none'");
    expect(httpsBlock).toContain('server_tokens off;');
    // The API location must not duplicate headers Helmet already sets.
    const apiLocation = httpsBlock.slice(
      httpsBlock.indexOf('location /api/ {'),
      httpsBlock.indexOf('location / {'),
    );
    expect(apiLocation).not.toContain('add_header');
  });

  it('is compatible with Ubuntu 24.04 nginx 1.24 (no standalone "http2 on;", which needs 1.25.1+)', () => {
    for (const f of ['nginx-clario.conf', 'nginx-bootstrap.conf']) {
      expect(read(f)).not.toMatch(/^\s*http2\s+(on|off)\s*;/m);
    }
    expect(httpsBlock).toMatch(/listen 443 ssl http2;/);
    expect(httpsBlock).toMatch(/listen \[::\]:443 ssl http2;/);
  });

  it('redirects HTTP to HTTPS and keeps SPA fallback and /api/ proxy', () => {
    expect(httpBlock).toContain('return 301 https://$host$request_uri');
    expect(httpsBlock).toContain('try_files $uri $uri/ /index.html');
    expect(httpsBlock).toContain('location /api/');
    expect(httpsBlock).toContain('proxy_pass http://127.0.0.1:4000');
  });
});

describe('docs', () => {
  it('README documents deploy key, firewall order and HSTS', () => {
    const r = read('README.md');
    expect(r).toMatch(/deploy key/i);
    expect(r).toMatch(/read-only/i);
    expect(r).toMatch(/ufw/i);
    expect(r).toMatch(/HSTS/);
  });
});

describe('systemd unit hardening', () => {
  const unit = read('clario.service');

  it.each([
    'NoNewPrivileges=true',
    'PrivateTmp=true',
    'ProtectKernelTunables=true',
    'ProtectControlGroups=true',
    'RestrictSUIDSGID=true',
    'CapabilityBoundingSet=\n',
    'User=clario',
    'MemoryMax=',
  ])('contains %s', (directive) => {
    expect(unit).toContain(directive);
  });

  it('runs as a non-root user with no secrets inline', () => {
    expect(unit).not.toMatch(/^Environment=.*(KEY|TOKEN|SECRET)/im);
    expect(unit).toContain('EnvironmentFile=/etc/clario/clario.env');
  });
});
