const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');
const target = require.resolve('../lib/release');
let allowed = '';
const pushes = [];
const releases = [];
const git = new Proxy({}, { get: (_, key) => (...args) => {
  if (key === 'then') return Promise.resolve().then(...args);
  if (key === 'push') pushes.push(args);
  return git;
}});
const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (parent?.filename === target) {
    if (request === '@actions/core') return { getInput: () => allowed, debug: () => {} };
    if (request === 'simple-git') return { simpleGit: () => git };
    if (request === './kong_octokit') return { __esModule: true, default: {
      token: async () => 'throwaway-token', get: () => ({ rest: { repos: {
        createRelease: async args => { releases.push(args); return { status: 201 }; }
      }}})
    }};
  }
  return originalLoad.call(this, request, parent, isMain);
};
const { syncReposAndCreateRelease } = require(target);
Module._load = originalLoad;
const payload = base => ({ repository: { name: 'private-js-client-monorepo' }, pull_request: {
  head: { ref: 'releases/1.2.3', sha: 'a'.repeat(40) }, base: { ref: base },
  merge_commit_sha: 'b'.repeat(40), merged: true, title: '[release] 1.2.3'
}});

test('main-only caller skips stable before any push or release', async () => {
  allowed = 'main'; pushes.length = releases.length = 0;
  await assert.rejects(syncReposAndCreateRelease(payload('stable')), /valid branch/);
  assert.equal(pushes.length + releases.length, 0);
});
test('default caller keeps stable publishing behavior', async () => {
  allowed = ''; pushes.length = releases.length = 0;
  await syncReposAndCreateRelease(payload('stable'));
  assert.equal(pushes.length, 2);
  assert.equal(releases.length, 1);
});
test('main releases still work and callers cannot expand the fixed bases', async () => {
  allowed = 'main'; pushes.length = releases.length = 0;
  await syncReposAndCreateRelease(payload('main'));
  assert.equal(pushes.length, 2);
  allowed = 'main,anything'; pushes.length = releases.length = 0;
  await assert.rejects(syncReposAndCreateRelease(payload('anything')), /only narrow/);
  assert.equal(pushes.length + releases.length, 0);
});
