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
const auth_app_1 = require("@octokit/auth-app");
const rest_1 = require("@octokit/rest");
class KongOctokit {
    static get() {
        const token = core.getInput('kong-private-key');
        if (!token || token === '') {
            throw new Error('No Kong Private Key Provided. (kong-private-key)');
        }
        return new rest_1.Octokit({
            authStrategy: auth_app_1.createAppAuth,
            auth: {
                appId: 229901,
                installationId: 36921303,
                privateKey: token
            }
        });
    }
    static contentsToken(repositoryId) {
        return __awaiter(this, void 0, void 0, function* () {
            const result = yield this.get().auth({
                type: 'installation',
                repositoryIds: [repositoryId],
                permissions: { contents: 'write' }
            });
            if (!result || typeof result !== 'object' || !('token' in result)) {
                throw new Error('Unable to obtain repository contents token');
            }
            return String(result.token);
        });
    }
    static token() {
        return __awaiter(this, void 0, void 0, function* () {
            return this.get()
                .auth({ type: 'installation' })
                .then(result => {
                if (typeof result !== 'object') {
                    return '';
                }
                return String(result['token']);
            });
        });
    }
}
exports.default = KongOctokit;
