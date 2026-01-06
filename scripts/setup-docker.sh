
#!/usr/bin/env bash
set -euo pipefail

# Usage: sudo ./scripts/setup-docker.sh <domain> <email> [--install-cron]
# Example: sudo ./scripts/setup-docker.sh happytrack.cypherweb.dev admin@example.com --install-cron

DOMAIN=${1:-happytrack.cypherweb.dev}
EMAIL=${2:-admin@${DOMAIN#*.}}
INSTALL_CRON=false
if [[ "${3:-}" = "--install-cron" ]]; then
  INSTALL_CRON=true
fi

REPO_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
COMPOSE_CMD="docker compose"
if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is not installed. Please install Docker first." >&2
  exit 1
fi

# prefer `docker compose` plugin if available, else fallback to docker-compose
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  COMPOSE_CMD="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE_CMD="docker-compose"
else
  echo "Docker Compose not found (neither 'docker compose' nor 'docker-compose'). Install it and retry." >&2
  exit 1
fi

# 1) Ensure directories for certbot webroot exist
mkdir -p "$REPO_ROOT/nginx/docker"
mkdir -p "$REPO_ROOT/certbot-etc"
mkdir -p "$REPO_ROOT/certbot-var"

# 2) Create minimal files if missing
if [ ! -f "$REPO_ROOT/nginx/docker/happytrack.conf" ]; then
  echo "Missing nginx docker conf; please ensure $REPO_ROOT/nginx/docker/happytrack.conf exists" >&2
  exit 1
fi

# 3) Start the stack (build app image)
cd "$REPO_ROOT"

# If system nginx is running on the host, don't start the docker nginx (port conflict).
SYSTEM_NGINX=false
if command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet nginx 2>/dev/null; then
  SYSTEM_NGINX=true
fi

if [ "$SYSTEM_NGINX" = true ]; then
  echo "Detected system nginx running. Starting only the app container and providing system nginx vhost instructions."
  $COMPOSE_CMD up -d --build app || true

  echo "\nCopy the system nginx vhost template to /etc/nginx/sites-available and reload nginx (run as root):"
  echo "sudo cp $REPO_ROOT/nginx/system/happytrack.cypherweb.dev.conf /etc/nginx/sites-available/happytrack.cypherweb.dev"
  echo "sudo ln -s /etc/nginx/sites-available/happytrack.cypherweb.dev /etc/nginx/sites-enabled/ || true"
  echo "sudo nginx -t && sudo systemctl reload nginx"

  echo "\nThen obtain the certificate on the host (example):"
  echo "sudo certbot --nginx -d $DOMAIN -m $EMAIL --agree-tos --no-eff-email"

  echo "\nAfter cert issuance verify HTTPS: https://$DOMAIN"
  exit 0
fi

# Otherwise start the docker nginx and app as before
$COMPOSE_CMD up -d --build nginx app || true

# wait a bit to let nginx start and serve the ACME challenge webroot
sleep 6

# 4) Obtain certificate with certbot using webroot
echo "Requesting certificate for $DOMAIN using webroot /var/www/letsencrypt"
$COMPOSE_CMD run --rm certbot certbot certonly --webroot -w /var/www/letsencrypt -d "$DOMAIN" -m "$EMAIL" --agree-tos --no-eff-email --non-interactive || {
  echo "Certbot issuance failed. Check DNS (A record), nginx logs and that port 80 is reachable." >&2
  echo "Inspect certbot logs: $COMPOSE_CMD logs --tail 200 certbot" >&2
  exit 1
}

# 5) Reload nginx to pick up certificate
$COMPOSE_CMD exec nginx nginx -s reload || echo "nginx reload failed; you may need to reload manually"

# 6) Optionally install cron for automatic renewals (runs twice daily)
if [ "$INSTALL_CRON" = true ]; then
  echo "Installing cron job for certificate renewal (twice daily)..."
  CRON_CMD="0 */12 * * * cd $REPO_ROOT && $COMPOSE_CMD run --rm certbot renew --webroot -w /var/www/letsencrypt --deploy-hook '$COMPOSE_CMD exec nginx nginx -s reload' >> /var/log/letsencrypt-renew.log 2>&1"
  (crontab -l 2>/dev/null; echo "$CRON_CMD") | crontab - || echo "Failed to install crontab (permission issue?)"
  echo "Cron installed: $CRON_CMD"
else
  echo "Skipping automatic cron install. Consider adding a renewal cron or systemd timer. Example:
  0 */12 * * * cd $REPO_ROOT && $COMPOSE_CMD run --rm certbot renew --webroot -w /var/www/letsencrypt --deploy-hook '$COMPOSE_CMD exec nginx nginx -s reload' >> /var/log/letsencrypt-renew.log 2>&1"
fi

echo "Setup complete. Verify HTTPS: https://$DOMAIN"
