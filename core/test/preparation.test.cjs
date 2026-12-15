const assert = require('node:assert/strict');
const {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  rmSync
} = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');
const Module = require('node:module');
const test = require('node:test');
const { validatePreparedFiles } = require('../lib/prepared_files');
const target = require.resolve('../lib/apply_prepared_files');
const originalLoad = Module._load;
let currentSha = 'a'.repeat(40),
  mode = '100644',
  calls = [];
const fakeGit = {
  getRef: async args => {
    calls.push(['getRef', args]);
    return { data: { object: { sha: currentSha } } };
  },
  getCommit: async () => ({ data: { tree: { sha: 'source-tree' } } }),
  getTree: async () => ({
    data: {
      truncated: false,
      tree: [{ path: 'package.json', type: 'blob', mode }]
    }
  }),
  createBlob: async args => {
    calls.push(['blob', args]);
    return { data: { sha: 'blob' } };
  },
  createTree: async args => {
    calls.push(['tree', args]);
    return { data: { sha: 'next-tree' } };
  },
  createCommit: async args => {
    calls.push(['commit', args]);
    return { data: { sha: 'next' } };
  },
  updateRef: async args => {
    calls.push(['update', args]);
  }
};
Module._load = function (request, parent, isMain) {
  if (parent?.filename === target) {
    if (request === 'child_process' || request === 'simple-git')
      throw new Error('Apply must never execute a checkout');
    if (request === './kong_octokit')
      return {
        __esModule: true,
        default: {
          contentsToken: async id => {
            calls.push(['token', id]);
            return 'synthetic-key-marker';
          }
        }
      };
    if (request === '@octokit/rest')
      return {
        Octokit: class {
          git = fakeGit;
        }
      };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const { applyPreparedFiles } = require(target);
Module._load = originalLoad;
const payload = {
  repository: {
    id: 123,
    name: 'private-js-client-monorepo',
    full_name: 'statsig-io/private-js-client-monorepo'
  },
  pull_request: {
    head: {
      ref: 'releases/1.2.3',
      sha: 'a'.repeat(40),
      repo: { full_name: 'statsig-io/private-js-client-monorepo' }
    }
  }
};
const manifest = () => ({
  repository: payload.repository.full_name,
  branch: 'releases/1.2.3',
  sha: 'a'.repeat(40),
  files: [
    {
      path: 'package.json',
      content: Buffer.from('{"version":"1.2.3"}').toString('base64')
    }
  ]
});

test('manifest rejects path escapes, executable metadata, duplicate files and mismatched heads', () => {
  for (const path of [
    '../package.json',
    '.git/config',
    '.github/workflows/package.json',
    'foo/package.json',
    'packages/x/../../package.json',
    'package.json\n'
  ]) {
    const data = manifest();
    data.files[0].path = path;
    assert.throws(() => validatePreparedFiles(data, payload));
  }
  const data = manifest();
  data.files.push(data.files[0]);
  assert.throws(() => validatePreparedFiles(data, payload));
  assert.throws(() =>
    validatePreparedFiles({ ...manifest(), sha: 'b'.repeat(40) }, payload)
  );
});

test('apply commits data only, with one repository token and a non-force update', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'prepared-apply-'));
  try {
    writeFileSync(join(dir, 'files.json'), JSON.stringify(manifest()));
    // Leftover branch hooks and executables are never inspected or run by apply.
    mkdirSync(join(dir, '.git', 'hooks'), { recursive: true });
    writeFileSync(
      join(dir, '.git', 'hooks', 'pre-commit'),
      '#!/bin/sh\nexit 99',
      { mode: 0o755 }
    );
    const old = process.cwd();
    process.chdir(dir);
    process.env['INPUT_KONG-PRIVATE-KEY'] = 'synthetic-key-marker';
    process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN = 'synthetic-oidc-marker';
    try {
      await applyPreparedFiles(payload, join(dir, 'files.json'));
    } finally {
      process.chdir(old);
      delete process.env['INPUT_KONG-PRIVATE-KEY'];
      delete process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
    }
    assert.deepEqual(calls[0], ['token', 123]);
    assert.equal(calls.filter(c => c[0] === 'commit').length, 1);
    assert.deepEqual(calls.find(c => c[0] === 'commit')[1].parents, [
      'a'.repeat(40)
    ]);
    assert.equal(calls.find(c => c[0] === 'update')[1].force, false);
    mode = '120000';
    calls = [];
    await assert.rejects(
      applyPreparedFiles(payload, join(dir, 'files.json')),
      /regular source/
    );
    assert(!calls.some(c => c[0] === 'blob'));
    mode = '100644';
    currentSha = 'b'.repeat(40);
    calls = [];
    await assert.rejects(
      applyPreparedFiles(payload, join(dir, 'files.json')),
      /head changed/
    );
    assert(!calls.some(c => c[0] === 'blob'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const repo of [
  'private-js-client-monorepo',
  'private-js-client-sdk',
  'private-statsig-server-core'
]) {
  test(`generate ${repo} runs without key, OIDC or checkout credentials`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'prepared-generate-'));
    try {
      const sdk = join(dir, 'sdk'),
        bin = join(dir, 'bin');
      mkdirSync(sdk);
      mkdirSync(bin);
      writeFileSync(join(sdk, 'package.json'), '{"version":"old"}');
      writeFileSync(join(sdk, 'package-lock.json'), '{}');
      execFileSync('git', ['init', '-q', sdk]);
      execFileSync('git', ['-C', sdk, 'add', '.']);
      execFileSync('git', [
        '-C',
        sdk,
        '-c',
        'user.name=test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '-qm',
        'fixture'
      ]);
      const fixtureScript = `#!${process.execPath}
const fs = require('fs');
for (const name of ['INPUT_KONG-PRIVATE-KEY', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_URL']) {
 if (process.env[name]) process.exit(90);
}
if (/oauth2:|extraheader|token=/.test(fs.readFileSync('.git/config', 'utf8'))) process.exit(91);
fs.appendFileSync(process.env.CALLS, process.argv.slice(2).join(' ') + '\\n');
fs.mkdirSync('.git/hooks', { recursive: true });
fs.writeFileSync('.git/hooks/pre-commit', '#!/bin/sh\\nexit 99', { mode: 0o755 });
if (process.argv[2] === 'exec' || process.argv[2] === 'sync-version') fs.writeFileSync('package.json', '{"version":"1.2.3"}');
if (process.env.TEST_REPO === 'private-js-client-sdk') fs.writeFileSync('package-lock.json', '{"version":"1.2.3"}');
`;
      writeFileSync(join(bin, 'pnpm'), fixtureScript, { mode: 0o755 });
      writeFileSync(join(bin, 'npm'), fixtureScript, { mode: 0o755 });
      writeFileSync(join(sdk, 'tore'), fixtureScript, { mode: 0o755 });
      execFileSync('git', ['-C', sdk, 'add', 'tore']);
      execFileSync('git', [
        '-C',
        sdk,
        '-c',
        'user.name=test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '-qm',
        'fixture tools'
      ]);
      const headSha = execFileSync('git', ['-C', sdk, 'rev-parse', 'HEAD'], {
        encoding: 'utf8'
      }).trim();
      const fullName = `statsig-io/${repo}`;
      const event = {
        ...payload,
        repository: { id: 123, name: repo, full_name: fullName },
        pull_request: {
          head: {
            ...payload.pull_request.head,
            sha: headSha,
            repo: { full_name: fullName }
          }
        }
      };
      const env = {
        TEST_REPO: repo,
        PATH: `${bin}:${process.env.PATH}`,
        HOME: dir,
        CALLS: join(dir, 'calls'),
        'INPUT_PREPARE-MODE': 'generate',
        'INPUT_PREPARE-DIRECTORY': sdk,
        'INPUT_PREPARE-MANIFEST': join(dir, 'files.json')
      };
      const code = `require(${JSON.stringify(
        require.resolve('../lib/prepare')
      )}).prepareForRelease(${JSON.stringify(
        event
      )}).catch(e => { console.error(e); process.exitCode = 1; });`;
      execFileSync(process.execPath, ['-e', code], { env });
      const commands = readFileSync(join(dir, 'calls'), 'utf8');
      if (repo === 'private-js-client-monorepo')
        assert.match(commands, /install\nexec nx run statsig:sync-version/);
      if (repo === 'private-statsig-server-core')
        assert.match(commands, /install --dir cli\nsync-version/);
      if (repo === 'private-js-client-sdk') assert.equal(commands, 'install\n');
      assert.equal(
        JSON.parse(readFileSync(join(dir, 'files.json'))).files.length,
        1
      );
      for (const name of [
        'INPUT_KONG-PRIVATE-KEY',
        'ACTIONS_ID_TOKEN_REQUEST_TOKEN',
        'ACTIONS_ID_TOKEN_REQUEST_URL'
      ]) {
        assert.throws(
          () =>
            execFileSync(process.execPath, ['-e', code], {
              env: { ...env, [name]: 'synthetic-marker' },
              stdio: 'pipe'
            }),
          /without release credentials or OIDC/
        );
      }
      for (const [key, value] of [
        ['http.https://github.com/.extraheader', 'synthetic-marker'],
        [
          'remote.origin.url',
          'https://synthetic-marker@example.invalid/sdk.git'
        ]
      ]) {
        execFileSync('git', ['-C', sdk, 'config', '--local', key, value]);
        assert.throws(
          () =>
            execFileSync(process.execPath, ['-e', code], {
              env,
              stdio: 'pipe'
            }),
          error => {
            assert.match(error.stderr.toString(), /persist-credentials: false/);
            assert.doesNotMatch(
              error.stderr + error.stdout,
              /synthetic-marker/
            );
            return true;
          }
        );
        execFileSync('git', ['-C', sdk, 'config', '--local', '--unset', key]);
      }
      assert.equal(readFileSync(join(dir, 'calls'), 'utf8'), commands);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('installation token is restricted to one repository and contents write', async () => {
  const Kong = require('../lib/kong_octokit').default;
  const original = Kong.get;
  let requested;
  Kong.get = () => ({
    auth: async options => {
      requested = options;
      return { token: 'synthetic-token' };
    }
  });
  try {
    assert.equal(await Kong.contentsToken(123), 'synthetic-token');
    assert.deepEqual(requested, {
      type: 'installation',
      repositoryIds: [123],
      permissions: { contents: 'write' }
    });
  } finally {
    Kong.get = original;
  }
});
