import * as core from '@actions/core';
import { WebhookPayload } from '@actions/github/lib/interfaces';
import { execFileSync, spawnSync } from 'child_process';
import { lstatSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { identifyPackageManager } from './js_package_manager_helpers';
import {
  preparationContext,
  supportedPath,
  PreparedFiles
} from './prepared_files';
import { applyPreparedFiles } from './apply_prepared_files';
import { SkipActionError } from './types';

const npmRepos = new Set([
  'test-sdk-repo-private',
  'private-js-client-sdk',
  'private-js-lite',
  'private-node-js-server-sdk',
  'private-node-js-lite-server-sdk',
  'private-react-sdk',
  'private-react-native',
  'private-statsig-ai-node',
  'wizard'
]);

// Catch persisted checkout authentication before starting any package command.
// Git filters locally and its output is discarded, even on errors.
function checkCheckout(dir: string): void {
  for (const pattern of [
    [
      '^http(\\..*)?\\.extraheader$|^credential(\\..*)?\\.helper$|^core\\.sshcommand$'
    ],
    ['^remote\\..*\\.(push)?url$', '^[Hh][Tt][Tt][Pp][Ss]?://[^/]*@']
  ]) {
    const result = spawnSync(
      'git',
      ['config', '--local', '--includes', '--get-regexp', ...pattern],
      { cwd: dir, stdio: 'ignore' }
    );
    // git config returns 1 when no matching configuration was found.
    if (result.status !== 1) {
      throw new Error(
        'Generate requires a checkout with persist-credentials: false'
      );
    }
  }
}

export async function prepareForRelease(payload: WebhookPayload) {
  const repo = payload.repository?.name;
  if (
    !repo ||
    (!npmRepos.has(repo) &&
      repo !== 'private-js-client-monorepo' &&
      repo !== 'private-statsig-server-core')
  ) {
    throw new SkipActionError('Prepare not required for this repository');
  }
  const context = preparationContext(payload);
  const mode = core.getInput('prepare-mode');
  if (!['generate', 'apply'].includes(mode)) {
    throw new Error(
      'Preparation requires separate generate and apply jobs; see README'
    );
  }
  const manifest = core.getInput('prepare-manifest', { required: true });
  if (mode === 'apply') {
    await applyPreparedFiles(payload, manifest);
    return;
  }
  // These checks catch a misconfigured caller before any SDK code is started.
  if (
    [
      'kong-private-key',
      'npm-token',
      'pypi-token',
      'pypi-beta-token',
      'rubygems-key',
      'cargo-token'
    ].some(name => core.getInput(name)) ||
    process.env.ACTIONS_ID_TOKEN_REQUEST_URL ||
    process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN ||
    [
      'GH_APP_PRIVATE_KEY',
      'KONG_GH_APP_PRIVATE_KEY',
      'GH_TOKEN',
      'GITHUB_TOKEN',
      'NODE_AUTH_TOKEN',
      'NPM_TOKEN',
      'OPENSSL_PRIVATE_KEY'
    ].some(name => process.env[name])
  ) {
    throw new Error(
      'Generate must run in a job without release credentials or OIDC'
    );
  }
  const dir = core.getInput('prepare-directory') || process.cwd();
  checkCheckout(dir);
  const git = (args: string[]) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  if (git(['rev-parse', 'HEAD']).trim() !== context.sha) {
    throw new Error('Checkout does not match the pull request head');
  }
  // Snapshot tracked, supported files before running any package commands.
  const paths = git(['ls-files', '-z'])
    .split('\0')
    .filter(p => p && supportedPath(repo, p));
  const originals = new Map(paths.map(p => [p, readFileSync(join(dir, p))]));
  const run = (command: string, args: string[]) =>
    execFileSync(command, args, { cwd: dir, stdio: 'inherit' });
  if (repo === 'private-js-client-monorepo') {
    run('pnpm', ['install']);
    run('pnpm', ['exec', 'nx', 'run', 'statsig:sync-version']);
  } else if (repo === 'private-statsig-server-core') {
    run('pnpm', ['install', '--dir', 'cli']);
    run('./tore', ['sync-version']);
  } else {
    run(await identifyPackageManager(dir), ['install']);
  }
  if (repo === 'private-statsig-server-core') {
    const changed = git(['diff', '--name-only', '-z', 'HEAD']).split('\0');
    const untracked = git([
      'ls-files',
      '--others',
      '--exclude-standard',
      '-z'
    ]).split('\0');
    if (
      [...changed, ...untracked].some(
        path => path && !supportedPath(repo, path)
      )
    ) {
      throw new Error('More files changed than expected');
    }
  }
  const files: PreparedFiles['files'] = [];
  for (const path of paths) {
    if (!lstatSync(join(dir, path)).isFile()) {
      throw new Error('Prepared files must be regular files');
    }
    const content = readFileSync(join(dir, path));
    if (!content.equals(originals.get(path)!)) {
      files.push({ path, content: content.toString('base64') });
    }
  }
  const result: PreparedFiles = { ...context, files };
  writeFileSync(manifest, JSON.stringify(result));
  core.info(`Prepared ${files.length} files`);
}
