import { WebhookPayload } from '@actions/github/lib/interfaces';

export type PreparedFiles = {
  repository: string;
  branch: string;
  sha: string;
  files: { path: string; content: string }[];
};

export function preparationContext(
  payload: WebhookPayload
): Omit<PreparedFiles, 'files'> {
  const repository = payload.repository?.full_name;
  const branch = payload.pull_request?.head?.ref;
  const sha = payload.pull_request?.head?.sha;
  if (
    typeof repository !== 'string' ||
    !repository.startsWith('statsig-io/') ||
    payload.pull_request?.head?.repo?.full_name !== repository ||
    typeof branch !== 'string' ||
    !/^(releases|betas)\/[A-Za-z0-9._/-]+$/.test(branch) ||
    typeof sha !== 'string' ||
    !/^[a-f0-9]{40}$/.test(sha)
  ) {
    throw new Error(
      'Preparation requires a same-repository release pull request'
    );
  }
  return { repository, branch, sha };
}

export function supportedPath(repo: string, path: string): boolean {
  if (
    typeof path !== 'string' ||
    path
      .split('/')
      .some(p => !p || p === '.' || p === '..' || p.startsWith('.')) ||
    /[\\\x00-\x1f\x7f]/.test(path)
  )
    return false;
  if (repo === 'private-js-client-monorepo') {
    return (
      path === 'package.json' ||
      path === 'pnpm-lock.yaml' ||
      path === 'packages/client-core/src/StatsigMetadata.ts' ||
      /^packages\/[^/]+\/package\.json$/.test(path)
    );
  }
  if (repo === 'private-statsig-server-core') {
    return /(^|\/)(package\.json|gradle\.properties|Cargo\.lock|Cargo\.toml|statsig_metadata\.rs|post-install\.php|Directory\.Build\.props|main\.go|mix\.exs|CMakeLists\.txt)$/.test(
      path
    );
  }
  return [
    'package-lock.json',
    'pnpm-lock.yaml',
    'yarn.lock',
    'src/SDKVersion.ts'
  ].includes(path);
}

export function validatePreparedFiles(
  value: unknown,
  payload: WebhookPayload
): PreparedFiles {
  const expected = preparationContext(payload);
  const data = value as PreparedFiles;
  const repo = payload.repository!.name;
  if (
    !data ||
    data.repository !== expected.repository ||
    data.branch !== expected.branch ||
    data.sha !== expected.sha ||
    !Array.isArray(data.files) ||
    data.files.length > 500
  ) {
    throw new Error('Prepared manifest does not match the pull request');
  }
  const seen = new Set<string>();
  let bytes = 0;
  for (const file of data.files) {
    if (
      !file ||
      !supportedPath(repo, file.path) ||
      seen.has(file.path) ||
      typeof file.content !== 'string' ||
      Buffer.from(file.content, 'base64').toString('base64') !== file.content
    ) {
      throw new Error('Unexpected prepared file');
    }
    seen.add(file.path);
    bytes += file.content.length;
  }
  if (bytes > 20 * 1024 * 1024)
    throw new Error('Prepared files exceed size limit');
  return data;
}
