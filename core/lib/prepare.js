"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.prepareForRelease = void 0;
const core = __importStar(require("@actions/core"));
const child_process_1 = require("child_process");
const fs_1 = require("fs");
const path_1 = require("path");
const js_package_manager_helpers_1 = require("./js_package_manager_helpers");
const prepared_files_1 = require("./prepared_files");
const apply_prepared_files_1 = require("./apply_prepared_files");
const types_1 = require("./types");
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
function checkCheckout(dir) {
    for (const pattern of [
        [
            '^http(\\..*)?\\.extraheader$|^credential(\\..*)?\\.helper$|^core\\.sshcommand$'
        ],
        ['^remote\\..*\\.(push)?url$', '^[Hh][Tt][Tt][Pp][Ss]?://[^/]*@']
    ]) {
        const result = (0, child_process_1.spawnSync)('git', ['config', '--local', '--includes', '--get-regexp', ...pattern], { cwd: dir, stdio: 'ignore' });
        // git config returns 1 when no matching configuration was found.
        if (result.status !== 1) {
            throw new Error('Generate requires a checkout with persist-credentials: false');
        }
    }
}
function prepareForRelease(payload) {
    var _a;
    return __awaiter(this, void 0, void 0, function* () {
        const repo = (_a = payload.repository) === null || _a === void 0 ? void 0 : _a.name;
        if (!repo ||
            (!npmRepos.has(repo) &&
                repo !== 'private-js-client-monorepo' &&
                repo !== 'private-statsig-server-core')) {
            throw new types_1.SkipActionError('Prepare not required for this repository');
        }
        const context = (0, prepared_files_1.preparationContext)(payload);
        const mode = core.getInput('prepare-mode');
        if (!['generate', 'apply'].includes(mode)) {
            throw new Error('Preparation requires separate generate and apply jobs; see README');
        }
        const manifest = core.getInput('prepare-manifest', { required: true });
        if (mode === 'apply') {
            yield (0, apply_prepared_files_1.applyPreparedFiles)(payload, manifest);
            return;
        }
        // These checks catch a misconfigured caller before any SDK code is started.
        if ([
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
            ].some(name => process.env[name])) {
            throw new Error('Generate must run in a job without release credentials or OIDC');
        }
        const dir = core.getInput('prepare-directory') || process.cwd();
        checkCheckout(dir);
        const git = (args) => (0, child_process_1.execFileSync)('git', args, { cwd: dir, encoding: 'utf8' });
        if (git(['rev-parse', 'HEAD']).trim() !== context.sha) {
            throw new Error('Checkout does not match the pull request head');
        }
        // Snapshot tracked, supported files before running any package commands.
        const paths = git(['ls-files', '-z'])
            .split('\0')
            .filter(p => p && (0, prepared_files_1.supportedPath)(repo, p));
        const originals = new Map(paths.map(p => [p, (0, fs_1.readFileSync)((0, path_1.join)(dir, p))]));
        const run = (command, args) => (0, child_process_1.execFileSync)(command, args, { cwd: dir, stdio: 'inherit' });
        if (repo === 'private-js-client-monorepo') {
            run('pnpm', ['install']);
            run('pnpm', ['exec', 'nx', 'run', 'statsig:sync-version']);
        }
        else if (repo === 'private-statsig-server-core') {
            run('pnpm', ['install', '--dir', 'cli']);
            run('./tore', ['sync-version']);
        }
        else {
            run(yield (0, js_package_manager_helpers_1.identifyPackageManager)(dir), ['install']);
        }
        if (repo === 'private-statsig-server-core') {
            const changed = git(['diff', '--name-only', '-z', 'HEAD']).split('\0');
            const untracked = git([
                'ls-files',
                '--others',
                '--exclude-standard',
                '-z'
            ]).split('\0');
            if ([...changed, ...untracked].some(path => path && !(0, prepared_files_1.supportedPath)(repo, path))) {
                throw new Error('More files changed than expected');
            }
        }
        const files = [];
        for (const path of paths) {
            if (!(0, fs_1.lstatSync)((0, path_1.join)(dir, path)).isFile()) {
                throw new Error('Prepared files must be regular files');
            }
            const content = (0, fs_1.readFileSync)((0, path_1.join)(dir, path));
            if (!content.equals(originals.get(path))) {
                files.push({ path, content: content.toString('base64') });
            }
        }
        const result = Object.assign(Object.assign({}, context), { files });
        (0, fs_1.writeFileSync)(manifest, JSON.stringify(result));
        core.info(`Prepared ${files.length} files`);
    });
}
exports.prepareForRelease = prepareForRelease;
