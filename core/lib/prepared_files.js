"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validatePreparedFiles = exports.supportedPath = exports.preparationContext = void 0;
function preparationContext(payload) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const repository = (_a = payload.repository) === null || _a === void 0 ? void 0 : _a.full_name;
    const branch = (_c = (_b = payload.pull_request) === null || _b === void 0 ? void 0 : _b.head) === null || _c === void 0 ? void 0 : _c.ref;
    const sha = (_e = (_d = payload.pull_request) === null || _d === void 0 ? void 0 : _d.head) === null || _e === void 0 ? void 0 : _e.sha;
    if (typeof repository !== 'string' ||
        !repository.startsWith('statsig-io/') ||
        ((_h = (_g = (_f = payload.pull_request) === null || _f === void 0 ? void 0 : _f.head) === null || _g === void 0 ? void 0 : _g.repo) === null || _h === void 0 ? void 0 : _h.full_name) !== repository ||
        typeof branch !== 'string' ||
        !/^(releases|betas)\/[A-Za-z0-9._/-]+$/.test(branch) ||
        typeof sha !== 'string' ||
        !/^[a-f0-9]{40}$/.test(sha)) {
        throw new Error('Preparation requires a same-repository release pull request');
    }
    return { repository, branch, sha };
}
exports.preparationContext = preparationContext;
function supportedPath(repo, path) {
    if (typeof path !== 'string' ||
        path
            .split('/')
            .some(p => !p || p === '.' || p === '..' || p.startsWith('.')) ||
        /[\\\x00-\x1f\x7f]/.test(path))
        return false;
    if (repo === 'private-js-client-monorepo') {
        return (path === 'package.json' ||
            path === 'pnpm-lock.yaml' ||
            path === 'packages/client-core/src/StatsigMetadata.ts' ||
            /^packages\/[^/]+\/package\.json$/.test(path));
    }
    if (repo === 'private-statsig-server-core') {
        return /(^|\/)(package\.json|gradle\.properties|Cargo\.lock|Cargo\.toml|statsig_metadata\.rs|post-install\.php|Directory\.Build\.props|main\.go|mix\.exs|CMakeLists\.txt)$/.test(path);
    }
    return [
        'package-lock.json',
        'pnpm-lock.yaml',
        'yarn.lock',
        'src/SDKVersion.ts'
    ].includes(path);
}
exports.supportedPath = supportedPath;
function validatePreparedFiles(value, payload) {
    const expected = preparationContext(payload);
    const data = value;
    const repo = payload.repository.name;
    if (!data ||
        data.repository !== expected.repository ||
        data.branch !== expected.branch ||
        data.sha !== expected.sha ||
        !Array.isArray(data.files) ||
        data.files.length > 500) {
        throw new Error('Prepared manifest does not match the pull request');
    }
    const seen = new Set();
    let bytes = 0;
    for (const file of data.files) {
        if (!file ||
            !supportedPath(repo, file.path) ||
            seen.has(file.path) ||
            typeof file.content !== 'string' ||
            Buffer.from(file.content, 'base64').toString('base64') !== file.content) {
            throw new Error('Unexpected prepared file');
        }
        seen.add(file.path);
        bytes += file.content.length;
    }
    if (bytes > 20 * 1024 * 1024)
        throw new Error('Prepared files exceed size limit');
    return data;
}
exports.validatePreparedFiles = validatePreparedFiles;
