import * as core from '@actions/core';
import { PublishActionArgs } from './action_args';
import {
  execFileSync,
  ExecFileSyncOptionsWithStringEncoding
} from 'child_process';
import { identifyPackageManager } from '../js_package_manager_helpers';
import { hasOIDCEnv } from '../helpers';

export default async function publishToNPM(args: PublishActionArgs) {
  const NPM_TOKEN = (core.getInput('npm-token') ?? '').trim();
  if (!hasOIDCEnv() && NPM_TOKEN === '') {
    throw new Error('Call to NPM Publish without settng npm-token');
  }
  if (NPM_TOKEN && !/^[A-Za-z0-9_./+~=-]+$/.test(NPM_TOKEN)) {
    throw new Error('Invalid npm-token input');
  }

  const pkgManager = await identifyPackageManager(args.workingDir);
  const provenanceArgs =
    args.repo === 'statsig-ai-node' ? ['--provenance'] : [];

  const commands: [string, string[]][] = [
    [pkgManager, ['install']],
    [
      'npm',
      NPM_TOKEN
        ? ['config', 'set', '//registry.npmjs.org/:_authToken', NPM_TOKEN]
        : ['config', 'set', '//registry.npmjs.org/']
    ],
    args.repo === 'wizard'
      ? ['pnpm', ['publish', '-r']]
      : args.isStable
      ? ['npm', ['publish', '--tag', 'stable', ...provenanceArgs]]
      : ['npm', ['publish', ...provenanceArgs]]
  ];

  const opts: ExecFileSyncOptionsWithStringEncoding = {
    cwd: args.workingDir,
    encoding: 'utf8'
  };

  for (const [file, commandArgs] of commands) {
    const command = [file, ...commandArgs].join(' ');
    console.log(`[${command}] Executing...`);
    const result = execFileSync(file, commandArgs, opts);
    console.log(`[${command}] Done`, result);
  }

  console.log('🎉 NPM Done!');
}
