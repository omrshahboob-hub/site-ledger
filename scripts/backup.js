'use strict';
// Make a backup now (also runs automatically every BACKUP_EVERY_HOURS): npm run backup
const BK = require('../lib/backup');
const D = require('../lib/db');
BK.makeBackup().then(n => { console.log('Saved', n, 'in', require('path').join(D.DATA, 'backups')); return D.pool.end(); })
  .catch(e => { console.error(e.message); process.exit(1); });
