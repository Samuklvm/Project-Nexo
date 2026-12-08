'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const temp = require('temp');

test('installer uses the security overrides pinned by the main app', () => {
  const root = require('../package.json');
  const installer = require('../installer-launcher/package.json');
  assert.deepEqual(installer.overrides, root.overrides);
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'installer-launcher', 'package-lock.json')), true);
});

test('temp cleanup supports async and sync cleanup with rimraf 6', async () => {
  temp.track();
  const asyncDir = temp.mkdirSync('nexo-installer-async-');
  fs.writeFileSync(path.join(asyncDir, 'probe'), 'test');
  await temp.cleanup();
  assert.equal(fs.existsSync(asyncDir), false);

  temp.track();
  const syncDir = temp.mkdirSync('nexo-installer-sync-');
  fs.writeFileSync(path.join(syncDir, 'probe'), 'test');
  temp.cleanupSync();
  assert.equal(fs.existsSync(syncDir), false);
});
