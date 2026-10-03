#!/bin/bash
# TAPIK Online — installer for Ubuntu 22.04/24.04 (run as root on the VPS)
# usage:  sudo bash deploy/install-ubuntu.sh dcc.example.ir you@example.com
set -e
DOMAIN="$1"; EMAIL="$2"
[ -z "$DOMAIN" ] && { echo "usage: sudo bash deploy/install-ubuntu.sh <domain> <email>"; exit 1; }
SRC="$(cd "$(dirname "$0")/.." && pwd)"
DEST=/opt/tapik
apt-get update
apt-get install -y nginx certbot python3-certbot-nginx rsync curl poppler-utils
NODEV=$(node -v 2>/dev/null | sed 's/v//;s/\..*//'); NODEV=${NODEV:-0}
if [ "$NODEV" -lt 18 ]; then apt-get install -y nodejs || true; NODEV=$(node -v 2>/dev/null | sed 's/v//;s/\..*//'); NODEV=${NODEV:-0}; fi
if [ "$NODEV" -lt 18 ]; then snap install node --classic --channel=20/stable || (curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs); fi
NODE=$(command -v node || echo /snap/bin/node)
$NODE -e 'if(+process.versions.node.split(".")[0]<18){console.error("Node.js >= 18 required");process.exit(1)}'
id tapik >/dev/null 2>&1 || useradd --system --home "$DEST" --shell /usr/sbin/nologin tapik
mkdir -p "$DEST"
rsync -a --exclude data "$SRC"/ "$DEST"/
mkdir -p "$DEST/data" "$DEST/Archive"
chown -R tapik:tapik "$DEST"
sed "s#/usr/bin/node#$NODE#" "$DEST/deploy/tapik.service" > /etc/systemd/system/tapik.service
sed "s/__DOMAIN__/$DOMAIN/g" "$DEST/deploy/nginx-tapik.conf" > /etc/nginx/sites-available/tapik
ln -sf /etc/nginx/sites-available/tapik /etc/nginx/sites-enabled/tapik
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
systemctl daemon-reload && systemctl enable --now tapik
sleep 2
if [ -n "$EMAIL" ]; then certbot --nginx -d "$DOMAIN" -m "$EMAIL" --agree-tos --non-interactive --redirect || echo "HTTPS certificate failed — check DNS of $DOMAIN, then run: certbot --nginx -d $DOMAIN"; fi
cp "$DEST/deploy/backup.sh" /etc/cron.daily/tapik-backup && chmod +x /etc/cron.daily/tapik-backup
echo
echo "================================================================"
echo " TAPIK Online is running:  https://$DOMAIN/"
[ -f "$DEST/data/INITIAL-ADMIN-PASSWORD.txt" ] && cat "$DEST/data/INITIAL-ADMIN-PASSWORD.txt"
echo "================================================================"
