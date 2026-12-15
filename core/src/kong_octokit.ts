import * as core from '@actions/core';
import { createAppAuth } from '@octokit/auth-app';
import { Octokit } from '@octokit/rest';

export default abstract class KongOctokit {
  static get(): Octokit {
    const token = core.getInput('kong-private-key');
    if (!token || token === '') {
      throw new Error('No Kong Private Key Provided. (kong-private-key)');
    }

    return new Octokit({
      authStrategy: createAppAuth,
      auth: {
        appId: 229901,
        installationId: 36921303,
        privateKey: token
      }
    });
  }

  static async contentsToken(repositoryId: number): Promise<string> {
    const result = await this.get().auth({
      type: 'installation',
      repositoryIds: [repositoryId],
      permissions: { contents: 'write' }
    });
    if (!result || typeof result !== 'object' || !('token' in result)) {
      throw new Error('Unable to obtain repository contents token');
    }
    return String((result as Record<string, unknown>).token);
  }

  static async token(): Promise<string> {
    return this.get()
      .auth({ type: 'installation' })
      .then(result => {
        if (typeof result !== 'object') {
          return '';
        }

        return String((result as Record<string, unknown>)['token']);
      });
  }
}
