import * as core from '@actions/core';
import { WebhookPayload } from '@actions/github/lib/interfaces';
import { Octokit } from '@octokit/rest';
import { readFileSync, statSync } from 'fs';
import KongOctokit from './kong_octokit';
import { validatePreparedFiles } from './prepared_files';

// This module consumes data only. It never checks out or executes SDK files.
export async function applyPreparedFiles(
  payload: WebhookPayload,
  manifest: string
) {
  if (statSync(manifest).size > 21 * 1024 * 1024)
    throw new Error('Manifest exceeds size limit');
  const data = validatePreparedFiles(
    JSON.parse(readFileSync(manifest, 'utf8')),
    payload
  );
  if (data.files.length === 0) return;
  const repositoryId = payload.repository?.id;
  if (typeof repositoryId !== 'number')
    throw new Error('Missing repository ID');
  const token = await KongOctokit.contentsToken(repositoryId);
  core.setSecret(token);
  const api = new Octokit({ auth: token });
  const [owner, repo] = data.repository.split('/');
  const args = { owner, repo };
  const ref = `heads/${data.branch}`;
  const current = await api.git.getRef({ ...args, ref });
  if (current.data.object.sha !== data.sha)
    throw new Error('Pull request head changed; reopen to prepare again');
  const commit = await api.git.getCommit({ ...args, commit_sha: data.sha });
  const tree = await api.git.getTree({
    ...args,
    tree_sha: commit.data.tree.sha,
    recursive: 'true'
  });
  if (tree.data.truncated) throw new Error('Source tree is truncated');
  const entries = new Map(tree.data.tree.map(entry => [entry.path, entry]));
  // Validate against the immutable source tree, never against artifact metadata.
  for (const file of data.files) {
    const entry = entries.get(file.path);
    if (
      !entry ||
      entry.type !== 'blob' ||
      !['100644', '100755'].includes(entry.mode!)
    ) {
      throw new Error('Prepared file is not an existing regular source file');
    }
    const parts = file.path.split('/');
    for (let i = 1; i < parts.length; i++) {
      if (entries.get(parts.slice(0, i).join('/'))?.type !== 'tree') {
        throw new Error('Prepared file has an invalid parent');
      }
    }
  }
  const updates = [];
  for (const file of data.files) {
    const blob = await api.git.createBlob({
      ...args,
      content: file.content,
      encoding: 'base64'
    });
    updates.push({
      path: file.path,
      mode: entries.get(file.path)!.mode as '100644' | '100755',
      type: 'blob' as const,
      sha: blob.data.sha
    });
  }
  const nextTree = await api.git.createTree({
    ...args,
    base_tree: commit.data.tree.sha,
    tree: updates
  });
  if (nextTree.data.sha === commit.data.tree.sha) return;
  const next = await api.git.createCommit({
    ...args,
    tree: nextTree.data.sha,
    parents: [data.sha],
    message: `chore: version synchronized in ${data.files.length} files by bot`
  });
  // Non-force update fails if the branch moved after the check above.
  await api.git.updateRef({ ...args, ref, sha: next.data.sha, force: false });
}
