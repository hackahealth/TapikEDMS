#!/bin/bash
# daily backup of data + archive (keeps 14 days) — installed to /etc/cron.daily
D=/var/backups/tapik; mkdir -p $D
tar -czf $D/tapik-$(date +%Y%m%d).tar.gz -C /opt/tapik data Archive 2>/dev/null
find $D -name 'tapik-*.tar.gz' -mtime +14 -delete
