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
const core = __importStar(require("@actions/core"));
const child_process_1 = require("child_process");
const js_package_manager_helpers_1 = require("../js_package_manager_helpers");
const helpers_1 = require("../helpers");
function publishToNPM(args) {
    var _a;
    return __awaiter(this, void 0, void 0, function* () {
        const NPM_TOKEN = ((_a = core.getInput('npm-token')) !== null && _a !== void 0 ? _a : '').trim();
        if (!(0, helpers_1.hasOIDCEnv)() && NPM_TOKEN === '') {
            throw new Error('Call to NPM Publish without settng npm-token');
        }
        if (NPM_TOKEN && !/^[A-Za-z0-9_./+~=-]+$/.test(NPM_TOKEN)) {
            throw new Error('Invalid npm-token input');
        }
        const pkgManager = yield (0, js_package_manager_helpers_1.identifyPackageManager)(args.workingDir);
        const provenanceArgs = args.repo === 'statsig-ai-node' ? ['--provenance'] : [];
        const commands = [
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
        const opts = {
            cwd: args.workingDir,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe']
        };
        for (const [label, file, commandArgs] of commands) {
            console.log('[%s] Executing...', label);
            try {
                const result = (0, child_process_1.execFileSync)(file, commandArgs, opts);
                console.log('[%s] Done', label, redactToken(result, NPM_TOKEN));
            }
            catch (error) {
                if (typeof error === 'object' && error !== null) {
                    const { stdout, stderr } = error;
                    if (stdout) {
                        console.log('[%s] stdout:', label, redactToken(String(stdout), NPM_TOKEN));
                    }
                    if (stderr) {
                        console.error('[%s] stderr:', label, redactToken(String(stderr), NPM_TOKEN));
                    }
                }
                const message = error instanceof Error ? error.message : String(error);
                const safeError = new Error(`${label} failed: ${redactToken(message, NPM_TOKEN)}`);
                if (typeof error === 'object' &&
                    error !== null &&
                    'status' in error &&
                    typeof error.status === 'number') {
                    Object.assign(safeError, { status: error.status });
                }
                throw safeError;
            }
        }
        console.log('🎉 NPM Done!');
    });
}
exports.default = publishToNPM;
function redactToken(text, token) {
    return token ? text.split(token).join('[REDACTED]') : text;
}
