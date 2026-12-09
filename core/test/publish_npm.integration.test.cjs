const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { delimiter, join } = require('node:path');
const test = require('node:test');

const token = 'npm_syntheticSecret123';
const publishHelper = require.resolve('../lib/publishers/publish_npm');

function runWithFakeNpm(failConfig) {
  const fixture = mkdtempSync(join(tmpdir(), 'publish-npm-test-'));
  const bin = join(fixture, 'bin');
  const sdk = join(fixture, 'sdk');
  mkdirSync(bin);
  mkdirSync(sdk);
  writeFileSync(join(sdk, 'package.json'), '{}');
  writeFileSync(join(sdk, 'package-lock.json'), '{}');
  writeFileSync(
    join(bin, 'npm'),
    `#!/usr/bin/env node
process.stdout.write('stdout: ' + process.env.FAKE_NPM_TOKEN + '\\n');
process.stderr.write('stderr: ' + process.env.FAKE_NPM_TOKEN + '\\n');
if (process.env.FAKE_NPM_FAIL_CONFIG === '1' && process.argv[2] === 'config') {
  process.exitCode = 17;
}
`,
    { mode: 0o755 }
  );

  try {
    return spawnSync(
      process.execPath,
      [
        '-e',
        `const publish = require(process.env.PUBLISH_HELPER).default;
publish({ workingDir: process.env.SDK_DIR, repo: 'js-client', isStable: false })
  .catch(error => { console.error(error); process.exitCode = 1; });`
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${bin}${delimiter}${process.env.PATH}`,
          'INPUT_NPM-TOKEN': token,
          FAKE_NPM_TOKEN: token,
          FAKE_NPM_FAIL_CONFIG: failConfig ? '1' : '0',
          PUBLISH_HELPER: publishHelper,
          SDK_DIR: sdk
        }
      }
    );
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}

test('real npm success keeps the token out of stdout and stderr', () => {
  const result = runWithFakeNpm(false);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout + result.stderr, /\[REDACTED\]/);
  assert.doesNotMatch(result.stdout + result.stderr, new RegExp(token));
});

test('real npm failure keeps the token out of stdout and stderr', () => {
  const result = runWithFakeNpm(true);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout + result.stderr, /\[REDACTED\]/);
  assert.doesNotMatch(result.stdout + result.stderr, new RegExp(token));
});
