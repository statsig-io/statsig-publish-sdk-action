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

  const commands: [string, string, string[]][] = [
    ['Install dependencies', pkgManager, ['install']],
    [
      'Configure npm registry',
      'npm',
      NPM_TOKEN
        ? ['config', 'set', '//registry.npmjs.org/:_authToken', NPM_TOKEN]
        : ['config', 'set', '//registry.npmjs.org/']
    ],
    args.repo === 'wizard'
      ? ['Publish packages', 'pnpm', ['publish', '-r']]
      : args.isStable
      ? [
          'Publish packages',
          'npm',
          ['publish', '--tag', 'stable', ...provenanceArgs]
        ]
      : ['Publish packages', 'npm', ['publish', ...provenanceArgs]]
  ];

  const opts: ExecFileSyncOptionsWithStringEncoding = {
    cwd: args.workingDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  };

  for (const [label, file, commandArgs] of commands) {
    console.log('[%s] Executing...', label);
    try {
      const result = execFileSync(file, commandArgs, opts);
      console.log('[%s] Done', label, redactToken(result, NPM_TOKEN));
    } catch (error) {
      if (typeof error === 'object' && error !== null) {
        const { stdout, stderr } = error as {
          stdout?: string | Buffer;
          stderr?: string | Buffer;
        };
        if (stdout) {
          console.log(
            '[%s] stdout:',
            label,
            redactToken(String(stdout), NPM_TOKEN)
          );
        }
        if (stderr) {
          console.error(
            '[%s] stderr:',
            label,
            redactToken(String(stderr), NPM_TOKEN)
          );
        }
      }
      const message = error instanceof Error ? error.message : String(error);
      const safeError = new Error(
        `${label} failed: ${redactToken(message, NPM_TOKEN)}`
      );
      if (
        typeof error === 'object' &&
        error !== null &&
        'status' in error &&
        typeof error.status === 'number'
      ) {
        Object.assign(safeError, { status: error.status });
      }
      throw safeError;
    }
  }

  console.log('🎉 NPM Done!');
}

function redactToken(text: string, token: string): string {
  return token ? text.split(token).join('[REDACTED]') : text;
}
