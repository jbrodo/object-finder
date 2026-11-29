import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { fileURLToPath } from 'node:url';
import { resolvePath } from './serve.js';

const ROOT = fileURLToPath(new URL('.', import.meta.url));

test('the local server serves files inside web/ only', () => {
  assert.equal(resolvePath('/'), ROOT + 'index.html');
  assert.equal(resolvePath('/app.js?v=1'), ROOT + 'app.js');
  for (const bad of ['/../README.md', '/%2e%2e/README.md', '/.env', '/node_modules/x.js', '/%E0%A4%A']) assert.equal(resolvePath(bad), null, bad);
});
