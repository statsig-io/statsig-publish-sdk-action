const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

const target = require.resolve('../lib/publishers/publish_npm');
const token = 'npm_syntheticSecret123';
const calls = [];
let runCommand = () => '';

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (parent?.filename === target) {
    if (request === '@actions/core') {
      return { getInput: () => token };
    }
    if (request === 'child_process') {
      return {
        execFileSync: (file, args, options) => {
          calls.push({ file, args, options });
          return runCommand(file, args, options);
        }
      };
    }
    if (request === '../js_package_manager_helpers') {
      return { identifyPackageManager: async () => 'npm' };
    }
    if (request === '../helpers') {
      return { hasOIDCEnv: () => false };
    }
  }
  return originalLoad.call(this, request, parent, isMain);
};
const publishToNPM = require(target).default;
Module._load = originalLoad;

async function captureOutput(action) {
  const output = { stdout: '', stderr: '' };
  const originalStdout = process.stdout.write;
  const originalStderr = process.stderr.write;
  process.stdout.write = function (chunk, encoding, callback) {
    output.stdout += String(chunk);
    const done = typeof encoding === 'function' ? encoding : callback;
    if (done) done();
    return true;
  };
  process.stderr.write = function (chunk, encoding, callback) {
    output.stderr += String(chunk);
    const done = typeof encoding === 'function' ? encoding : callback;
    if (done) done();
    return true;
  };
  try {
    await action();
  } finally {
    process.stdout.write = originalStdout;
    process.stderr.write = originalStderr;
  }
  return output;
}

test('npm publishing never prints its token on success', async () => {
  calls.length = 0;
  runCommand = () => `command output: ${token}`;
  const output = await captureOutput(() =>
    publishToNPM({ workingDir: '/tmp/sdk', repo: 'js-client', isStable: false })
  );

  assert.deepEqual(
    calls.map(({ file, args }) => [file, args]),
    [
      ['npm', ['install']],
      ['npm', ['config', 'set', '//registry.npmjs.org/:_authToken', token]],
      ['npm', ['publish']]
    ]
  );
  assert(
    calls.every(
      ({ options }) => options.cwd === '/tmp/sdk' && options.encoding === 'utf8'
    )
  );
  assert.match(output.stdout, /\[Configure npm registry\] Done/);
  assert.doesNotMatch(output.stdout + output.stderr, new RegExp(token));
});

test('npm config failure redacts the token from output and the thrown error', async () => {
  calls.length = 0;
  runCommand = () => {
    if (calls.length === 2) {
      const error = new Error(
        `Command failed: npm config set ${token}\nstderr: ${token}`
      );
      error.stderr = Buffer.from(`stderr: ${token}`);
      error.stdout = Buffer.from(`stdout: ${token}`);
      error.status = 7;
      throw error;
    }
    return `command output: ${token}`;
  };

  let thrown;
  const output = await captureOutput(async () => {
    try {
      await publishToNPM({
        workingDir: '/tmp/sdk',
        repo: 'js-client',
        isStable: false
      });
    } catch (error) {
      thrown = error;
      console.error(error);
    }
  });

  assert.equal(calls.length, 2);
  assert.equal(thrown.status, 7);
  assert.match(thrown.message, /\[REDACTED\]/);
  assert.doesNotMatch(
    output.stdout + output.stderr + thrown.stack,
    new RegExp(token)
  );
});
