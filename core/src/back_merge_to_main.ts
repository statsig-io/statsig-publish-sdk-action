import { execFileSync } from 'child_process';
import KongOctokit from './kong_octokit';
import { SimpleGit, simpleGit } from 'simple-git';
import { createGitRepoUrl } from './helpers';
import { ActionArgs } from './release';

export default async function backMergeToMain(args: ActionArgs) {
  // Only act on rc branch publishes
  if (args.fromBranch !== 'rc') {
    console.log('Not a rc branch publish, skipping back-merge to main');
    return;
  }

  const token = await KongOctokit.token();
  const git: SimpleGit = simpleGit();
  const dir = process.cwd() + '/private-sdk-back-merge';

  await git
    .clone(createGitRepoUrl(token, args.privateRepo), dir)
    .then(() =>
      git
        .cwd(dir)
        .addConfig('user.name', 'statsig-kong[bot]')
        .addConfig('user.email', 'statsig-kong[bot]@users.noreply.github.com')
    );

  console.log('Fetching all and checking out main');
  await git.fetch('origin');
  await git.checkout('main');
  await git.pull('origin', 'main');

  execFileSync('pnpm', ['install', '--dir', 'cli'], {
    cwd: dir,
    stdio: 'inherit'
  });

  if (!/^v?[0-9][0-9A-Za-z.+-]*$/.test(args.version)) {
    throw new Error('Invalid release version');
  }
  const tagToBump = generateTagToBump(args.version);
  execFileSync('./tore', ['bump-version', tagToBump, '--create-branch'], {
    cwd: dir,
    stdio: 'inherit'
  });

  console.log('Merging release branch back to main');
  execFileSync('./tore', ['merge-to-main'], { cwd: dir, stdio: 'inherit' });
}

function generateTagToBump(tag: string) {
  if (tag.startsWith('v')) {
    tag = tag.substring(1);
  }

  const rcMatch = tag.match(/^(.*)-rc\.(\d+)$/);
  if (rcMatch) {
    // if tag is rc, just increment rc number
    const base = rcMatch[1];
    const rcNumber = parseInt(rcMatch[2], 10) + 1;
    return `${base}-rc.${rcNumber}`;
  } else {
    // if tag is not rc, add rc.1
    return `${tag}-rc.1`;
  }
}
