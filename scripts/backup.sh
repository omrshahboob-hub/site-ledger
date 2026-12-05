#!/bin/sh
# Daily backup of the database and uploaded files. Keeps the last 14 copies.
# Cron example (every night at 2:00):  0 2 * * * /path/to/site-ledger/scripts/backup.sh
set -e
cd "$(dirname "$0")/.."
DEST=${BACKUP_DIR:-./backups}
mkdir -p "$DEST"
STAMP=$(date +%Y-%m-%d_%H%M)
# safe copy of the live SQLite database
JS="const s=require('node:sqlite');s.backup(new s.DatabaseSync(process.argv[1]+'/siteledger.db'),process.argv[1]+'/backup.db').then(()=>console.log('db ok'))"
docker compose exec -T app node --disable-warning=ExperimentalWarning -e "$JS" /data 2>/dev/null \
  || node --disable-warning=ExperimentalWarning -e "$JS" ./data
tar -czf "$DEST/siteledger_$STAMP.tar.gz" -C ./data backup.db uploads
rm -f ./data/backup.db
ls -1t "$DEST"/siteledger_*.tar.gz | tail -n +15 | xargs -r rm -f
echo "Backup saved: $DEST/siteledger_$STAMP.tar.gz"
