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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyPreparedFiles = void 0;
const core = __importStar(require("@actions/core"));
const rest_1 = require("@octokit/rest");
const fs_1 = require("fs");
const kong_octokit_1 = __importDefault(require("./kong_octokit"));
const prepared_files_1 = require("./prepared_files");
// This module consumes data only. It never checks out or executes SDK files.
function applyPreparedFiles(payload, manifest) {
    var _a, _b;
    return __awaiter(this, void 0, void 0, function* () {
        if ((0, fs_1.statSync)(manifest).size > 21 * 1024 * 1024)
            throw new Error('Manifest exceeds size limit');
        const data = (0, prepared_files_1.validatePreparedFiles)(JSON.parse((0, fs_1.readFileSync)(manifest, 'utf8')), payload);
        if (data.files.length === 0)
            return;
        const repositoryId = (_a = payload.repository) === null || _a === void 0 ? void 0 : _a.id;
        if (typeof repositoryId !== 'number')
            throw new Error('Missing repository ID');
        const token = yield kong_octokit_1.default.contentsToken(repositoryId);
        core.setSecret(token);
        const api = new rest_1.Octokit({ auth: token });
        const [owner, repo] = data.repository.split('/');
        const args = { owner, repo };
        const ref = `heads/${data.branch}`;
        const current = yield api.git.getRef(Object.assign(Object.assign({}, args), { ref }));
        if (current.data.object.sha !== data.sha)
            throw new Error('Pull request head changed; reopen to prepare again');
        const commit = yield api.git.getCommit(Object.assign(Object.assign({}, args), { commit_sha: data.sha }));
        const tree = yield api.git.getTree(Object.assign(Object.assign({}, args), { tree_sha: commit.data.tree.sha, recursive: 'true' }));
        if (tree.data.truncated)
            throw new Error('Source tree is truncated');
        const entries = new Map(tree.data.tree.map(entry => [entry.path, entry]));
        // Validate against the immutable source tree, never against artifact metadata.
        for (const file of data.files) {
            const entry = entries.get(file.path);
            if (!entry ||
                entry.type !== 'blob' ||
                !['100644', '100755'].includes(entry.mode)) {
                throw new Error('Prepared file is not an existing regular source file');
            }
            const parts = file.path.split('/');
            for (let i = 1; i < parts.length; i++) {
                if (((_b = entries.get(parts.slice(0, i).join('/'))) === null || _b === void 0 ? void 0 : _b.type) !== 'tree') {
                    throw new Error('Prepared file has an invalid parent');
                }
            }
        }
        const updates = [];
        for (const file of data.files) {
            const blob = yield api.git.createBlob(Object.assign(Object.assign({}, args), { content: file.content, encoding: 'base64' }));
            updates.push({
                path: file.path,
                mode: entries.get(file.path).mode,
                type: 'blob',
                sha: blob.data.sha
            });
        }
        const nextTree = yield api.git.createTree(Object.assign(Object.assign({}, args), { base_tree: commit.data.tree.sha, tree: updates }));
        if (nextTree.data.sha === commit.data.tree.sha)
            return;
        const next = yield api.git.createCommit(Object.assign(Object.assign({}, args), { tree: nextTree.data.sha, parents: [data.sha], message: `chore: version synchronized in ${data.files.length} files by bot` }));
        // Non-force update fails if the branch moved after the check above.
        yield api.git.updateRef(Object.assign(Object.assign({}, args), { ref, sha: next.data.sha, force: false }));
    });
}
exports.applyPreparedFiles = applyPreparedFiles;
