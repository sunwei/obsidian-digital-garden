import {FileSystemAdapter, MarkdownView, Menu, Notice, Platform, Plugin, requestUrl, TAbstractFile, TFile, TFolder} from 'obsidian';
import { isNewTrial, type PlanStatus } from './services/plan-status';
import * as path from 'path';
import {I18nService} from "./i18n";
import {FridaySettingTab, OBSIDIAN_PROTOCOL_ACTION, OBSIDIAN_PROTOCOL_PLUGIN} from "./setting";
// Foundry PC 专用服务类型
import type {
	CloudflareSession,
	ObsidianAuthService,
	ObsidianBuildService,
	ObsidianCustomDomainService,
	ObsidianFolderStructureInfo,
	ObsidianGlobalConfigService,
	ObsidianLicenseService,
	ObsidianNewsletterService,
	ObsidianProjectInfo,
	ObsidianProjectService,
	ObsidianPublishService,
	ObsidianRemoteProjectService,
	ObsidianServeService,
} from '@mdfriday/core';
// Mobile unsupported (isDesktopOnly) — no mobile Foundry import.
import {createObsidianHttpClient, createObsidianIdentityHttpClient} from './http';
import {ObsidianDnsTransport} from './dns/obsidian-dns-transport';
import {createDnsCredentialBackends, type DnsCredentialIndexEntry} from './dns/dns-credential-backends';
import {
	PAYMENT_API_KEY_SECRET_ID,
	PAYMENT_WEBHOOK_SECRET_ID,
	deleteObsidianSecret,
	readObsidianSecret,
	writeObsidianSecret,
} from './secrets/obsidian-secret-storage';
import {LicenseStateManager} from './services/licenseState';
import {ProjectServiceManager} from './services/project';
import {
	deletePathConfigKey,
	migratePathConfigsOnRename,
	normalizeVaultPath,
	pathsEqual,
	projectPrimaryVaultPath,
	remapPathAfterRename,
} from './services/project-path';
import {normalizePublishMethod} from './types/publish';
import {resolveDefaultTheme, shouldUseInternalRenderer} from './utils/theme';
import {buildInitialProjectConfig} from './services/initial-project-config';
import {joinPath, joinVaultPath} from './utils/common';
import {
	DEFAULT_CLOUDFLARE_ENV,
	type CloudflareEnvResolved,
	applyEnvEndpointsToSettings,
	endpointsForEnv,
	logLevelForCloudflareEnv,
	resolveAccountBaseUrl,
} from './cloudflare-env';
import {registerMdfridayApiBaseUrl, setMdfridayClientVersion} from './mdfriday-client';
import {activateStudioView, registerStudio} from './studio';
import {studioT} from './studio/app/i18n';

/** Factories not exported as classes — infer service instance types. */
type FoundryModule = typeof import('@mdfriday/core');
type ObsidianWorkspaceService = ReturnType<FoundryModule['createObsidianWorkspaceService']>;
type ObsidianProjectConfigService = ReturnType<FoundryModule['createObsidianProjectConfigService']>;

export type StoreProfileSocial = { id: string; link: string };

/** Local-only storefront profile (stamped into params.mdf.store on publish). */
export type StoreProfileSettings = {
	displayName: string;
	handle: string;
	bio: string;
	avatar: string;
	socials: StoreProfileSocial[];
};

interface FridaySettings {
	/** Theme pack download region (fixed default; no Settings UI). */
	downloadServer: 'global' | 'east';
	/** Unified MDF_… Key (guest or user). Kind is not encoded in the string. */
	mdfKey: string | null;
	/**
	 * Local personal profile (name, handle, bio, avatar, socials).
	 * Stored in plugin data.json; stamped into params.mdf.store.profile on publish.
	 */
	storeProfile: StoreProfileSettings;
	/** Postal address for campaign email footers. Kept apart from `storeProfile` so it never reaches a website. */
	newsletterPostalAddress: string;
	/**
	 * Local product cover paths (offerId → vault-relative path), same contract as logo/avatar.
	 * Merged into params.mdf.store.offers[].imageUrl on publish when the API omits imageUrl.
	 */
	offerImagePaths: Record<string, string>;
	/**
	 * Stable id for this Obsidian vault (workspace). Paired with note/folder sourcePath
	 * on remote projects so the same account can publish identical relative paths from
	 * different vaults / machines without colliding. Editable in Settings.
	 */
	workspaceId: string | null;
	/**
	 * Which Cloudflare env minted / last validated this Key.
	 * Cleared when compile-time env (dev=staging vs build=production) no longer matches —
	 * otherwise claim on fsky.top 404s with a production Key (and vice versa).
	 */
	mdfKeyEnv: CloudflareEnvResolved | null;
	/** Cached kind from GET /v1/account — display only */
	mdfKeyKind: 'guest' | 'user' | null;
	/** Cached plan from GET /v1/account */
	mdfKeyPlan: string | null;
	/** Cached usage / quota snapshot from GET /v1/account */
	mdfStorageBytes: number | null;
	mdfQuotaStorageBytes: number | null;
	mdfContentExpiresAt: number | null;
	mdfProjectCount: number | null;
	mdfQuotaMaxProjects: number | null;
	mdfQuotaRetentionDays: number | null;
	mdfQuotaMaxCustomDomains: number | null;
	mdfQuotaFeatures: string[] | null;
	/** Cached email from GET /v1/account (Google / Personal), display only */
	mdfAccountEmail: string | null;
	/** Cached account id, trial, and subscription state from GET /v1/account */
	mdfPlanStatus: PlanStatus | null;
	mdfPlanNoticeDismissed: string | null;
	/**
	 * Studio Log out keeps the device MDF Key and marks the account session signed out.
	 * Login / claim clears this flag. The Key itself stays on disk.
	 */
	mdfAccountSignedOut: boolean;
	/** Set after first successful Cloudflare publish (Growth Card) */
	hasPublishedOnce: boolean;
	/**
	 * Per vault-path publish UI config (mode / theme / hasPasswordFlag).
	 * Never stores password plaintext — submitted only at publish time.
	 */
	pathConfigs: Record<string, import('./types/publish-config').PathPublishConfig>;
	/**
	 * Saved DNS credential summaries (automatic domain setup). Field values live in
	 * Obsidian SecretStorage and are never sent to MDFriday.
	 */
	dnsCredentialIndex: DnsCredentialIndexEntry[];
	/** Legacy data.json copy. Migrated into SecretStorage on load, then cleared. */
	dnsCredentialSecrets: Record<string, string>;
	/** In-memory Creem API key. Persisted in Obsidian SecretStorage, never sent to MDFriday. */
	paymentApiKey: string | null;
	paymentMode: 'test' | 'live' | null;
	/** In-memory Creem webhook secret. Persisted in Obsidian SecretStorage. */
	paymentWebhookSecret: string | null;
	paymentConnectionId: string | null;
	/** Migrated to mdfKey — still read for one-shot data.json migration */
	cloudflareGuestToken?: string | null;
	/** Migrated away — JWT not stored in plugin */
	cloudflareUserToken?: string | null;
	/**
	 * Compile-time DEFAULT_CLOUDFLARE_ENV always wins; kept for data.json compat.
	 */
	cloudflareEnv?: string;
	/** Last applied compile-time env */
	cloudflareResolvedEnv: CloudflareEnvResolved | null;
	/** Derived — refreshed by applyCloudflareEnv() */
	cloudflareApiBaseUrl: string;
	cloudflarePublicBaseUrl: string;
	/** Account site for OAuth / claim (?key=) */
	cloudflareAccountBaseUrl: string;
}

const DEFAULT_SETTINGS: FridaySettings = {
	downloadServer: 'global',
	mdfKey: null,
	storeProfile: {
		displayName: '',
		handle: '',
		bio: '',
		avatar: '',
		socials: [],
	},
	newsletterPostalAddress: '',
	offerImagePaths: {},
	workspaceId: null,
	mdfKeyEnv: null,
	mdfKeyKind: null,
	mdfKeyPlan: null,
	mdfStorageBytes: null,
	mdfQuotaStorageBytes: null,
	mdfContentExpiresAt: null,
	mdfProjectCount: null,
	mdfQuotaMaxProjects: null,
	mdfQuotaRetentionDays: null,
	mdfQuotaMaxCustomDomains: null,
	mdfQuotaFeatures: null,
	mdfAccountEmail: null,
	mdfPlanStatus: null,
	mdfPlanNoticeDismissed: null,
	mdfAccountSignedOut: false,
	hasPublishedOnce: false,
	pathConfigs: {},
	dnsCredentialIndex: [],
	dnsCredentialSecrets: {},
	paymentApiKey: null,
	paymentMode: null,
	paymentWebhookSecret: null,
	paymentConnectionId: null,
	cloudflareEnv: DEFAULT_CLOUDFLARE_ENV,
	cloudflareResolvedEnv: null,
	cloudflareApiBaseUrl: '',
	cloudflarePublicBaseUrl: '',
	cloudflareAccountBaseUrl: '',
}

export const FRIDAY_ICON = 'dice-2';

export default class FridayPlugin extends Plugin {
	settings: FridaySettings;
	/** Settings tab — call update() when credential UI must refresh. */
	settingTab: FridaySettingTab | null = null;
	statusBar: HTMLElement

	pluginDir: string
	absWorkspacePath: string
	vaultBasePath: string
	
	// Core services (always available)
	i18n: I18nService
	
	// PC-only services (optional, only loaded on desktop)
	workspaceService?: ObsidianWorkspaceService
	// Foundry services
	foundryProjectService?: ObsidianProjectService | null
	foundryBuildService?: ObsidianBuildService | null
	foundryGlobalConfigService?: ObsidianGlobalConfigService | null
	foundryProjectConfigService?: ObsidianProjectConfigService | null
	foundryServeService?: ObsidianServeService | null
	foundryPublishService?: ObsidianPublishService | null
	foundryAuthService?: ObsidianAuthService | null
	foundryLicenseService?: ObsidianLicenseService | null
	/** Account-level custom domains (I4). Shares `cloudflareSession` for the MDF Key. */
	foundryCustomDomainService?: ObsidianCustomDomainService | null
	/** Account-level remote projects (I4). */
	foundryRemoteProjectService?: ObsidianRemoteProjectService | null
	/** Account-level newsletter email & campaigns service (I10). */
	foundryNewsletterService?: ObsidianNewsletterService | null
	/** Key holder for custom-domain / remote-project services (publish keeps its own via setKey). */
	cloudflareSession?: CloudflareSession | null
	projectServiceManager?: ProjectServiceManager | null
	// License state manager (unified license state from Foundry)
	licenseState?: LicenseStateManager | null
	// Current project name for tracking
	currentProjectName?: string | null
	/**
	 * Bumped in applyCloudflareEnv so Svelte UIs re-read Account/API URLs
	 * (settings field mutation alone does not trigger `$:`).
	 */
	cloudflareEnvEpoch: number = 0
	
	studioComponent?: {
		onAccountUpdated?: () => void | Promise<void>;
		openBilling?: () => void | Promise<void>;
		openApp?: (request: { name: string; preview: boolean; publish?: boolean }) => void | Promise<void>;
	}

	/** Pending Turnstile deep-link waiter (staging/prod guest challenge). */
	private turnstileWaiter: {
		resolve: (token: string) => void;
		reject: (err: Error) => void;
		timer: ReturnType<typeof setTimeout>;
	} | null = null;

	// Dynamic module references for PC-only features
	private themeApiService?: typeof import("./theme/themeApiService").themeApiService
	private lastFoundryGlobalConfig: { downloadServer: string; publishMethod: string } | null = null;

	async onload() {
		this.pluginDir = `${this.manifest.dir}`;
		// X-MDFriday-Client: obsidian-garden/<version> on MDFriday API requests only
		setMdfridayClientVersion(this.manifest.version);
		await this.loadSettings();

		// Per-plugin action (Obsidian allows one handler per action name):
		//   obsidian://mdfriday-garden?event=auth&ok=1
		//   obsidian://mdfriday-garden?event=claim&status=ok
		//   obsidian://mdfriday-garden?event=upgrade&status=ok&plan=personal
		this.registerObsidianProtocolHandler(OBSIDIAN_PROTOCOL_ACTION, async (params) => {
			const pluginTag = (params.plugin || '').trim().toLowerCase();
			// Action is unique; ignore only if a foreign plugin= tag is present.
			if (pluginTag && pluginTag !== OBSIDIAN_PROTOCOL_PLUGIN) {
				return;
			}
			const event = params.event || params.action;
			// Turnstile UI not on Garden main path — ignore legacy callbacks.
			if (event === 'turnstile') {
				return;
			}
			const statusOk =
				params.status === 'ok' || params.ok === '1' || params.ok === 'true';
			const accountRefreshOk =
				(event === 'auth' && statusOk) ||
				(event === 'claim' && statusOk) ||
				(event === 'upgrade' && statusOk);
			if (accountRefreshOk) {
				const delivered = typeof params.key === 'string' ? params.key.trim() : '';
				this.settings.mdfAccountSignedOut = false;
				if (delivered.startsWith('MDF_')) {
					this.settings.mdfKey = delivered;
					this.settings.mdfKeyEnv = DEFAULT_CLOUDFLARE_ENV;
					this.settings.mdfKeyKind = 'user';
					this.setCloudflareKey(delivered, 'user');
					this.refreshSettingsUi();
				}
				await this.saveSettings();
				const mgr = this.projectServiceManager;
				if (mgr) {
					const r = await mgr.refreshCloudflareAccount();
					const plan = r.plan || this.settings.mdfKeyPlan || '—';
					const status = this.settings.mdfPlanStatus;
					const planLabel = status?.trialActive
						? this.i18n.t('studio.billing_trial')
						: plan.charAt(0).toUpperCase() + plan.slice(1);
					const welcome = r.success && event !== 'upgrade' && isNewTrial(status) && !!status?.trialEndsAt;
					new Notice(
						welcome
							? this.i18n.t('studio.plan_notice_welcome', {
									date: new Date(status?.trialEndsAt ?? 0).toLocaleDateString(),
								})
							: r.success
								? this.i18n?.t?.('ui.claim_refresh_ok')?.replace('{{plan}}', planLabel) ||
										`Signed in — plan: ${planLabel}`
								: this.i18n?.t?.('ui.claim_refresh_fail')?.replace('{{error}}', r.error || '') ||
										`Account refresh failed: ${r.error}`,
						welcome ? 10000 : 5000,
					);
					const openBilling =
						event === 'upgrade' || params.return === 'billing';
					if (openBilling) void this.studioComponent?.openBilling?.();
					else void this.studioComponent?.onAccountUpdated?.();
				}
			}
		});
		
		// Initialize core services (always needed)
		await this.initCore();
		
		// Platform-specific initialization
		if (Platform.isDesktop) {
			// Initialize absolute workspace path (PC-only)
			const adapter = this.app.vault.adapter;
			if (adapter instanceof FileSystemAdapter) {
				const basePath = adapter.getBasePath();
				this.vaultBasePath = basePath;
				this.absWorkspacePath = joinPath(basePath, this.pluginDir, 'workspace');
			}

			await this.initDesktopFeatures();
		} else {
			// Garden is desktop-only (manifest isDesktopOnly). Skip mobile Foundry wiring.
			await this.initMobileFeatures();
		}

		this.statusBar = this.addStatusBarItem();
		this.settingTab = new FridaySettingTab(this.app, this);
		this.addSettingTab(this.settingTab);
	}

	/**
	 * Initialize core services (common for all platforms)
	 */
	private async initCore(): Promise<void> {
		// Initialize i18n service first
		this.i18n = new I18nService(this);
		await this.i18n.init();
		
		// Note: License usage is fetched when user opens Settings page (not on startup)
		// This improves plugin startup performance
	}

	/**
	 * Initialize desktop-only features
	 */
	private async initDesktopFeatures(): Promise<void> {
		const { themeApiService } = await import('./theme/themeApiService');
		await import('./styles/mdf-tokens.css');
		
		this.themeApiService = themeApiService;

		await this.initializeWorkspace();

		registerStudio(this);

		// Folder context menu: open in MDFriday Digital Garden, or publish with it.
		this.registerEvent(
			this.app.workspace.on('file-menu', (menu, file) => {
				if (file instanceof TFolder) {
					this.addPublishMenuItems(menu, file);
				}
			})
		);

		// Keep pathConfigs / remote source_path in sync when vault paths change.
		this.registerEvent(
			this.app.vault.on('rename', (file, oldPath) => {
				void this.onVaultPathRenamed(file, oldPath);
			}),
		);
		this.registerEvent(
			this.app.vault.on('delete', (file) => {
				void this.onVaultPathDeleted(file.path);
			}),
		);

		this.addCommand({
			id: 'quick-share',
			name: this.i18n.t('menu.quick_share'),
			callback: () => {
				new Notice(this.i18n.t('messages.garden_folder_only'), 3000);
			},
		});

		this.addCommand({
			id: 'quick-publish',
			name: this.i18n.t('menu.publish_to_web'),
			callback: () => {
				const folder = this.resolveActiveFolderForGarden();
				if (!folder) {
					new Notice(this.i18n.t('messages.garden_folder_only'), 3000);
					return;
				}
				void this.publishToWeb(folder);
			},
		});
	}

	/**
	 * Open sidebar for a folder without publishing (config + load existing project).
	 */
	private addOpenInMdfridayMenuItem(menu: Menu, folder: TFolder) {
		menu.addItem(item => {
			item
				.setTitle(this.i18n.t('menu.open_in_mdfriday'))
				.setIcon(FRIDAY_ICON)
				.onClick(async () => {
					await this.openStudioAppFromFolder(folder);
				});
		});
	}

	/**
	 * Folder menus: Open in MDFriday Digital Garden + Publish with MDFriday Digital Garden.
	 */
	private addPublishMenuItems(menu: Menu, folder: TFolder) {
		this.addOpenInMdfridayMenuItem(menu, folder);
		menu.addItem(item => {
			item
				.setTitle(this.i18n.t('menu.publish_to_web'))
				.setIcon(FRIDAY_ICON)
				.onClick(async () => {
					await this.publishToWeb(folder);
				});
		});
	}

	/**
	 * Initialize workspace and Foundry services (PC-only)
	 */
	private async initializeWorkspace(): Promise<void> {
		try {
			// 动态导入 PC 专用的 Foundry 服务（从根目录）
			const {
				createObsidianWorkspaceService,
				createObsidianProjectService,
				createObsidianBuildService,
				createObsidianGlobalConfigService,
				createObsidianProjectConfigService,
				createObsidianServeService,
				createObsidianPublishService,
				createObsidianAuthService,
				createObsidianLicenseService,
				createObsidianCustomDomainService,
				createObsidianRemoteProjectService,
				createObsidianNewsletterService,
				CloudflareSession,
				MdfridayControlPlaneClient,
				LogLevel,
				setGlobalLogLevel,
			} = await import('@mdfriday/core');

		// Quiet in production builds; staging/local keep INFO/DEBUG for diagnostics
		{
			const name = logLevelForCloudflareEnv(DEFAULT_CLOUDFLARE_ENV);
			const level =
				name === 'debug' ? LogLevel.DEBUG
				: name === 'info' ? LogLevel.INFO
				: name === 'warn' ? LogLevel.WARN
				: LogLevel.ERROR;
			setGlobalLogLevel(level);
		}
			
		// Create workspace service（无需参数，使用 Node.js 默认实现）
		this.workspaceService = createObsidianWorkspaceService();
		
		// Get relative workspace path for Obsidian adapter
		const relativeWorkspacePath = joinVaultPath(this.pluginDir, 'workspace');
		
		// Ensure workspace directory exists using Obsidian's adapter
		if (!await this.app.vault.adapter.exists(relativeWorkspacePath)) {
			await this.app.vault.adapter.mkdir(relativeWorkspacePath);
		}
			
			// Check if workspace is already initialized (using absolute path)
			const existsResult = await this.workspaceService.workspaceExists(this.absWorkspacePath);
			
			if (existsResult.success && !existsResult.data) {
				// Workspace doesn't exist, initialize it
				const initResult = await this.workspaceService.initWorkspace(this.absWorkspacePath);
				
				if (!initResult.success) {
					console.error('[Friday] Failed to initialize workspace:', initResult.error);
				}
			} else if (!existsResult.success) {
				console.error('[Friday] Failed to check workspace existence:', existsResult.error);
			}
			
		// Initialize PC-only Foundry services（无参数，使用默认实现）
		this.foundryProjectService = createObsidianProjectService();
		this.foundryBuildService = createObsidianBuildService();
		this.foundryGlobalConfigService = createObsidianGlobalConfigService();
		this.foundryProjectConfigService = createObsidianProjectConfigService();
		
		// Endpoints first. DEFAULT_SETTINGS ships the URLs empty (first install / no saved URLs),
		// and every service below takes its `apiBaseUrl` at construction. Building any of them
		// from an empty base makes `/v1/projects` a relative URL ("Invalid URL").
		const endpoints = applyEnvEndpointsToSettings(this.settings);

		// Create HTTP client for Serve service (with publish support)
		const httpClient = createObsidianHttpClient();
		this.foundryServeService = createObsidianServeService(httpClient, {
			apiBaseUrl: endpoints.apiBaseUrl,
		});
		this.foundryPublishService = createObsidianPublishService(httpClient, {
			apiBaseUrl: endpoints.apiBaseUrl,
			publicBaseUrl: endpoints.publicBaseUrl,
		});

		// Account-level custom domains + remote projects share one Key holder.
		// Publish owns its own session (setKey), so every auth path goes through setCloudflareKey.
		const sessionControlPlane = new MdfridayControlPlaneClient(
			endpoints.apiBaseUrl,
			httpClient,
		);
		this.cloudflareSession = new CloudflareSession(sessionControlPlane);
		this.syncCloudflareSession();
		const dnsBackends = createDnsCredentialBackends(this);
		this.foundryCustomDomainService = createObsidianCustomDomainService(httpClient, {
			apiBaseUrl: endpoints.apiBaseUrl,
			session: this.cloudflareSession,
			dnsTransport: new ObsidianDnsTransport(),
			secretBackend: dnsBackends.secretBackend,
			indexBackend: dnsBackends.indexBackend,
			projectConfigStore: {
				loadConfig: async (projectName: string) => {
					const workspace = this.absWorkspacePath;
					const result = await this.foundryProjectConfigService?.list(
						workspace,
						projectName,
					);
					return (result?.success && result.data?.config ? result.data.config : {}) as Record<
						string,
						unknown
					>;
				},
				saveConfig: async (projectName: string, patch: Record<string, unknown>) => {
					const workspace = this.absWorkspacePath;
					for (const [key, value] of Object.entries(patch)) {
						await this.foundryProjectConfigService?.set(
							workspace,
							projectName,
							key,
							value,
						);
					}
				},
			},
		});
		this.foundryRemoteProjectService = createObsidianRemoteProjectService(httpClient, {
			apiBaseUrl: endpoints.apiBaseUrl,
			session: this.cloudflareSession,
		});
		this.foundryNewsletterService = createObsidianNewsletterService(httpClient, {
			apiBaseUrl: endpoints.apiBaseUrl,
			session: this.cloudflareSession,
		});

		// Persist the resolved env and reconcile the Key with it (the URLs above are already final).
		await this.applyCloudflareEnv({ persist: true });
		
		// Auth / License only — Hugoverse domain service is deprecated;
		// custom domains use foundryCustomDomainService above.
		const identityHttpClient = createObsidianIdentityHttpClient();
		this.foundryAuthService = createObsidianAuthService(identityHttpClient);
		this.foundryLicenseService = createObsidianLicenseService(identityHttpClient);

	// Create Project Service Manager
	if (this.foundryProjectService && this.foundryProjectConfigService) {
		this.projectServiceManager = new ProjectServiceManager(this);
	}

	// Create License State Manager (optional — Cloudflare guest publish does not require license).
	// Pass null for legacy Hugoverse domain API (deprecated).
	if (this.foundryLicenseService && this.foundryAuthService) {
		this.licenseState = new LicenseStateManager(
			this.foundryLicenseService,
			this.foundryAuthService,
			null,
			this.absWorkspacePath
		);

		try {
			await this.licenseState.initialize();
		} catch (error) {
			console.debug('[Friday] License init skipped (Cloudflare guest mode):', error);
		}
	}

		// Load settings from Foundry Global Config (merge with local settings)
		await this.loadSettingsFromFoundryGlobalConfig();
		} catch (error) {
			console.error('[Friday] Error initializing workspace:', error);
		}
	}

	/**
	 * Mobile is unsupported for MDFriday Digital Garden (isDesktopOnly).
	 * Keep a no-op so accidental loads do not pull mobile Foundry repos.
	 */
	private async initMobileFeatures(): Promise<void> {
		new Notice(
			this.i18n?.t?.('messages.garden_desktop_only') ||
				'MDFriday Digital Garden is desktop only.',
			5000,
		);
		console.debug('[MDFriday Digital Garden] Mobile init skipped (desktop-only plugin).');
	}

	private uniqueProjectNameForPath(vaultPath: string, baseName: string): string {
		const safe = vaultPath.replace(/[\\/]/g, '__').replace(/\.md$/i, '');
		return safe.length > 0 ? safe : baseName;
	}

	private async findLocalProjectByVaultPath(vaultPath: string): Promise<ObsidianProjectInfo | null> {
		if (!this.foundryProjectService || !this.absWorkspacePath) return null;
		try {
			const result = await this.foundryProjectService.listProjects(this.absWorkspacePath);
			if (!result.success || !result.data) return null;
			for (const project of result.data) {
				const primary = projectPrimaryVaultPath(this, project);
				if (pathsEqual(primary, vaultPath)) {
					return project;
				}
			}
		} catch (error) {
			console.error('[Friday] Error listing projects for path match:', error);
		}
		return null;
	}

	/**
	 * Get project name from folder or file selection
	 */
	private getProjectNameFromSelection(folder: TFolder | null, file: TFile | null): string | null {
		if (folder) {
			return folder.name;
		} else if (file) {
			return file.basename;
		}
		return null;
	}

	/**
	 * Get Foundry project by name
	 */
	private async getFoundryProject(projectName: string): Promise<ObsidianProjectInfo | null> {
		if (!this.foundryProjectService) {
			return null;
		}

		try {
			const result = await this.foundryProjectService.getProjectInfo(this.absWorkspacePath, projectName);
			if (result.success && result.data) {
				return result.data;
			}
		} catch (error) {
			console.error('[Friday] Error getting project:', error);
		}
		return null;
	}

	// ==================== Project Management ====================

	/**
	 * Create new Foundry project (simplified - only creates project)
	 */
	async createStudioProject(rawName: string): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
		const name = rawName.trim().replace(/[\\/]/g, '-');
		if (!name) return { ok: false, error: 'need_name' };
		const existing = this.app.vault.getAbstractFileByPath(name);
		let folder: TFolder | null = existing instanceof TFolder ? existing : null;
		if (existing && !folder) return { ok: false, error: 'name_taken' };
		if (!folder) {
			try {
				folder = await this.app.vault.createFolder(name);
			} catch {
				return { ok: false, error: 'failed' };
			}
		}
		const created = await this.createFoundryProject(name, folder, null);
		return created ? { ok: true, name } : { ok: false, error: 'failed' };
	}

	/**
	 * Reuse the project linked to this folder, or create one with the default configuration.
	 * Used by New App and by right-click "Open in MDFriday Digital Garden".
	 */
	async ensureStudioAppForFolder(
		folder: TFolder
	): Promise<{ ok: true; name: string } | { ok: false }> {
		try {
			const vaultPath = folder.isRoot() ? '/' : normalizeVaultPath(folder.path) || folder.path;
			const existingByPath = folder.isRoot()
				? await this.findStudioProjectForRoot()
				: await this.findLocalProjectByVaultPath(vaultPath);
			if (existingByPath && !existingByPath.name.startsWith('_mdf_')) {
				return { ok: true, name: existingByPath.name };
			}

			let projectName = folder.isRoot()
				? this.app.vault.getName()
				: this.getProjectNameFromSelection(folder, null);
			if (!projectName) return { ok: false };

			const existingProject = await this.getFoundryProject(projectName);
			if (existingProject) {
				const primary = projectPrimaryVaultPath(this, existingProject);
				const samePath = folder.isRoot()
					? this.isVaultRootSource(primary)
					: !primary || pathsEqual(primary, vaultPath);
				if (samePath) return { ok: true, name: projectName };
				projectName = this.uniqueProjectNameForPath(
					folder.isRoot() ? this.app.vault.getName() : vaultPath,
					projectName
				);
				const collision = await this.getFoundryProject(projectName);
				if (collision) {
					const collisionPath = projectPrimaryVaultPath(this, collision);
					const collisionMatches = folder.isRoot()
						? this.isVaultRootSource(collisionPath)
						: pathsEqual(collisionPath, vaultPath);
					if (collisionMatches) return { ok: true, name: projectName };
				}
			}

			const created = await this.createFoundryProject(projectName, folder, null);
			return created ? { ok: true, name: projectName } : { ok: false };
		} catch {
			return { ok: false };
		}
	}

	private isVaultRootSource(primary: string | null): boolean {
		if (primary == null) return false;
		const normalized = primary.replace(/\\/g, '/').replace(/\/+$/, '');
		const base = this.vaultBasePath?.replace(/\\/g, '/').replace(/\/+$/, '');
		return normalized === '' || normalized === '/' || (!!base && normalized === base);
	}

	private async findStudioProjectForRoot(): Promise<ObsidianProjectInfo | null> {
		if (!this.foundryProjectService || !this.absWorkspacePath) return null;
		const result = await this.foundryProjectService.listProjects(this.absWorkspacePath);
		if (!result.success || !result.data) return null;
		for (const project of result.data) {
			if (project.name.startsWith('_mdf_')) continue;
			const primary = projectPrimaryVaultPath(this, project);
			if (this.isVaultRootSource(primary)) return project;
			const sources = [
				project.fileLink?.sourcePath,
				...(project.contentLinks ?? []).map((link) => link.sourcePath)
			];
			if (sources.some((source) => this.isVaultRootSource(source ?? null))) return project;
		}
		return null;
	}

	/**
	 * Open Studio on the agent page for a folder, creating its project when needed.
	 * Opening starts the local preview. Publishing skips the local preview and publishes directly.
	 */
	async openStudioAppFromFolder(folder: TFolder, options: { publish?: boolean } = {}): Promise<void> {
		const result = await this.ensureStudioAppForFolder(folder);
		await activateStudioView(this);
		if (!result.ok) {
			new Notice(studioT(this, 'apps_create_failed'));
			return;
		}
		const publish = options.publish === true;
		const request = { name: result.name, preview: !publish, publish };
		if (this.studioComponent?.openApp) {
			await this.studioComponent.openApp(request);
		} else {
			this.pendingStudioApp = request;
		}
	}

	pendingStudioApp: { name: string; preview: boolean; publish?: boolean } | null = null;

	private async createFoundryProject(projectName: string, folder: TFolder | null, file: TFile | null): Promise<boolean> {
		try {
			// Collect initial configuration with project context (now async)
			const initialConfig = await this.collectInitialConfig(projectName, folder, file);

			// Create project through ProjectServiceManager
			const result = await this.projectServiceManager.createProject({
				name: projectName,
				folder,
				file,
				initialConfig
			});

			if (!result.success) {
				throw new Error(result.error);
			}

			return true;

		} catch (error) {
			console.error('[Friday] Error creating project:', error);
			return false;
		}
	}

	/**
	 * Collect initial configuration for new project
	 * Prepares complete configuration including baseURL, title, theme, etc.
	 * 
	 * @param projectName - Project name
	 * @param folder - Selected folder (if folder project)
	 * @param file - Selected file (if file project)
	 * @returns Complete initial configuration
	 */
	private async collectInitialConfig(projectName: string, folder: TFolder | null, file: TFile | null): Promise<Record<string, unknown>> {
		const publishMethod = normalizePublishMethod();
		
		// Determine if this is a folder project
		const isFolder = folder !== null;
		
		// Default theme from catalog (Foundry downloads pack from module.imports.path)
		const defaultEntry = await resolveDefaultTheme(this, isFolder);
		
		// Base config (baseURL "/", theme, params, publish): shared with the e2e driver.
		const config = buildInitialProjectConfig({
			projectName,
			publishMethod,
			defaultEntry,
			useInternalRenderer: defaultEntry?.tags
				? shouldUseInternalRenderer(defaultEntry.tags)
				: true,
		});

		// Scan folder structure if this is a folder project
		if (folder && this.projectServiceManager && this.vaultBasePath) {
			try {
				const absoluteFolderPath = path.join(this.vaultBasePath, folder.path);
				
				const scanResult = await this.projectServiceManager.scanFolderStructure(absoluteFolderPath);
				
				if (scanResult && scanResult.success && scanResult.data) {
					// Generate languages configuration from scan result
					config.languages = this.generateLanguagesConfig(scanResult.data);
				} else {
					console.warn('[Friday] Folder scan failed, using default language config');
					// Fallback: default single language
					config.languages = {
						en: {
							contentDir: 'content',
							weight: 1
						}
					};
				}
			} catch (error) {
				console.error('[Friday] Error scanning folder structure:', error);
				// Fallback: default single language
				config.languages = {
					en: {
						contentDir: 'content',
						weight: 1
					}
				};
			}
		}

		return config;
	}

	/**
	 * 从文件夹路径获取 vault-relative 路径
	 */
	getVaultRelativePath(absolutePath: string): string {
		if (this.vaultBasePath) {
			// Use path.relative to get the relative path
			const relativePath = path.relative(this.vaultBasePath, absolutePath);
			
			// Convert Windows backslashes to forward slashes (Obsidian convention)
			// This ensures cross-platform compatibility
			return relativePath.replace(/\\/g, '/');
		}
		// Fallback: return the path as-is if we can't determine the base path
		return absolutePath;
	}

	/**
	 * 从扫描结果生成 languages 配置
	 */
	private generateLanguagesConfig(scanResult: ObsidianFolderStructureInfo): Record<string, unknown> {
		const languages: Record<string, unknown> = {};

		if (scanResult.isStructured && scanResult.contentFolders.length > 0) {
			// 多语言结构：根据扫描结果生成配置
			for (const contentFolder of scanResult.contentFolders) {
				languages[contentFolder.languageCode] = {
					contentDir: this.extractContentDirName(contentFolder.path),
					weight: contentFolder.weight
				};
			}
		} else {
			// 非结构化或空文件夹：生成默认单语言配置
			languages['en'] = {
				contentDir: 'content',
				weight: 1
			};
		}

		return languages;
	}

	/**
	 * 从完整路径中提取 content 目录名
	 * 例如: /path/to/vault/myfolder/content.zh -> content.zh
	 */
	private extractContentDirName(absolutePath: string): string {
		return path.basename(absolutePath);
	}

	/**
	 * Get Foundry project config as a map
	 */
	async getFoundryProjectConfigMap(projectName: string): Promise<Record<string, unknown>> {
		if (!this.foundryProjectConfigService) {
			return {};
		}

		try {
			const result = await this.foundryProjectConfigService.list(
				this.absWorkspacePath,
				projectName
			);

			if (result.success && result.data) {
				return result.data.config || {};
			}
		} catch (error) {
			console.error('[Friday] Error getting project config:', error);
		}
		return {};
	}


	/**
	 * Active file's parent folder, or the selected folder in the file explorer when available.
	 */
	private resolveActiveFolderForGarden(): TFolder | null {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const file = view?.file;
		if (file instanceof TFile) {
			const parent = file.parent;
			if (parent instanceof TFolder) return parent;
		}
		return null;
	}

	/**
	 * Right-click "Publish with MDFriday Digital Garden": open panel, apply defaults, publish immediately.
	 * Folder → themed wiki site. Ignores saved path config. Notes are not published here.
	 */
	private async publishToWeb(folder: TFolder) {
		if (!(folder instanceof TFolder)) {
			new Notice(this.i18n.t('messages.garden_folder_only'), 3000);
			return;
		}

		await this.openStudioAppFromFolder(folder, { publish: true });
	}

	private async onVaultPathRenamed(file: TAbstractFile, oldPath: string) {
		const newPath = file.path;
		const configsChanged = migratePathConfigsOnRename(this, oldPath, newPath);
		if (configsChanged) {
			await this.saveSettings();
		}

		const matched = await this.findLocalProjectByVaultPath(oldPath);
		// Also match projects whose path is under a renamed folder
		let projectsToRemap: ObsidianProjectInfo[] = matched ? [matched] : [];
		if (!matched && this.foundryProjectService && this.absWorkspacePath) {
			try {
				const listed = await this.foundryProjectService.listProjects(this.absWorkspacePath);
				const oldN = normalizeVaultPath(oldPath);
				projectsToRemap = (listed.data || []).filter((p) => {
					const primary = projectPrimaryVaultPath(this, p);
					return primary === oldN || (primary?.startsWith(oldN + '/') ?? false);
				});
			} catch {
				/* ignore */
			}
		}

		for (const project of projectsToRemap) {
			if (!this.foundryProjectService || !this.absWorkspacePath) break;
			const beforePrimary = projectPrimaryVaultPath(this, project);
			const remapped = await this.foundryProjectService.remapProjectSourcePaths(
				this.absWorkspacePath,
				project.name,
				(stored) => remapPathAfterRename(stored, oldPath, newPath, this),
			);
			const cfId = remapped.data?.cloudflareProjectId;
			if (cfId && this.settings.mdfKey && this.foundryPublishService) {
				const nextPrimary = beforePrimary
					? normalizeVaultPath(
							remapPathAfterRename(beforePrimary, oldPath, newPath, this),
						)
					: normalizeVaultPath(newPath);
				if (nextPrimary) {
					await this.foundryPublishService.updateRemoteProject(
						this.settings.mdfKey,
						cfId,
						{ sourcePath: nextPrimary },
					);
				}
			}
		}

	}

	private async onVaultPathDeleted(vaultPath: string) {
		if (deletePathConfigKey(this, vaultPath)) {
			await this.saveSettings();
		}
	}


	onunload() {
		// Do not detach leaves — Obsidian restores leaf location; detaching resets it.
	}

	/**
	 * Open Account in the system browser for plugin claim / upgrade.
	 * - With a local Key: pass it for claim / upgrade (Guest→Free or paid).
	 * - Without a Key: open intent-only URL (no Turnstile / Guest mint).
	 *   Account mints a user MDF_ Key after Google and returns it via deep link.
	 * Guest Key is minted silently on publish (no Turnstile UI on Garden main path).
	 */
	async openAccountInBrowser(opts?: {
		intent?: 'claim' | 'upgrade';
		purpose?: 'claim' | 'upgrade';
		plan?: 'personal' | 'pro';
		returnTo?: 'billing';
	}): Promise<void> {
		const purpose: 'claim' | 'upgrade' =
			opts?.purpose === 'upgrade' || opts?.intent === 'upgrade' ? 'upgrade' : 'claim';
		const signedIn = Boolean(
			this.settings.mdfKey &&
				this.settings.mdfKeyKind === 'user' &&
				!this.settings.mdfAccountSignedOut,
		);
		const key = this.settings.mdfKey || null;
		const base = resolveAccountBaseUrl(this.settings);
		const returnEvent = purpose === 'upgrade' ? 'upgrade' : 'claim';
		const q = new URLSearchParams({
			purpose,
			source: 'plugin',
			plugin: OBSIDIAN_PROTOCOL_PLUGIN,
		});
		if (purpose === 'claim' || !signedIn) {
			q.set('intent', 'claim');
			if (key) q.set('key', key);
		} else {
			q.set('claimed', '1');
			// Lets the website refuse to charge a different account signed in to the browser.
			const accountId = this.settings.mdfPlanStatus?.userId;
			if (accountId) q.set('account', accountId);
		}
		if (purpose === 'upgrade') {
			q.set('return', opts?.returnTo || 'billing');
			if (opts?.plan === 'personal' || opts?.plan === 'pro') q.set('plan', opts.plan);
		}
		q.set(
			'return_protocol',
			`obsidian://${OBSIDIAN_PROTOCOL_ACTION}?plugin=${OBSIDIAN_PROTOCOL_PLUGIN}&event=${returnEvent}&status=ok${purpose === 'upgrade' ? '&return=billing' : ''}`,
		);
		window.open(`${base}/?${q.toString()}`);
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData()) as FridaySettings;
		// Compile-time env always wins — ignore persisted cloudflareEnv / auto.
		this.settings.cloudflareEnv = DEFAULT_CLOUDFLARE_ENV;
		if (!this.settings.downloadServer) {
			this.settings.downloadServer = 'global';
		}
		if (!this.settings.pathConfigs) {
			this.settings.pathConfigs = {};
		}
		// Own copies: never share the DEFAULT_SETTINGS containers.
		this.settings.dnsCredentialIndex = Array.isArray(this.settings.dnsCredentialIndex)
			? [...this.settings.dnsCredentialIndex]
			: [];
		this.settings.dnsCredentialSecrets = { ...(this.settings.dnsCredentialSecrets ?? {}) };
		this.settings.offerImagePaths = { ...(this.settings.offerImagePaths ?? {}) };
		this.settings.newsletterPostalAddress =
			typeof this.settings.newsletterPostalAddress === 'string' ? this.settings.newsletterPostalAddress : '';
		{
			const sp = this.settings.storeProfile;
			this.settings.storeProfile = {
				displayName: typeof sp?.displayName === 'string' ? sp.displayName : '',
				handle: typeof sp?.handle === 'string' ? sp.handle : '',
				bio: typeof sp?.bio === 'string' ? sp.bio : '',
				avatar: typeof sp?.avatar === 'string' ? sp.avatar : '',
				socials: Array.isArray(sp?.socials)
					? sp.socials
							.filter((s): s is { id: string; link: string } => !!s && typeof s === 'object')
							.map((s) => ({
								id: typeof s.id === 'string' ? s.id : '',
								link: typeof s.link === 'string' ? s.link : '',
							}))
							.filter((s) => s.id && s.link)
					: [],
			};
		}
		// Migrate legacy guest token → mdfKey (one-shot)
		if (!this.settings.mdfKey && this.settings.cloudflareGuestToken) {
			this.settings.mdfKey = this.settings.cloudflareGuestToken;
			this.settings.mdfKeyKind = 'guest';
			this.settings.mdfKeyEnv = this.settings.mdfKeyEnv ?? DEFAULT_CLOUDFLARE_ENV;
			this.settings.cloudflareGuestToken = null;
			await this.persistSettings();
		}
		// Ensure every vault has a stable workspace id (syncs with this vault's data.json).
		if (!this.settings.workspaceId || !String(this.settings.workspaceId).trim()) {
			this.settings.workspaceId = this.generateWorkspaceId();
			await this.persistSettings();
		}
		if (this.migrateLocalSecrets()) {
			await this.persistSettings();
		}
	}

	/**
	 * Move DNS and Creem secrets out of data.json into Obsidian SecretStorage.
	 * Returns true when data.json still held a secret that must be stripped.
	 */
	private migrateLocalSecrets(): boolean {
		const storage = this.app.secretStorage;
		let diskHeldSecret = false;
		const legacyDns = this.settings.dnsCredentialSecrets ?? {};
		for (const [id, value] of Object.entries(legacyDns)) {
			if (!value) continue;
			diskHeldSecret = true;
			if (!readObsidianSecret(storage, id)) writeObsidianSecret(storage, id, value);
		}
		this.settings.dnsCredentialSecrets = {};

		const legacyApiKey = this.settings.paymentApiKey;
		const legacyWebhook = this.settings.paymentWebhookSecret;
		if (legacyApiKey) {
			diskHeldSecret = true;
			if (!readObsidianSecret(storage, PAYMENT_API_KEY_SECRET_ID)) {
				writeObsidianSecret(storage, PAYMENT_API_KEY_SECRET_ID, legacyApiKey);
			}
		}
		if (legacyWebhook) {
			diskHeldSecret = true;
			if (!readObsidianSecret(storage, PAYMENT_WEBHOOK_SECRET_ID)) {
				writeObsidianSecret(storage, PAYMENT_WEBHOOK_SECRET_ID, legacyWebhook);
			}
		}
		this.settings.paymentApiKey = readObsidianSecret(storage, PAYMENT_API_KEY_SECRET_ID);
		this.settings.paymentWebhookSecret = readObsidianSecret(storage, PAYMENT_WEBHOOK_SECRET_ID);
		return diskHeldSecret;
	}

	private syncPaymentSecrets(): void {
		const storage = this.app.secretStorage;
		if (this.settings.paymentApiKey) {
			writeObsidianSecret(storage, PAYMENT_API_KEY_SECRET_ID, this.settings.paymentApiKey);
		} else {
			deleteObsidianSecret(storage, PAYMENT_API_KEY_SECRET_ID);
		}
		if (this.settings.paymentWebhookSecret) {
			writeObsidianSecret(storage, PAYMENT_WEBHOOK_SECRET_ID, this.settings.paymentWebhookSecret);
		} else {
			deleteObsidianSecret(storage, PAYMENT_WEBHOOK_SECRET_ID);
		}
	}

	private async persistSettings(): Promise<void> {
		this.settings.dnsCredentialSecrets = {};
		await this.saveData({
			...this.settings,
			dnsCredentialSecrets: {},
			paymentApiKey: null,
			paymentWebhookSecret: null,
		});
	}

	/** New UUID for this vault — also used when the user regenerates in Settings. */
	generateWorkspaceId(): string {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return crypto.randomUUID();
		}
		return `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
	}

	/** Current vault workspace id (never empty after loadSettings). */
	getWorkspaceId(): string {
		const id = (this.settings.workspaceId || '').trim();
		if (id) return id;
		const next = this.generateWorkspaceId();
		this.settings.workspaceId = next;
		return next;
	}

	/** Drop Key + account cache (env mismatch or revoked Key). */
	clearMdfKey(_reason?: string): void {
		if (!this.settings.mdfKey && !this.settings.mdfKeyEnv) return;
		this.settings.mdfKey = null;
		this.settings.mdfKeyEnv = null;
		this.settings.mdfKeyKind = null;
		this.settings.mdfKeyPlan = null;
		this.settings.mdfStorageBytes = null;
		this.settings.mdfQuotaStorageBytes = null;
		this.settings.mdfContentExpiresAt = null;
		this.settings.mdfProjectCount = null;
		this.settings.mdfQuotaMaxProjects = null;
		this.settings.mdfQuotaRetentionDays = null;
		this.settings.mdfQuotaMaxCustomDomains = null;
		this.settings.mdfQuotaFeatures = null;
		this.settings.mdfAccountEmail = null;
		this.settings.mdfPlanStatus = null;
		this.settings.mdfAccountSignedOut = false;
		this.foundryPublishService?.setKey?.('', 'guest');
		this.cloudflareSession?.clear();
		this.refreshSettingsUi();
	}

	/** Set the MDF Key on publish and on the shared custom-domain session together. */
	setCloudflareKey(key: string, kind: 'guest' | 'user'): void {
		this.foundryPublishService?.setKey?.(key, kind);
		this.cloudflareSession?.setKey(key, kind);
	}

	/** Seed the custom-domain session from the persisted Key (startup, or before domain UI calls). */
	syncCloudflareSession(): void {
		const session = this.cloudflareSession;
		if (!session) return;
		const key = this.settings.mdfKey;
		if (!key) {
			if (session.getKey()) session.clear();
			return;
		}
		const kind = this.settings.mdfKeyKind === 'user' ? 'user' : 'guest';
		if (session.getKey() !== key || session.getKind() !== kind) {
			session.setKey(key, kind);
		}
	}

	/**
	 * Open this plugin's settings tab (private `app.setting` API — no public equivalent).
	 * Optional section scrolls to Domains or Payments (account-level inventory).
	 */
	openSettingsTab(opts?: { section?: 'domains' | 'payments' }): void {
		const setting = (this.app as unknown as {
			setting?: { open: () => void; openTabById: (id: string) => void };
		}).setting;
		if (!setting) return;
		setting.open();
		setting.openTabById(this.manifest.id);
		if (!opts?.section) return;
		const selector =
			opts.section === 'payments' ? '.mdfriday-payments-group' : '.mdfriday-domains-group';
		window.setTimeout(() => {
			document.querySelector(selector)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}, 150);
	}

	/** GET /v1/account with this Key against the given API — false if unknown / revoked. */
	async probeMdfKey(key: string, apiBaseUrl: string): Promise<boolean> {
		const base = apiBaseUrl.replace(/\/$/, '');
		if (!key || !base) return false;
		try {
			const res = await requestUrl({
				url: `${base}/v1/account`,
				method: 'GET',
				headers: { Authorization: `Bearer ${key}` },
				throw: false,
			});
			return res.status >= 200 && res.status < 300;
		} catch {
			return false;
		}
	}

	/**
	 * Apply compile-time Cloudflare env → endpoints + live Foundry client.
	 * Drops a Key that belongs to another env (dev=staging vs release=production).
	 */
	async applyCloudflareEnv(opts: { persist?: boolean; noticeOnSwitch?: boolean } = {}): Promise<CloudflareEnvResolved> {
		const resolved = DEFAULT_CLOUDFLARE_ENV;
		const keyEnv = this.settings.mdfKeyEnv;
		const existingKey = this.settings.mdfKey;

		const endpoints = applyEnvEndpointsToSettings(this.settings, resolved);
		registerMdfridayApiBaseUrl(endpoints.apiBaseUrl);
		this.cloudflareEnvEpoch += 1;

		if (Platform.isDesktop && this.themeApiService) {
			this.themeApiService.clearCache();
		}

		this.foundryPublishService?.applyCloudflareEndpoints({
			apiBaseUrl: endpoints.apiBaseUrl,
			publicBaseUrl: endpoints.publicBaseUrl,
		});
		this.foundryCustomDomainService?.applyCloudflareEndpoints({
			apiBaseUrl: endpoints.apiBaseUrl,
			publicBaseUrl: endpoints.publicBaseUrl,
		});
		// ObsidianRemoteProjectService has no endpoint hot-swap (its control plane is fixed at
		// construction). That is safe: the env is compile-time constant and initializeWorkspace
		// builds it from `applyEnvEndpointsToSettings`, so its URL is final from the start.

		if (existingKey) {
			if (keyEnv && keyEnv !== resolved) {
				this.clearMdfKey(`env ${keyEnv} → ${resolved}`);
				if (opts.noticeOnSwitch !== false) {
					new Notice(
						`MDFriday Key was for ${keyEnv}; cleared for ${resolved}. Publish once to mint a new Guest Key.`,
						6000,
					);
				}
			} else if (!keyEnv) {
				// Legacy installs: Key may be from production while this build is staging (or reverse).
				const alive = await this.probeMdfKey(existingKey, endpoints.apiBaseUrl);
				if (alive) {
					this.settings.mdfKeyEnv = resolved;
				} else {
					this.clearMdfKey('legacy key not on current API');
					if (opts.noticeOnSwitch !== false) {
						new Notice(
							`MDFriday Key is not valid on ${resolved} (${endpoints.apiBaseUrl}). Cleared — publish once to mint a new Guest Key.`,
							7000,
						);
					}
				}
			}
		}

		if (opts.persist !== false) {
			await this.saveData(this.settings);
		}
		return resolved;
	}

	/**
	 * Open hosted Turnstile challenge and wait for deep link token.
	 * Local env returns null (API skips Turnstile).
	 */
	async requestTurnstileToken(timeoutMs = 120_000): Promise<string | null> {
		const resolved = this.settings.cloudflareResolvedEnv || 'staging';
		const challengeUrl = endpointsForEnv(resolved).guestChallengeUrl;
		if (!challengeUrl) return null;

		if (this.turnstileWaiter) {
			this.turnstileWaiter.reject(new Error('Turnstile challenge superseded'));
			window.clearTimeout(this.turnstileWaiter.timer);
			this.turnstileWaiter = null;
		}

		new Notice('Complete the security check in your browser…', 6000);
		window.open(challengeUrl, '_blank');

		return new Promise<string>((resolve, reject) => {
			const timer = window.setTimeout(() => {
				this.turnstileWaiter = null;
				reject(new Error('Turnstile challenge timed out — open Account / try again'));
			}, timeoutMs);
			this.turnstileWaiter = { resolve, reject, timer };
		});
	}

	resolveTurnstileToken(token: string): void {
		if (!this.turnstileWaiter) {
			new Notice('Received turnstile token (no pending challenge). Try publish again.', 4000);
			return;
		}
		window.clearTimeout(this.turnstileWaiter.timer);
		const { resolve } = this.turnstileWaiter;
		this.turnstileWaiter = null;
		resolve(token);
		new Notice('Security check OK — continuing…', 3000);
	}

	/** Re-index / re-render Obsidian settings after mdfKey or related fields change. */
	refreshSettingsUi(): void {
		try {
			this.settingTab?.update();
		} catch (e) {
			console.warn('[Friday] settings UI refresh failed', e);
		}
	}

	async saveSettings() {
		this.syncPaymentSecrets();
		await this.persistSettings();
		
		if (Platform.isDesktop && this.foundryGlobalConfigService && this.absWorkspacePath) {
			await this.saveSettingsToFoundryGlobalConfig();
		}
	}
	
	private async saveSettingsToFoundryGlobalConfig() {
		if (!this.foundryGlobalConfigService || !this.absWorkspacePath) {
			return;
		}
		
		try {
			const next = {
				downloadServer: this.settings.downloadServer,
				publishMethod: 'cloudflare',
			};
			if (
				this.lastFoundryGlobalConfig &&
				this.lastFoundryGlobalConfig.downloadServer === next.downloadServer &&
				this.lastFoundryGlobalConfig.publishMethod === next.publishMethod
			) {
				return;
			}

			const config = this.foundryGlobalConfigService;
			const workspace = this.absWorkspacePath;
			const setMany = (
				config as { setMany?: (path: string, entries: Record<string, unknown>) => Promise<unknown> }
			).setMany;

			if (typeof setMany === 'function') {
				await setMany.call(config, workspace, {
					'site.downloadServer': next.downloadServer,
					'publish.method': next.publishMethod,
				});
			} else {
				await config.set(workspace, 'site.downloadServer', next.downloadServer);
				await config.set(workspace, 'publish.method', next.publishMethod);
			}
			this.lastFoundryGlobalConfig = next;
		} catch (error) {
			console.error('[Friday] Error saving settings to Global Config:', error);
		}
	}

	private async loadSettingsFromFoundryGlobalConfig() {
		if (!this.foundryGlobalConfigService || !this.absWorkspacePath) {
			return;
		}
		
		try {
			const config = this.foundryGlobalConfigService;
			const workspace = this.absWorkspacePath;
			const listResult = await config.list(workspace);
			
			if (!listResult.success || !listResult.data?.config) {
				return;
			}
			
			const foundryConfig = listResult.data.config as Record<string, unknown>;
			const siteConfig = foundryConfig['site'];
			const downloadServer =
				siteConfig &&
				typeof siteConfig === 'object' &&
				'downloadServer' in siteConfig
					? (siteConfig as { downloadServer?: unknown }).downloadServer
					: undefined;
			if (downloadServer === 'global' || downloadServer === 'east') {
				this.settings.downloadServer = downloadServer;
			}
			const publishConfig = foundryConfig['publish'];
			const publishMethod =
				publishConfig &&
				typeof publishConfig === 'object' &&
				'method' in publishConfig
					? (publishConfig as { method?: unknown }).method
					: undefined;
			if (
				(downloadServer === 'global' || downloadServer === 'east') &&
				publishMethod === 'cloudflare'
			) {
				this.lastFoundryGlobalConfig = {
					downloadServer,
					publishMethod: 'cloudflare',
				};
			}
		} catch (error) {
			console.error('[Friday] Error loading settings from Global Config:', error);
		}
	}

	async status(text: string) {
		this.statusBar.setText(text)
	}
	
}
