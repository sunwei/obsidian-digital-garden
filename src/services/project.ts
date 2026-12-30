import type FridayPlugin from '../main';
import { parsePlanStatus } from './plan-status';
import {Notice, requestUrl, TFile} from 'obsidian';
import {withMdfridayClientHeader} from '../mdfriday-client';
import type {TFolder} from 'obsidian';
import type {ObsidianHostingPlan, ObsidianProjectCreateOptions} from '@mdfriday/core';

/** `hosting` body for `openRelease` / publishCloudflare. */
export type ReleaseHostingParams = ObsidianHostingPlan['hosting'];
import type {ProgressUpdate, PublishProgressUpdate} from '../types/events';
import {joinPath} from '../utils/common';
import type {CatalogEntry} from '../theme/types';
import {themeApiService} from '../theme/themeApiService';
import {
	buildUserStaticMap,
	listVaultStaticFiles,
	mergeMdfridayParams,
} from '../theme/user-static-sync';
import { CLOUDFLARE_ENV_PRESETS } from '../cloudflare-env';
import * as fs from 'fs';
import * as path from 'path';
import {
	collectNoteMediaFiles,
	markProjectFileLinkSkipSync,
	NOTE_MEDIA_STATIC_PREFIX,
	rewriteNoteSourceForStagedMedia,
	stageNoteMediaToStatic,
	writeRewrittenNoteContent,
} from '../media/note-media';
import { brandPathsFromParams } from '../branding/brand-path';
import { syncSubscribeOnPublish } from '../subscribe/subscribe-service';
import { ensureCommerceStubPages, syncCommerceOnPublish } from '../commerce/commerce-service';
import { stageBrandAssets } from '../branding/stage-brand-assets';
import { canRemoveBranding } from '../settings/domains/domain-view';
import { classifyBuildError, reportBuildEvent } from './build-analytics';
import { toVaultRelativePath } from './project-path';

function sameStringList(left: string[] | null, right: string[] | null): boolean {
	if (left === right) return true;
	if (!left || !right || left.length !== right.length) return false;
	return left.every((value, index) => value === right[index]);
}

import {
	computeCanonicalHost,
	computeCustomBaseUrl,
	computeCustomPublicUrl,
	computeShareBaseUrl,
	PUBLISH_CANCELLED,
	shareHostingPlan,
} from './publish-base-url';
import { resolvePublishDomainEntitlement } from './domain-fallback';

export { computeCanonicalHost, computeCustomBaseUrl, computeCustomPublicUrl, computeShareBaseUrl };

/**
 * Project Service Manager
 * 
 * 统一管理项目相关的所有 Foundry 服务
 * 提供高层次的业务接口，隐藏 Foundry 服务细节
 */
export class ProjectServiceManager {
	private plugin: FridayPlugin;

	constructor(plugin: FridayPlugin) {
		this.plugin = plugin;
	}

	// ==================== 项目管理 ====================

	/**
	 * 创建新项目
	 */
	async createProject(options: {
		name: string;
		folder: TFolder | null;
		file: TFile | null;
		initialConfig?: Record<string, unknown>;
	}): Promise<ProjectResult> {
		const { name, folder, file, initialConfig } = options;

		try {
			// 准备创建选项
			const basePath = this.plugin.vaultBasePath;
			if (!basePath) {
				return { success: false, error: 'Vault base path not available' };
			}

			const createOptions: ObsidianProjectCreateOptions = {
				name,
				workspacePath: this.plugin.absWorkspacePath,
			};

		if (folder && !file) {
			// Create from folder
			createOptions.sourceFolder = joinPath(basePath, folder.path);
		} else if (file) {
			// Create from single file
			createOptions.sourceFile = joinPath(basePath, file.path);
		}

			// 调用 Foundry 创建项目
			const result = await this.plugin.foundryProjectService.createProject(createOptions);

			if (!result.success) {
				return { success: false, error: result.error };
			}

			// 应用初始配置（如果有）
			if (initialConfig) {
				const configResult = await this.plugin.foundryProjectConfigService.setAll(
					this.plugin.absWorkspacePath,
					name,
					initialConfig
				);

				if (!configResult.success) {
					console.warn('[ProjectServiceManager] Failed to apply initial config:', configResult.error);
				}
			}

			return {
				success: true,
				data: {
					name,
					folder,
					file
				}
			};

		} catch (error) {
			console.error('[ProjectServiceManager] Error creating project:', error);
			return {
				success: false,
				error: (error as Error).message
			};
		}
	}

	/**
	 * 获取所有项目
	 */
	async listProjects(): Promise<ProjectInfo[]> {
		try {
			const result = await this.plugin.foundryProjectService.listProjects(
				this.plugin.absWorkspacePath
			);

			if (result.success && result.data) {
				return result.data;
			}

			return [];
		} catch (error) {
			console.error('[ProjectServiceManager] Error listing projects:', error);
			return [];
		}
	}

	/**
	 * 获取项目信息
	 */
	async getProjectInfo(projectName: string): Promise<ProjectInfo | null> {
		try {
			const result = await this.plugin.foundryProjectService.getProjectInfo(
				this.plugin.absWorkspacePath,
				projectName
			);

			if (result.success && result.data) {
				return result.data;
			}

			return null;
		} catch (error) {
			console.error('[ProjectServiceManager] Error getting project info:', error);
			return null;
		}
	}

	/**
	 * 扫描文件夹结构
	 */
	async scanFolderStructure(folderPath: string): Promise<FolderStructureResult | null> {
		try {
			const result = await this.plugin.foundryProjectService.scanFolderStructure(folderPath);

			if (result.success && result.data) {
				return {
					success: true,
					data: result.data
				};
			}

			return {
				success: false,
				error: result.error
			};
		} catch (error) {
			console.error('[ProjectServiceManager] Error scanning folder structure:', error);
			return {
				success: false,
				error: (error as Error).message
			};
		}
	}

	// ==================== 配置管理 ====================

	/**
	 * 获取项目配置
	 */
	async getConfig(projectName: string): Promise<Record<string, unknown>> {
		try {
			const result = await this.plugin.foundryProjectConfigService.list(
				this.plugin.absWorkspacePath,
				projectName
			);

			if (result.success && result.data) {
				return (result.data.config ?? {}) as Record<string, unknown>;
			}

			return {};
		} catch (error) {
			console.error('[ProjectServiceManager] Error getting config:', error);
			return {};
		}
	}

	/**
	 * 保存单个配置项
	 */
	async saveConfig(
		projectName: string,
		key: string,
		value: unknown
	): Promise<boolean> {
		try {
			const result = await this.plugin.foundryProjectConfigService.set(
				this.plugin.absWorkspacePath,
				projectName,
				key,
				value
			);

			if (!result.success) {
				console.error(`[ProjectServiceManager] Failed to save config ${key}:`, result.error);
			}

			return result.success;
		} catch (error) {
			console.error('[ProjectServiceManager] Error saving config:', error);
			return false;
		}
	}

	/**
	 * Themed single-note: copy referenced vault media into project static/media/
	 * and rewrite content/index.md so Foundry SSG can resolve local images.
	 *
	 * Folder projects are skipped. When the content target was a symlink it is
	 * materialized (watch-on-vault is not preserved for this path — by design for now).
	 */
	async prepareThemedSingleNoteMedia(projectName: string): Promise<void> {
		try {
			const result = await this.plugin.foundryProjectService.getProjectInfo(
				this.plugin.absWorkspacePath,
				projectName,
			);
			if (!result.success || !result.data?.fileLink) {
				return;
			}

			const { path: projectPath, fileLink } = result.data;
			const note = this.resolveFileLinkNote(fileLink.sourcePath);
			if (!note) {
				return;
			}

			const staticDir = path.join(projectPath, 'static');
			const mediaRoot = path.join(staticDir, NOTE_MEDIA_STATIC_PREFIX);
			const files = await collectNoteMediaFiles(this.plugin, note);

			if (files.length === 0) {
				await fs.promises.rm(mediaRoot, { recursive: true, force: true });
				// Restore pristine vault text when a previous run materialized content.
				try {
					const st = await fs.promises.lstat(fileLink.targetPath);
					if (!st.isSymbolicLink()) {
						const source = await this.plugin.app.vault.read(note);
						await fs.promises.writeFile(fileLink.targetPath, source, 'utf8');
					}
				} catch {
					// ignore restore failures
				}
				return;
			}

			const staged = await stageNoteMediaToStatic(this.plugin, files, staticDir);
			const source = await this.plugin.app.vault.read(note);
			const rewritten = rewriteNoteSourceForStagedMedia(
				this.plugin,
				note,
				source,
				staged,
			);

			await writeRewrittenNoteContent(fileLink.targetPath, rewritten);
			// Prevent Foundry copyFile sync from clobbering rewritten content.
			await markProjectFileLinkSkipSync(projectPath);
		} catch (error) {
			console.warn('[ProjectServiceManager] prepareThemedSingleNoteMedia failed:', error);
		}
	}

	private resolveFileLinkNote(sourcePath: string): TFile | null {
		const candidates = [
			this.plugin.getVaultRelativePath(sourcePath),
			sourcePath,
		];
		for (const candidate of candidates) {
			const abs = this.plugin.app.vault.getAbstractFileByPath(candidate);
			if (abs instanceof TFile && abs.extension === 'md') {
				return abs;
			}
		}
		return null;
	}

	/**
	 * Scan project static/ and write params.mdfriday.userStatic before build.
	 */
	async syncUserStaticConfig(
		projectName: string,
		catalogEntry?: CatalogEntry | null,
	): Promise<void> {
		let entry = catalogEntry ?? null;
		const config = await this.getConfig(projectName);
		const paramsRaw = config.params;
		const paramsObj =
			paramsRaw && typeof paramsRaw === 'object'
				? (paramsRaw as Record<string, unknown>)
				: {};
		const mdfriday =
			paramsObj.mdfriday && typeof paramsObj.mdfriday === 'object'
				? (paramsObj.mdfriday as Record<string, unknown>)
				: undefined;

		if (!entry && mdfriday?.family && mdfriday?.variant) {
			entry = await themeApiService.findByFamilyVariant(
				String(mdfriday.family),
				String(mdfriday.variant),
				this.plugin,
			);
		}

		const brandPaths = brandPathsFromParams(paramsObj);
		if (!entry?.userAssets?.length && brandPaths.length === 0) {
			return;
		}

		const infoResult = await this.plugin.foundryProjectService.getProjectInfo(
			this.plugin.absWorkspacePath,
			projectName,
		);
		const staticLink = infoResult.success ? infoResult.data?.staticLink : undefined;
		const projectPath = infoResult.success ? infoResult.data?.path : undefined;

		let userStatic: Record<string, true> = {};
		if (staticLink?.sourcePath && entry?.userAssets?.length) {
			const rel = this.plugin.getVaultRelativePath(staticLink.sourcePath);
			const files = await listVaultStaticFiles(this.plugin.app, rel);
			userStatic = buildUserStaticMap(files, entry.userAssets);
		}
		if (projectPath) {
			const staticDir = path.join(projectPath, 'static');
			for (const rel of brandPaths) {
				if (fs.existsSync(path.join(staticDir, ...rel.split('/')))) {
					userStatic[rel] = true;
				}
			}
		}

		const params = {
			...paramsObj,
			mdfriday: mergeMdfridayParams(mdfriday, { userStatic }),
		};
		await this.saveConfig(projectName, 'params', params);
	}

	/**
	 * 保存完整配置
	 */
	async saveAllConfig(
		projectName: string,
		config: Record<string, unknown>
	): Promise<boolean> {
		try {
			const result = await this.plugin.foundryProjectConfigService.setAll(
				this.plugin.absWorkspacePath,
				projectName,
				config
			);

			if (!result.success) {
				console.error('[ProjectServiceManager] Failed to save all config:', result.error);
			}

			return result.success;
		} catch (error) {
			console.error('[ProjectServiceManager] Error saving all config:', error);
			return false;
		}
	}

	// ==================== Cloudflare MDF Key + share baseURL ====================

	/**
	 * Whether a publish key already exists locally.
	 */
	hasMdfKey(): boolean {
		return !!this.plugin.settings.mdfKey;
	}

	/** Guest key no longer requires Turnstile (API rate-limits by IP). Keep helper for unused UI. */
	needsTurnstileForGuest(): boolean {
		return false;
	}

	/**
	 * Ensure we have an MDF_… Key.
	 * @param interactive false = do not open browser / create guest (Quick Publish pre-step)
	 */
	async ensureMdfKey(opts?: { interactive?: boolean }): Promise<string | null> {
		const foundry = this.plugin.foundryPublishService;
		if (this.plugin.settings.mdfKey) {
			this.plugin.syncCloudflareSession();
			foundry?.applyCloudflareEndpoints({
				apiBaseUrl: this.plugin.settings.cloudflareApiBaseUrl,
				publicBaseUrl: this.plugin.settings.cloudflarePublicBaseUrl,
			});
			return this.plugin.settings.mdfKey;
		}
		if (opts?.interactive === false) {
			return null;
		}
		return this.requestGuestKey();
	}

	/**
	 * Create guest MDF Key (no Turnstile — API rate-limits by IP). Call after user confirms in-panel.
	 */
	async requestGuestKey(): Promise<string | null> {
		const foundry = this.plugin.foundryPublishService;
		await this.plugin.applyCloudflareEnv({ persist: true });

		if (!foundry) return null;

		const guest = await foundry.guest();
		const key = guest.key || (guest as { token?: string }).token;
		if (!guest.success || !key) {
			const err = guest.error || 'Could not create guest Key';
			const is429 =
				/(?:^|\D)429(?:\D|$)/i.test(err) ||
				/rate.?limit/i.test(err) ||
				/too many/i.test(err);
			new Notice(
				is429
					? 'Too many guest key requests from this network. Please wait and try again.'
					: err,
				5000,
			);
			return null;
		}

		this.plugin.settings.mdfKey = key;
		this.plugin.settings.mdfKeyEnv = this.plugin.settings.cloudflareResolvedEnv;
		this.plugin.settings.mdfKeyKind = 'guest';
		this.plugin.settings.mdfKeyPlan = 'guest';
		if (typeof guest.contentExpiresAt === 'number') {
			this.plugin.settings.mdfContentExpiresAt = guest.contentExpiresAt;
		}
		this.plugin.settings.mdfProjectCount = this.plugin.settings.mdfProjectCount ?? 0;
		// Guest maxProjects is unlimited (API serializes Infinity as null).
		this.plugin.settings.mdfQuotaMaxProjects = this.plugin.settings.mdfQuotaMaxProjects ?? null;
		this.plugin.settings.mdfStorageBytes = this.plugin.settings.mdfStorageBytes ?? 0;
		this.plugin.settings.mdfQuotaStorageBytes =
			this.plugin.settings.mdfQuotaStorageBytes ?? 100 * 1024 * 1024;
		await this.plugin.saveSettings();
		this.plugin.setCloudflareKey(key, 'guest');
		this.plugin.refreshSettingsUi();
		void this.refreshCloudflareAccount();
		return key;
	}

	/**
	 * Prefer persisted MDF Key (guest or user after claim).
	 */
	async resolveAuthToken(): Promise<{ token: string; kind: 'user' | 'guest' } | null> {
		const key = await this.ensureMdfKey({ interactive: false });
		if (!key) return null;
		const kind = this.plugin.settings.mdfKeyKind === 'user' ? 'user' : 'guest';
		return { token: key, kind };
	}

	async refreshCloudflareAccount(): Promise<{
		success: boolean;
		kind?: string;
		plan?: string;
		error?: string;
		code?: 'auth_invalid';
	}> {
		const key = this.plugin.settings.mdfKey;
		if (!key) {
			return { success: false, error: 'No MDF Key' };
		}

		const apiBase = (this.plugin.settings.cloudflareApiBaseUrl || '').replace(/\/$/, '');
		if (!apiBase) {
			return { success: false, error: 'API base URL missing' };
		}

		// Prefer direct Account API (settings UI) — avoids depending on Foundry VO mapping.
		try {
			const res = await requestUrl({
				url: `${apiBase}/v1/account`,
				method: 'GET',
				headers: withMdfridayClientHeader(`${apiBase}/v1/account`, { Authorization: `Bearer ${key}` }),
				throw: false,
			});
			if (res.status < 200 || res.status >= 300) {
				const errBody: unknown = typeof res.json === 'object' && res.json ? res.json : null;
				const msg =
					(errBody as { error?: { message?: string } } | null)?.error?.message ||
					`HTTP ${res.status}`;
				// Only clear on definitive auth failure — keep Key on network/5xx.
				if (res.status === 401 || res.status === 403) {
					this.plugin.clearMdfKey('auth_invalid');
					await this.plugin.saveSettings();
					return { success: false, code: 'auth_invalid', error: msg };
				}
				return { success: false, error: msg };
			}
			const account = (
				(typeof res.json === 'object' && res.json) ||
				(JSON.parse(res.text || '{}') as unknown)
			) as {
				kind?: string;
				plan?: string;
				userId?: string;
				trialActive?: boolean;
				trial?: { active?: boolean; ended?: boolean; startedAt?: number | null; endsAt?: number | null };
				subscriptionStatus?: string | null;
				email?: string | null;
				storageBytes?: number;
				contentExpiresAt?: number | null;
				projectCount?: number;
				quota?: {
					storageBytes?: number;
					maxProjects?: number | null;
					retentionDays?: number | null;
					maxCustomDomains?: number;
					features?: string[];
				};
			};
			if (!account.kind || !account.plan) {
				return { success: false, error: 'account response missing kind/plan' };
			}

			const nextKind = account.kind === 'user' ? 'user' : 'guest';
			const nextEmail =
				typeof account.email === 'string' && account.email.trim()
					? account.email.trim()
					: null;
			const nextStorageBytes =
				typeof account.storageBytes === 'number' ? account.storageBytes : 0;
			const nextQuotaStorageBytes =
				typeof account.quota?.storageBytes === 'number'
					? account.quota.storageBytes
					: null;
			const nextContentExpiresAt =
				typeof account.contentExpiresAt === 'number' ? account.contentExpiresAt : null;
			const nextProjectCount =
				typeof account.projectCount === 'number' ? account.projectCount : 0;
			const nextQuotaMaxProjects =
				account.quota?.maxProjects === null
					? null
					: typeof account.quota?.maxProjects === 'number'
						? account.quota.maxProjects
						: null;
			const nextQuotaRetentionDays =
				account.quota?.retentionDays === null
					? null
					: typeof account.quota?.retentionDays === 'number'
						? account.quota.retentionDays
						: null;
			const nextQuotaMaxCustomDomains =
				typeof account.quota?.maxCustomDomains === 'number'
					? account.quota.maxCustomDomains
					: null;
			const nextQuotaFeatures = Array.isArray(account.quota?.features)
				? account.quota.features
				: null;
			const nextPlanStatus = nextKind === 'user' ? parsePlanStatus(account) : null;
			const unchanged =
				JSON.stringify(this.plugin.settings.mdfPlanStatus ?? null) === JSON.stringify(nextPlanStatus) &&
				this.plugin.settings.mdfKeyKind === nextKind &&
				this.plugin.settings.mdfKeyPlan === account.plan &&
				this.plugin.settings.mdfAccountEmail === nextEmail &&
				this.plugin.settings.mdfStorageBytes === nextStorageBytes &&
				this.plugin.settings.mdfQuotaStorageBytes === nextQuotaStorageBytes &&
				this.plugin.settings.mdfContentExpiresAt === nextContentExpiresAt &&
				this.plugin.settings.mdfProjectCount === nextProjectCount &&
				this.plugin.settings.mdfQuotaMaxProjects === nextQuotaMaxProjects &&
				this.plugin.settings.mdfQuotaRetentionDays === nextQuotaRetentionDays &&
				this.plugin.settings.mdfQuotaMaxCustomDomains === nextQuotaMaxCustomDomains &&
				sameStringList(this.plugin.settings.mdfQuotaFeatures, nextQuotaFeatures);

			this.plugin.settings.mdfPlanStatus = nextPlanStatus;
			this.plugin.settings.mdfKeyKind = nextKind;
			this.plugin.settings.mdfKeyPlan = account.plan;
			this.plugin.settings.mdfAccountEmail = nextEmail;
			this.plugin.settings.mdfStorageBytes = nextStorageBytes;
			this.plugin.settings.mdfQuotaStorageBytes = nextQuotaStorageBytes;
			this.plugin.settings.mdfContentExpiresAt = nextContentExpiresAt;
			this.plugin.settings.mdfProjectCount = nextProjectCount;
			this.plugin.settings.mdfQuotaMaxProjects = nextQuotaMaxProjects;
			this.plugin.settings.mdfQuotaRetentionDays = nextQuotaRetentionDays;
			this.plugin.settings.mdfQuotaMaxCustomDomains = nextQuotaMaxCustomDomains;
			this.plugin.settings.mdfQuotaFeatures = nextQuotaFeatures;

			this.plugin.setCloudflareKey(key, nextKind);
			if (!unchanged) {
				await this.plugin.saveSettings();
			}
			return { success: true, kind: account.kind, plan: account.plan };
		} catch (e) {
			return {
				success: false,
				error: e instanceof Error ? e.message : String(e),
			};
		}
	}

	/** @deprecated JWT paste path removed — Account claim is on mdfriday.com */
	async loginWithUserToken(_userJwt: string): Promise<{ success: boolean; error?: string; plan?: string }> {
		return {
			success: false,
			error: 'Use Account login (opens the MDFriday account page). Plugin only stores MDF Key.',
		};
	}

	/** Sign out of the account UI. Keep the device MDF Key so projects stay reachable. */
	async logoutCloudflareUser(): Promise<void> {
		this.plugin.settings.mdfAccountSignedOut = true;
		await this.plugin.saveSettings();
		this.plugin.refreshSettingsUi();
	}

	/**
	 * Local quota gate before creating a new remote project.
	 * Avoids a guaranteed 402 round-trip when the plan is already at max sites.
	 */
	async assertCanCreateRemoteProject(): Promise<
		{ ok: true } | { ok: false; error: string; code: 'quota_exceeded' }
	> {
		await this.refreshCloudflareAccount();
		const used = this.plugin.settings.mdfProjectCount ?? 0;
		const max = this.plugin.settings.mdfQuotaMaxProjects;
		const plan = (this.plugin.settings.mdfKeyPlan || 'guest').toLowerCase();
		const effectiveMax = max === null ? null : typeof max === 'number' ? max : null;
		if (effectiveMax != null && used >= effectiveMax) {
			return {
				ok: false,
				code: 'quota_exceeded',
				error:
					plan === 'guest'
						? 'Site limit reached. Sign up free for 200 MB permanent storage.'
						: `Site limit reached (${used}/${effectiveMax}).`,
			};
		}
		return { ok: true };
	}

	/**
	 * Bind remote project and persist publish baseURL before build.
	 * share → https://share…/s/{siteId}/
	 * custom → `/` (root-relative) + publicUrl https://{hostname}/
	 */
	async ensureShareBaseUrl(
		projectName: string,
		options: { confirmDomainFallback?: boolean } = {},
	): Promise<
		| {
				siteId: string;
				/** Remote projects.id (p_…) — subscribe form `project` param. */
				projectId: string;
				baseURL: string;
				hostingMode: 'share' | 'custom';
				publicUrl: string;
				/** `openRelease` hosting body from the domain selection (omitted for guests / no service). */
				hosting?: ReleaseHostingParams;
				/** Leaving custom hosting: the share tree needs every file. */
				forceFullUpload?: boolean;
		  }
		| { error: string; code?: string }
	> {
		const foundry = this.plugin.foundryPublishService;
		if (!foundry) {
			return { error: 'Publish service not initialized' };
		}

		const auth = await this.resolveAuthToken();
		if (!auth) {
			return { error: 'Publish key required — complete verification in the panel first' };
		}

		const publicBaseUrl =
			this.plugin.settings.cloudflarePublicBaseUrl ||
				CLOUDFLARE_ENV_PRESETS.staging.publicBaseUrl;

		// New remote project only — republish of an already-bound site must not be blocked.
		const existing = await foundry.getCloudflareBinding({
			workspacePath: this.plugin.absWorkspacePath,
			projectName,
		});
		if (!existing.success || !existing.cloudflareProjectId) {
			const gate = await this.assertCanCreateRemoteProject();
			if (gate.ok === false) {
				const failure: { error: string; code: 'quota_exceeded' } = {
					error: gate.error,
					code: gate.code,
				};
				return failure;
			}
		}

		const identity = await this.publishIdentityFromProject(projectName);
		const binding = await foundry.ensureCloudflareBinding({
			workspacePath: this.plugin.absWorkspacePath,
			projectName,
			authToken: auth.token,
			hostingMode: 'share',
			apiBaseUrl: this.plugin.settings.cloudflareApiBaseUrl,
			publicBaseUrl,
			workspaceId: this.plugin.getWorkspaceId(),
			...(identity.sourcePath ? { sourcePath: identity.sourcePath } : {}),
			...(identity.kind ? { kind: identity.kind } : {}),
			...(identity.title ? { title: identity.title } : {}),
		});

		if (!binding.success) {
			return {
				error: binding.error || 'Failed to bind Cloudflare project',
				...(binding.code ? { code: binding.code } : {}),
			};
		}
		if (!binding.siteId && binding.hostingMode !== 'custom') {
			return { error: 'Cloudflare project has no siteId yet' };
		}

		let hostingMode: 'share' | 'custom' = binding.hostingMode === 'custom' ? 'custom' : 'share';
		let baseURL =
			binding.siteId != null
				? computeShareBaseUrl(publicBaseUrl, binding.siteId)
				: '';
		let canonicalHost = computeCanonicalHost(publicBaseUrl);
		let publicUrl = canonicalHost && baseURL ? `${canonicalHost}${baseURL}index.html` : '';

		// Custom domains: the local DomainSelection (publish intent) decides share vs custom.
		// Empty selection = share. Guests cannot own domains, so they always stay on share.
		let hosting: ReleaseHostingParams | undefined;
		const customDomains = this.plugin.foundryCustomDomainService;
		if (customDomains && auth.kind !== 'guest' && binding.siteId) {
			this.plugin.syncCloudflareSession();
			await this.seedDomainSelectionFromServer(projectName, binding.cloudflareProjectId);
			const sharePlan = shareHostingPlan(publicBaseUrl, binding.siteId);
			const entitlement = await resolvePublishDomainEntitlement(this.plugin, projectName, {
				token: auth.token,
				shareUrl: sharePlan.publicUrl,
				ask: options.confirmDomainFallback === true,
			});
			if (entitlement === 'cancelled') {
				return { error: 'Publish cancelled', code: PUBLISH_CANCELLED };
			}
			const resolved: {
				success: boolean;
				data?: Pick<ObsidianHostingPlan, 'mode' | 'baseURL' | 'canonicalHost' | 'hosting'>;
				error?: string;
				code?: string;
			} = entitlement === 'share' ? { success: true, data: sharePlan } : await customDomains.resolveHostingPlan(projectName, {
				siteId: binding.siteId,
				publicBaseUrl,
				...(computeCanonicalHost(publicBaseUrl)
					? { shareOrigin: computeCanonicalHost(publicBaseUrl) }
					: {}),
			});
			if (resolved.success && resolved.data) {
				const plan = resolved.data;
				hostingMode = plan.mode;
				baseURL = plan.baseURL;
				canonicalHost = plan.canonicalHost;
				publicUrl =
					plan.mode === 'custom'
						? `${plan.canonicalHost.replace(/\/$/, '')}/`
						: canonicalHost
							? `${canonicalHost}${baseURL}index.html`
							: '';
				hosting = plan.hosting;
				if (plan.mode === 'custom' && binding.hostingMode !== 'custom') {
					await foundry.markBindingCustom({
						workspacePath: this.plugin.absWorkspacePath,
						projectName,
						hostname: plan.canonicalHost.replace(/^https?:\/\//, ''),
					});
				} else if (plan.mode === 'share' && binding.hostingMode === 'custom') {
					await foundry.markBindingShare({
						workspacePath: this.plugin.absWorkspacePath,
						projectName,
						publicBaseUrl,
					});
				}
			} else if (resolved.code !== 'unauthenticated') {
				return {
					error: resolved.error || 'Could not resolve domain selection',
					...(resolved.code ? { code: resolved.code } : {}),
				};
			}
		}

		if (!hosting && hostingMode === 'custom') {
			// No selection-based plan (guest / service missing / unauthenticated): keep share paths.
			hostingMode = 'share';
		}

		if (!baseURL) {
			return { error: 'Could not resolve publish baseURL' };
		}

		const saved = await this.saveConfig(projectName, 'baseURL', baseURL);
		if (!saved) {
			console.warn('[ProjectServiceManager] Failed to persist baseURL');
		}
		const savedHost = await this.saveConfig(projectName, 'canonicalHost', canonicalHost);
		if (!savedHost) {
			console.warn('[ProjectServiceManager] Failed to persist canonicalHost');
		}

		// Subscribe capability: stamp project id + endpoint into params.subscribe, PATCH the server flag on change.
		await this.stampBrandingEntitlement(projectName);

		if (binding.cloudflareProjectId) {
			await syncSubscribeOnPublish(this.plugin, {
				projectName,
				projectId: binding.cloudflareProjectId,
				auth,
				getConfig: (name) => this.getConfig(name),
				saveConfig: (name, key, value) => this.saveConfig(name, key, value),
			});
			await syncCommerceOnPublish(this.plugin, {
				projectName,
				projectId: binding.cloudflareProjectId,
				auth,
				hostingMode,
				getConfig: (name) => this.getConfig(name),
				saveConfig: (name, key, value) => this.saveConfig(name, key, value),
			});
		}

		return {
			siteId: binding.siteId || '',
			projectId: binding.cloudflareProjectId || '',
			baseURL,
			hostingMode,
			publicUrl,
			...(hosting ? { hosting } : {}),
			...(hosting?.mode === 'share' && binding.hostingMode === 'custom' ? { forceFullUpload: true } : {}),
		};
	}

	/** Free and guests keep the MDFriday badge. Personal and Pro may hide it. */
	private async stampBrandingEntitlement(projectName: string): Promise<void> {
		try {
			const config = await this.getConfig(projectName);
			const params = {
				...(config.params && typeof config.params === 'object' && !Array.isArray(config.params)
					? (config.params as Record<string, unknown>)
					: {}),
			};
			const hidden = canRemoveBranding(this.plugin) && params.branding === false;
			const next = hidden ? false : true;
			if (params.branding === next) return;
			params.branding = next;
			await this.saveConfig(projectName, 'params', params);
		} catch (error) {
			console.warn('[ProjectServiceManager] Failed to apply branding entitlement', error);
		}
	}

	/**
	 * First publish after upgrading: a project that already has server-side custom bindings but no
	 * local `domainSelection` would otherwise fall back to share. Seed the selection from the server
	 * once; afterwards the local selection is the only source of truth.
	 */
	private async seedDomainSelectionFromServer(
		projectName: string,
		remoteProjectId: string | undefined,
	): Promise<void> {
		const customDomains = this.plugin.foundryCustomDomainService;
		if (!customDomains || !remoteProjectId) return;
		try {
			const config = await this.getConfig(projectName);
			if (config.domainSelection !== undefined) return;
			const selection = await customDomains.getSelection(projectName, remoteProjectId);
			if (!selection.success || !selection.data || selection.data.isShare) return;
			await this.saveConfig(projectName, 'domainSelection', {
				domainIds: selection.data.domainIds,
				primaryDomainId: selection.data.primaryDomainId,
				allowMoveFrom: [],
			});
		} catch (error) {
			console.warn('[ProjectServiceManager] seedDomainSelectionFromServer failed:', error);
		}
	}

	async listRemoteCloudflareProjects(): Promise<{
		success: boolean;
		projects?: Array<{
			id: string;
			siteId?: string;
			title?: string;
			kind?: string;
			hostingMode?: string;
			status?: string;
			expiresAt?: number | null;
			domainHostname?: string;
			domainStatus?: string;
			domainCertStatus?: string;
			sourcePath?: string | null;
			workspaceId?: string | null;
			publicUrl?: string;
			settingsRevision?: number;
			settings?: Record<string, unknown>;
		}>;
		error?: string;
	}> {
		const auth = await this.resolveAuthToken();
		if (!auth) return { success: false, error: 'No MDF Key' };

		const apiBase = (this.plugin.settings.cloudflareApiBaseUrl || '').replace(/\/$/, '');
		if (!apiBase) {
			return { success: false, error: 'API base URL missing — set Cloudflare environment in Settings' };
		}

		const url = `${apiBase}/v1/projects`;
		try {
			// Direct requestUrl (same as Account refresh) — clearer DNS/network errors than Foundry path
			const res = await requestUrl({
				url,
				method: 'GET',
				headers: withMdfridayClientHeader(url, { Authorization: `Bearer ${auth.token}` }),
				throw: false,
			});
			if (res.status < 200 || res.status >= 300) {
				const errBody: unknown = typeof res.json === 'object' && res.json ? res.json : null;
				const msg =
					(errBody as { error?: { message?: string } } | null)?.error?.message ||
					`HTTP ${res.status}`;
				return { success: false, error: `${msg} (${url})` };
			}
			const parsed: unknown =
				(typeof res.json === 'object' && res.json) ||
				JSON.parse(res.text || '{}');
			const body = parsed as {
				projects?: Array<Record<string, unknown>>;
			};
			const projects = (body.projects || []).map((p) => {
				const hostingMode = (p.hostingMode ?? p.hosting_mode) as string | undefined;
				const siteId = (p.siteId ?? p.site_id) as string | undefined;
				const expiresAt = (p.expiresAt ?? p.expires_at) as number | null | undefined;
				const domainHostname = (p.domainHostname ?? p.domain_hostname) as string | undefined;
				const domainStatus = (p.domainStatus ?? p.domain_status) as string | undefined;
				const domainCertStatus = (p.domainCertStatus ?? p.domain_cert_status) as
					| string
					| undefined;
				const sourcePath = (p.sourcePath ?? p.source_path) as string | null | undefined;
				const workspaceId = (p.workspaceId ?? p.workspace_id) as string | null | undefined;
				const publicUrl = (p.publicUrl ?? p.public_url) as string | undefined;
				const settingsRevision = (p.settingsRevision ?? p.settings_revision) as number | undefined;
				const settings = (p.settings && typeof p.settings === 'object' ? p.settings : undefined) as
					| Record<string, unknown>
					| undefined;
				return {
					id: String(p.id || ''),
					...(siteId ? { siteId } : {}),
					...(typeof p.title === 'string' ? { title: p.title } : {}),
					...(typeof p.kind === 'string' ? { kind: p.kind } : {}),
					...(hostingMode === 'share' || hostingMode === 'custom'
						? { hostingMode }
						: {}),
					...(typeof p.status === 'string' ? { status: p.status } : {}),
					...(expiresAt !== undefined ? { expiresAt: expiresAt } : {}),
					...(domainHostname ? { domainHostname } : {}),
					...(domainStatus ? { domainStatus } : {}),
					...(domainCertStatus ? { domainCertStatus } : {}),
					...(sourcePath !== undefined ? { sourcePath: sourcePath } : {}),
					...(workspaceId !== undefined ? { workspaceId } : {}),
					...(typeof publicUrl === 'string' ? { publicUrl } : {}),
					...(typeof settingsRevision === 'number' ? { settingsRevision } : {}),
					...(settings ? { settings } : {}),
				};
			});
			return { success: true, projects };
		} catch (e) {
			const raw = e instanceof Error ? e.message : String(e);
			const hint = /NAME_NOT_RESOLVED|ENOTFOUND|getaddrinfo/i.test(raw)
				? ` DNS failed for ${apiBase}. Check Cloudflare environment and that the API host resolves.`
				: '';
			return { success: false, error: `${raw} (${url})${hint}` };
		}
	}

	/**
	 * One-shot Cloudflare publish: bind → set baseURL → build → upload.
	 * Pass skipBuild=true when public/ was already filled (faithful build).
	 */
	async buildAndPublishCloudflare(
		projectName: string,
		options: {
			onProgress?: (progress: ProgressUpdate | PublishProgressUpdate) => void;
			/** Skip Foundry SSG — public/ already written (PublishMode=faithful) */
			skipBuild?: boolean;
		} = {},
	): Promise<PublishResult & { baseURL?: string; siteId?: string }> {
		const { onProgress, skipBuild = false } = options;

		const ensured = await this.ensureShareBaseUrl(projectName, { confirmDomainFallback: true });
		if ('error' in ensured) {
			return {
				success: false,
				error: ensured.error,
				...(ensured.code ? { code: ensured.code } : {}),
			};
		}

		if (skipBuild) {
			onProgress?.({
				phase: 'building',
				percentage: 100,
				message: 'Faithful package ready',
			});
		} else {
			onProgress?.({
				phase: 'building',
				percentage: 0,
				message: 'Building site…',
			});

			const projectId = ensured.projectId || null;
			reportBuildEvent(this.plugin, {
				event_type: 'BUILD_STARTED',
				mode: 'themed',
				project_id: projectId,
			});
			const buildT0 = Date.now();

			const access = projectId
				? await this.resolveAccessBuildOptions(projectName)
				: undefined;

			const buildResult = await this.build(
				projectName,
				(progress) => {
					onProgress?.(progress);
				},
				access,
			);
			const durationMs = Date.now() - buildT0;

			if (!buildResult.success) {
				reportBuildEvent(this.plugin, {
					event_type: 'BUILD_FAILED',
					mode: 'themed',
					duration_ms: durationMs,
					error_code: classifyBuildError(buildResult.error || 'Build failed'),
					project_id: projectId,
				});
				return { success: false, error: buildResult.error || 'Build failed' };
			}
			reportBuildEvent(this.plugin, {
				event_type: 'BUILD_SUCCEEDED',
				mode: 'themed',
				duration_ms: durationMs,
				project_id: projectId,
			});
		}

		const publishResult = await this.publishOrRebuild(projectName, {
			method: 'cloudflare',
			hostingMode: ensured.hostingMode,
			...(ensured.hosting ? { hosting: ensured.hosting } : {}),
			...(ensured.forceFullUpload ? { force: true } : {}),
			releaseMode: skipBuild ? 'as-is' : 'themed',
			onProgress: (progress) => onProgress?.(progress),
			...(await this.publishIdentityFromProject(projectName)),
		}, { skipBuild });

		if (!publishResult.success) {
			return publishResult;
		}

		const rawUrl = publishResult.url || '';
		// Custom hosting: prefer the selection-derived URL. Commit may still return the
		// old share URL when the Worker reloads project.hosting_mode after bind.
		const url =
			ensured.hostingMode === 'custom' && ensured.publicUrl
				? ensured.publicUrl
				: !rawUrl || /\(custom-domain\)/i.test(rawUrl)
					? ensured.publicUrl
					: rawUrl;

		return {
			...publishResult,
			url,
			baseURL: ensured.baseURL,
			siteId: ensured.siteId,
			...(ensured.projectId ? { cloudflareProjectId: ensured.projectId } : {}),
		};
	}

	// ==================== 构建和预览 ====================

	/**
	 * 构建项目
	 */
	/**
	 * Copy vault brand images into project static/ and record them in userStatic
	 * so theme resolve-asset serves the user file instead of the CDN default.
	 */
	async stageProjectBrandAssets(projectName: string): Promise<void> {
		const info = await this.plugin.foundryProjectService.getProjectInfo(
			this.plugin.absWorkspacePath,
			projectName,
		);
		if (!info.success || !info.data?.path) return;
		const config = await this.getConfig(projectName);
		const params =
			config.params && typeof config.params === 'object'
				? (config.params as Record<string, unknown>)
				: undefined;
		const staticDir = path.join(info.data.path, 'static');
		await stageBrandAssets(this.plugin, staticDir, brandPathsFromParams(params));
	}

	async prepareProjectAssets(projectName: string): Promise<void> {
		await this.prepareThemedSingleNoteMedia(projectName);
		await this.stageProjectBrandAssets(projectName);
		await this.syncUserStaticConfig(projectName);
		try {
			const info = await this.plugin.foundryProjectService.getProjectInfo(
				this.plugin.absWorkspacePath,
				projectName,
			);
			if (info.success && info.data?.path) {
				const config = await this.getConfig(projectName);
				const locale =
					(typeof config.defaultContentLanguage === 'string' && config.defaultContentLanguage) ||
					info.data.language;
				const commerce = config.commerce;
				const enabled =
					!!commerce &&
					typeof commerce === 'object' &&
					(commerce as Record<string, unknown>).enable === true;
				await ensureCommerceStubPages({ projectPath: info.data.path, locale, enabled });
			}
		} catch (error) {
			console.warn('[ProjectServiceManager] ensureCommerceStubPages failed:', error);
		}
	}

	/**
	 * Stamp commerce + store catalog into project config for local preview builds.
	 * Mirrors the publish-time syncCommerceOnPublish step without binding/publishing.
	 */
	async stampCommerceForLocalBuild(projectName: string): Promise<void> {
		try {
			const foundry = this.plugin.foundryPublishService;
			if (!foundry) return;
			const auth = await this.resolveAuthToken();
			if (!auth || auth.kind === 'guest') return;
			const binding = await foundry.getCloudflareBinding({
				workspacePath: this.plugin.absWorkspacePath,
				projectName,
			});
			const projectId = binding.success ? binding.cloudflareProjectId : undefined;
			if (!projectId) return;
			const hostingMode =
				binding.hostingMode === 'custom' ? 'custom' : 'share';
			await syncCommerceOnPublish(this.plugin, {
				projectName,
				projectId,
				auth,
				hostingMode,
				getConfig: (name) => this.getConfig(name),
				saveConfig: (name, key, value) => this.saveConfig(name, key, value),
			});
		} catch (e) {
			console.warn('[ProjectServiceManager] stampCommerceForLocalBuild failed', e);
		}
	}

	/**
	 * Resolve member-access SSG options (epochs + project ids).
	 * Used by publish builds and local preview so encrypt behavior matches.
	 * Returns undefined when unbound / offline / access state unavailable.
	 */
	async resolveAccessBuildOptions(projectName: string): Promise<
		| {
				workspaceId: string;
				projectId: string;
				remoteProjectId: string;
				epochs?: Record<string, number>;
				apiBaseUrl?: string;
		  }
		| undefined
	> {
		try {
			const foundry = this.plugin.foundryPublishService;
			if (!foundry) return undefined;
			const binding = await foundry.getCloudflareBinding({
				workspacePath: this.plugin.absWorkspacePath,
				projectName,
			});
			const remoteProjectId = binding.success ? binding.cloudflareProjectId : undefined;
			if (!remoteProjectId) return undefined;

			let epochs: Record<string, number> = {};
			const auth = await this.resolveAuthToken();
			if (auth && typeof foundry.getAccessState === 'function') {
				const state = await foundry.getAccessState(auth.token, remoteProjectId);
				for (const [slug, v] of Object.entries(state.scopes ?? {})) {
					epochs[slug] = v.epoch;
				}
			}
			return {
				workspaceId: this.plugin.getWorkspaceId(),
				projectId: projectName,
				remoteProjectId,
				epochs,
				apiBaseUrl: this.plugin.settings.cloudflareApiBaseUrl,
			};
		} catch (e) {
			console.warn('[ProjectServiceManager] access state skipped', e);
			return undefined;
		}
	}

	async build(
		projectName: string,
		onProgress?: (progress: ProgressUpdate) => void,
		access?: {
			workspaceId: string;
			projectId: string;
			remoteProjectId: string;
			epochs?: Record<string, number>;
			apiBaseUrl?: string;
		},
	): Promise<BuildResult> {
		try {
			await this.prepareProjectAssets(projectName);
			const result = await this.plugin.foundryBuildService.buildProject({
				workspacePath: this.plugin.absWorkspacePath,
				projectNameOrPath: projectName,
				// Start from an empty output dir: otherwise pages of deleted/renamed notes and old
				// hashed assets stay in the build and get published again.
				clean: true,
				onProgress,
				...(access ? { access } : {}),
			});

			return {
				success: result.success,
				error: result.error,
				outputPath: result.data?.outputDir
			};

		} catch (error) {
			console.error('[ProjectServiceManager] Error building project:', error);
			return {
				success: false,
				error: (error as Error).message
			};
		}
	}

	private previewLifecycle: Promise<unknown> = Promise.resolve();
	private previewSession = 0;

	/** Marks the project page that currently owns the local preview. */
	beginPreviewSession(): number {
		this.previewSession += 1;
		return this.previewSession;
	}

	private enqueuePreviewLifecycle<T>(operation: () => Promise<T>): Promise<T> {
		const run = this.previewLifecycle.then(operation, operation);
		this.previewLifecycle = run.then(
			() => undefined,
			() => undefined
		);
		return run;
	}

	/**
	 * 启动预览服务器
	 */
	async startPreview(
		projectName: string,
		options: {
			port: number;
			renderer?: unknown;
			onProgress?: (progress: ProgressUpdate) => void;
			previewSession?: number;
			publishConfig?: {
				method?: 'cloudflare';
				config?: unknown;
				delay?: number;
			};
		}
	): Promise<PreviewResult> {
		const requestedSession = options.previewSession;
		if (requestedSession === undefined) {
			this.previewSession += 1;
		}
		const session = requestedSession ?? this.previewSession;

		return this.enqueuePreviewLifecycle(async () => {
			if (session !== this.previewSession) {
				return {
					success: false,
					error: 'Preview cancelled because another project is open',
				};
			}
			const result = await this.startPreviewExclusive(projectName, options);
			if (session !== this.previewSession) {
				await this.plugin.foundryServeService?.stopServer();
				return {
					success: false,
					error: 'Preview cancelled because another project is open',
				};
			}
			return result;
		});
	}

	private async startPreviewExclusive(
		projectName: string,
		options: {
			port: number;
			renderer?: unknown;
			onProgress?: (progress: ProgressUpdate) => void;
			previewSession?: number;
			publishConfig?: {
				method?: 'cloudflare';
				config?: unknown;
				delay?: number;
			};
		}
	): Promise<PreviewResult> {
		try {
		const { port, renderer, onProgress, publishConfig } = options;

		// Cloudflare publish runs after local preview (not via Serve autoPublish)
		const useCloudflare = !!publishConfig;
		let ensuredPlan: { hostingMode: 'share' | 'custom'; hosting?: ReleaseHostingParams; force?: boolean } | undefined;

		if (useCloudflare) {
			const ensured = await this.ensureShareBaseUrl(projectName, { confirmDomainFallback: true });
			if ('error' in ensured) {
				return {
					success: false,
					error: ensured.error,
					...(ensured.code ? { code: ensured.code } : {}),
				};
			}
			ensuredPlan = {
				hostingMode: ensured.hostingMode,
				...(ensured.hosting ? { hosting: ensured.hosting } : {}),
				...(ensured.forceFullUpload ? { force: true } : {}),
			};
		} else {
			// Preview-only: still stamp params.mdf.store (profile + sellable offers)
			// so store.html is not empty. Publish path stamps inside ensureShareBaseUrl.
			await this.stampCommerceForLocalBuild(projectName);
		}

		await this.prepareProjectAssets(projectName);

		const access = await this.resolveAccessBuildOptions(projectName);

		const result = await this.plugin.foundryServeService.startServer(
			{
				workspacePath: this.plugin.absWorkspacePath,
				projectName,
				port,
				...(renderer !== undefined ? { markdown: renderer as never } : {}),
				...(access ? { access } : {}),
			},
			onProgress
		);

			if (result.success && result.data) {
				let cloudflarePublishUrl: string | undefined;

				if (useCloudflare) {
					const publishResult = await this.publishOrRebuild(projectName, {
						method: 'cloudflare',
						config: publishConfig?.config,
						hostingMode: ensuredPlan?.hostingMode,
						...(ensuredPlan?.hosting ? { hosting: ensuredPlan.hosting } : {}),
						...(ensuredPlan?.force ? { force: true } : {}),
						releaseMode: 'themed',
						...(await this.publishIdentityFromProject(projectName)),
						onProgress: (progress) => {
							onProgress?.({
								phase: 'publishing',
								percentage: progress.percentage ?? 0,
								message: progress.message,
								...(progress.currentFile ? { currentFile: progress.currentFile } : {}),
							});
						},
					});

					if (!publishResult.success) {
						return {
							success: false,
							error: publishResult.error || 'Cloudflare publish failed',
							...(publishResult.code ? { code: publishResult.code } : {}),
						};
					}

					cloudflarePublishUrl = publishResult.url;

					onProgress?.({
						phase: 'publish-success',
						percentage: 100,
						message: 'Published to Cloudflare successfully',
						data: {
							publishUrl: publishResult.url,
							method: 'cloudflare',
						},
					});
				}

				// Get project info to retrieve the path
				const projectInfo = await this.getProjectInfo(projectName);
				
				return {
					success: true,
					url: result.data.url,
					port: result.data.port,
					path: projectInfo?.path,
					...(cloudflarePublishUrl ? { publishUrl: cloudflarePublishUrl } : {}),
				};
			}

			return {
				success: false,
				error: result.error
			};

		} catch (error) {
			console.error('[ProjectServiceManager] Error starting preview:', error);
			return {
				success: false,
				error: (error as Error).message
			};
		}
	}

	/**
	 * 停止预览服务器
	 */
	async stopPreview(projectName: string, previewSession?: number): Promise<boolean> {
		if (previewSession !== undefined && previewSession !== this.previewSession) {
			return true;
		}
		// Invalidate preview starts that belong to the project being left.
		this.previewSession += 1;
		return this.enqueuePreviewLifecycle(async () => {
			try {
				return await this.plugin.foundryServeService.stopServer();
			} catch (error) {
				console.error('[ProjectServiceManager] Error stopping preview:', error);
				return false;
			}
		});
	}

	// ==================== 发布 ====================

	/**
	 * After unpublish the share LIVE prefix is empty. Drop the local Cloudflare
	 * publish manifest so the next publish uploads a full tree (incl. index.html)
	 * instead of an incremental diff that skips unchanged files.
	 */
	async clearCloudflarePublishManifest(projectName: string): Promise<void> {
		try {
			const info = await this.getProjectInfo(projectName);
			if (!info?.path) return;
			const manifestPath = path.join(info.path, '.mdfriday', 'manifest-cloudflare.json');
			await fs.promises.unlink(manifestPath);
		} catch (error) {
			const err = error as NodeJS.ErrnoException;
			if (err?.code !== 'ENOENT') {
				console.warn('[ProjectServiceManager] clearCloudflarePublishManifest failed:', error);
			}
		}
	}

	/** True when remote site has no live content (unpublished / missing) — needs full upload. */
	async remoteNeedsFullUpload(projectName: string): Promise<boolean> {
		const foundry = this.plugin.foundryPublishService;
		if (!foundry) return false;
		try {
			const bind = await foundry.getCloudflareBinding({
				workspacePath: this.plugin.absWorkspacePath,
				projectName,
			});
			if (!bind.success || !bind.cloudflareProjectId) return false;
			const listed = await this.listRemoteCloudflareProjects();
			if (!listed.success || !listed.projects?.length) return false;
			const match = listed.projects.find((p) => p.id === bind.cloudflareProjectId);
			if (!match) return false;
			return match.status === 'unpublished' || match.status === 'draft';
		} catch (error) {
			console.warn('[ProjectServiceManager] remoteNeedsFullUpload failed:', error);
			return false;
		}
	}

	/**
	 * 发布项目 — 仅通过 Foundry ObsidianPublishService（auth → bind → R2）。
	 * 插件不直接请求 Cloudflare API。
	 *
	 * Interface：持久化 guest / user JWT；调用 foundry.guest / loginWithToken / publishCloudflare。
	 */
	async publish(
		projectName: string,
		options: {
			method?: string;
			config?: unknown;
			hostingMode?: 'share' | 'custom';
			/** Domain selection → `openRelease` hosting body (from ensureShareBaseUrl). */
			hosting?: ReleaseHostingParams;
			sourcePath?: string;
			workspaceId?: string;
			kind?: 'note' | 'folder';
			title?: string;
			/** Recorded on the release: as-is (Obsidian renderer) vs themed (Foundry SSG). */
			releaseMode?: 'as-is' | 'themed';
			/** Force full tree upload (also auto when remote is unpublished). */
			force?: boolean;
			onProgress?: (progress: PublishProgressUpdate) => void;
		}
	): Promise<PublishResult> {
		try {
			const { onProgress } = options;
			// Foundry ≥ the release that adds `releaseTheme` fills themed id/version from
			// config params.mdfriday; older Foundry ignores the extra option.
			const releaseTheme =
				options.releaseMode === 'as-is'
					? { id: 'as-is', version: this.plugin.manifest.version, mode: 'as-is' as const }
					: options.releaseMode === 'themed'
						? { mode: 'themed' as const }
						: undefined;
			const releaseOpts: Record<string, unknown> = releaseTheme ? { releaseTheme } : {};
			const foundry = this.plugin.foundryPublishService;
			if (!foundry) {
				return { success: false, error: 'Publish service not initialized' };
			}

			const auth = await this.resolveAuthToken();
			if (!auth) {
				return {
					success: false,
					error: 'Failed to obtain auth token',
				};
			}

			const hostingMode = options.hostingMode ?? 'share';
			const forceFull =
				options.force === true ||
				(await this.remoteNeedsFullUpload(projectName));

			const result = await foundry.publishCloudflare(
				{
					workspacePath: this.plugin.absWorkspacePath,
					projectName,
					authToken: auth.token,
					guest: auth.kind === 'guest',
					apiBaseUrl: this.plugin.settings.cloudflareApiBaseUrl,
					publicBaseUrl: this.plugin.settings.cloudflarePublicBaseUrl,
					hostingMode,
					...(options.hosting ? { hosting: options.hosting } : {}),
					// Unpublished or draft remote trees are empty, so the next publish uploads every file.
					force: forceFull,
					workspaceId: options.workspaceId || this.plugin.getWorkspaceId(),
					...(options.sourcePath ? { sourcePath: options.sourcePath } : {}),
					...(options.kind ? { kind: options.kind } : {}),
					...(options.title ? { title: options.title } : {}),
					...releaseOpts,
				},
				onProgress,
			);

			if (result.success && result.data) {
				const data = result.data as {
					url?: string;
					sharedKeys?: { scope: string; key: string; link: string }[];
				};
				return {
					success: true,
					url: data.url,
					...(data.sharedKeys?.length ? { sharedKeys: data.sharedKeys } : {}),
				};
			}

			return {
				success: false,
				error: result.error || result.message || 'Publish failed',
				...(result.code ? { code: result.code } : {}),
			};
		} catch (error) {
			console.error('[ProjectServiceManager] Error publishing project:', error);
			return {
				success: false,
				error: (error as Error).message,
			};
		}
	}

	/**
	 * One incremental publish. If the previous snapshot cannot fill the new release,
	 * rebuild once (unless public/ was supplied by a faithful package) and upload the full tree.
	 */
	private async publishOrRebuild(
		projectName: string,
		options: {
			method?: string;
			config?: unknown;
			hostingMode?: 'share' | 'custom';
			hosting?: ReleaseHostingParams;
			sourcePath?: string;
			workspaceId?: string;
			kind?: 'note' | 'folder';
			title?: string;
			releaseMode?: 'as-is' | 'themed';
			force?: boolean;
			onProgress?: (progress: PublishProgressUpdate) => void;
		},
		rebuild: { skipBuild?: boolean } = {},
	): Promise<PublishResult> {
		const first = await this.publish(projectName, options);
		if (first.success || first.code !== 'snapshot_incomplete' || options.force) return first;

		options.onProgress?.({
			phase: 'scanning',
			percentage: 0,
			message: 'Rebuilding the full site…',
		});
		if (!rebuild.skipBuild) {
			const built = await this.build(projectName);
			if (!built.success) {
				return { success: false, error: built.error || 'Build failed' };
			}
		}
		return this.publish(projectName, { ...options, force: true });
	}

	/** Vault path + kind for remote project identity (source_path), read from the project sources. */
	private async publishIdentityFromProject(projectName: string): Promise<{
		sourcePath?: string;
		kind?: 'note' | 'folder';
		title?: string;
	}> {
		if (!this.plugin.foundryProjectService || !this.plugin.absWorkspacePath) return {};
		const result = await this.plugin.foundryProjectService.getProjectInfo(
			this.plugin.absWorkspacePath,
			projectName,
		);
		const info = result.success ? result.data : null;
		if (!info) return {};
		if (info.fileLink?.sourcePath) {
			const sourcePath = toVaultRelativePath(this.plugin, info.fileLink.sourcePath);
			if (sourcePath == null) return {};
			const name = sourcePath.split('/').pop() || projectName;
			return {
				sourcePath,
				kind: 'note',
				title: name.replace(/\.md$/i, ''),
			};
		}
		const folderSource = info.contentLinks?.[0]?.sourcePath;
		if (!folderSource) return {};
		const relative = toVaultRelativePath(this.plugin, folderSource);
		if (relative == null) return {};
		const sourcePath = relative || '/';
		return {
			sourcePath,
			kind: 'folder',
			title: sourcePath === '/' ? this.plugin.app.vault.getName() : sourcePath.split('/').pop() || projectName,
		};
	}

	/**
	 * 测试连接
	 */
	async testConnection(
		projectName: string,
		config: unknown
	): Promise<ConnectionResult> {
		try {
			const result = await this.plugin.foundryPublishService.testConnection(
				this.plugin.absWorkspacePath,
				projectName,
				config
			);

			return {
				success: result.success,
				message: result.error,
				error: result.error
			};

		} catch (error) {
			console.error('[ProjectServiceManager] Error testing connection:', error);
			return {
				success: false,
				error: (error as Error).message
			};
		}
	}
}

// ==================== 类型定义 ====================

export interface ProjectResult {
	success: boolean;
	error?: string;
	data?: {
		name: string;
		folder: TFolder | null;
		file: TFile | null;
	};
}

export interface ProjectInfo {
	name: string;
	path: string;
	createdAt?: number | string;
	updatedAt?: number | string;
}

export interface BuildResult {
	success: boolean;
	error?: string;
	outputPath?: string;
}

export interface PreviewResult {
	success: boolean;
	error?: string;
	code?: string;
	url?: string;
	port?: number;
	path?: string;
	publishUrl?: string;
}

export interface PublishResult {
	success: boolean;
	error?: string;
	url?: string;
	/** Control-plane error code (e.g. quota_exceeded) */
	code?: string;
	/** Root-scope shared access keys from access-manifest ingest (I3). */
	sharedKeys?: { scope: string; key: string; link: string }[];
	cloudflareProjectId?: string;
}

export interface ConnectionResult {
	success: boolean;
	error?: string;
	message?: string;
}

export interface FolderStructureResult {
	success: boolean;
	error?: string;
	data?: {
		rootPath: string;
		isStructured: boolean;
		contentFolders: Array<{
			path: string;
			languageCode: string;
			weight: number;
		}>;
		staticFolder?: {
			path: string;
		};
		isValid: boolean;
		isMultilingual: boolean;
		supportedLanguages: string[];
		defaultLanguage?: string;
		summary: string;
	};
}
