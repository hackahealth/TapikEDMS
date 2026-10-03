#!/bin/bash
# update program files (keeps data and Archive):  sudo bash deploy/update.sh
set -e
SRC="$(cd "$(dirname "$0")/.." && pwd)"
rsync -a --exclude data --exclude Archive "$SRC"/ /opt/tapik/
chown -R tapik:tapik /opt/tapik
systemctl restart tapik && echo "updated."
