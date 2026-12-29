/**
 * Newsletter orchestration on the Obsidian side.
 *
 * Delegates all API calls to `@mdfriday/core`'s `ObsidianNewsletterService`,
 * local SSG build to `foundryBuildService` + `transformBuiltNewsletterDir`,
 * and R2 release upload to `foundryPublishService` (`kind: 'newsletter'`).
 */
import * as fs from 'fs';
import * as path from 'path';
import { parseYaml, requestUrl, type TFile } from 'obsidian';
import {
	buildNewsletterThemeParams,
	listNewsletterImageAssets,
	renderPreviewEmail,
	rewriteNewsletterImageAssets,
	type NewsletterMetadata,
	transformBuiltNewsletterDir,
	type EmailArtifact,
	type NewsletterFsPort,
	type NewsletterWebVisibility,
	type ObsidianNewsletterService,
	type PreflightReport,
} from '@mdfriday/core';
import type FridayPlugin from '../main';
import { resolveApiBaseUrl } from '../cloudflare-env';
import { themeApiService } from '../theme/themeApiService';
import { entryToMdfridayParams, entryToModuleImport } from '../theme/theme-config';
import type { CatalogEntry } from '../theme/types';
import {
	buildNewsletterMarkdownWithFrontmatter,
	parseNoteForNewsletter,
	pickNewsletterTheme,
	type ParsedNewsletterNote,
} from './newsletter-core';
import { prepareNewsletterMedia } from './newsletter-media';

const NEWSLETTER_LOCAL_PROJECT_NAME = '_mdf_newsletter_build';

export interface BuiltNewsletterResult {
	projectName: string;
	projectPath: string;
	publicDir: string;
	theme: CatalogEntry;
	artifact: EmailArtifact;
	preflight: PreflightReport;
	inlinedStylesheets: string[];
	missingStylesheets: string[];
	metadata: NewsletterMetadata;
	/** Images referenced by the issue that could not be found. */
	missingMedia: string[];
}

export interface PublishedNewsletterReleaseResult {
	projectId: string;
	releaseId: string;
	newsletterUrl: string;
	filesUploaded: number;
	bytesTransferred: number;
}

export interface AudienceSiteOption {
	id: string;
	title: string;
	kind: string;
	publicUrl?: string;
}

function createNodeNewsletterFsPort(): NewsletterFsPort {
	return {
		async readText(filePath: string): Promise<string> {
			return fs.promises.readFile(filePath, 'utf8');
		},
		async writeText(filePath: string, content: string): Promise<void> {
			await fs.promises.writeFile(filePath, content, 'utf8');
		},
		async removeFile(filePath: string): Promise<void> {
			await fs.promises.rm(filePath, { force: true });
		},
		async exists(filePath: string): Promise<boolean> {
			try {
				await fs.promises.access(filePath);
				return true;
			} catch {
				return false;
			}
		},
	};
}

export function getNewsletterService(plugin: FridayPlugin): ObsidianNewsletterService | null {
	return plugin.foundryNewsletterService ?? null;
}

/**
 * Lists published site projects (`note` / `folder`) that can serve as subscriber audience sources.
 */
export async function listAudienceSiteOptions(plugin: FridayPlugin): Promise<AudienceSiteOption[]> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) return [];
	const res = await mgr.listRemoteCloudflareProjects();
	if (!res.success || !res.projects) return [];
	return res.projects
		.filter((p) => p.kind !== 'newsletter' && p.id)
		.map((p) => ({
			id: p.id,
			title: p.title || p.siteId || p.id,
			kind: p.kind || 'folder',
			...(p.publicUrl ? { publicUrl: p.publicUrl } : {}),
		}));
}

/**
 * Finds or creates the vault's remote `kind = 'newsletter'` project on the control plane.
 */
export async function ensureRemoteNewsletterProject(
	plugin: FridayPlugin,
	title?: string,
): Promise<{ success: true; projectId: string } | { success: false; error: string }> {
	const svc = getNewsletterService(plugin);
	if (!svc) return { success: false, error: 'Newsletter service is not initialized.' };

	const listed = await svc.listNewsletterProjects();
	if (!listed.success) {
		return { success: false, error: listed.error || 'Failed to list newsletter projects.' };
	}

	const existing = (listed.data ?? []).find(
		(p) => p.workspaceId === plugin.settings.workspaceId && p.kind === 'newsletter',
	) ?? (listed.data ?? [])[0];

	if (existing?.id) {
		return { success: true, projectId: existing.id };
	}

	const vaultName = plugin.app.vault.getName() || 'Newsletter';
	const created = await svc.createNewsletterProject({
		title: title?.trim() || `${vaultName} Newsletter`,
		workspaceId: plugin.settings.workspaceId,
		sourcePath: '__newsletter__',
	});
	if (!created.success || !created.data?.id) {
		return { success: false, error: created.error || 'Failed to create newsletter project.' };
	}
	return { success: true, projectId: created.data.id };
}

export async function readNewsletterNote(plugin: FridayPlugin, note: TFile): Promise<ParsedNewsletterNote> {
	return parseNoteForNewsletter(await plugin.app.vault.cachedRead(note), note.basename, new Date(), parseYaml);
}

let buildQueue: Promise<unknown> = Promise.resolve();

/** Every issue shares one local build project, so builds and uploads run one at a time. */
export function withNewsletterBuildLock<T>(task: () => Promise<T>): Promise<T> {
	const run = buildQueue.then(task, task);
	buildQueue = run.catch(() => undefined);
	return run;
}

const remoteCssCache = new Map<string, string>();

async function fetchRemoteCss(url: string): Promise<string | null> {
	const cached = remoteCssCache.get(url);
	if (cached) return cached;
	const res = await requestUrl({ url, method: 'GET', throw: false });
	if (res.status < 200 || res.status >= 300 || !res.text) return null;
	remoteCssCache.set(url, res.text);
	return res.text;
}

const IMAGE_MIME: Record<string, string> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	gif: 'image/gif',
	webp: 'image/webp',
	svg: 'image/svg+xml',
	bmp: 'image/bmp',
	ico: 'image/x-icon',
	avif: 'image/avif',
};

/** Preview HTML with placeholders filled and issue images read from the local build. */
export async function renderLocalNewsletterPreview(built: BuiltNewsletterResult): Promise<string> {
	const { emailHtml, canonicalBaseUrl } = built.artifact;
	const local = new Map<string, string>();
	for (const asset of listNewsletterImageAssets(emailHtml, canonicalBaseUrl)) {
		const mime = IMAGE_MIME[path.extname(asset).slice(1).toLowerCase()];
		const file = path.resolve(built.publicDir, asset);
		if (!mime || !file.startsWith(path.resolve(built.publicDir) + path.sep)) continue;
		try {
			local.set(asset, `data:${mime};base64,${(await fs.promises.readFile(file)).toString('base64')}`);
		} catch {
			// Reported through missingMedia.
		}
	}
	const html = rewriteNewsletterImageAssets(emailHtml, canonicalBaseUrl, (asset) => local.get(asset));
	return renderPreviewEmail(html, { siteName: built.metadata.siteName });
}

/**
 * Stages a single Obsidian note + its local images into an isolated Foundry project configured
 * with a newsletter theme (`essay` by default), runs SSG build, and post-processes via `@mdfriday/core`'s
 * `transformBuiltNewsletterDir` (CSS inlining, `/i/<slug>/` asset rewriting, plain text & preflight).
 */
export async function buildNewsletterIssue(
	plugin: FridayPlugin,
	note: TFile,
	opts: {
		newsletterHost: string;
		issueSlug: string;
		webVisibility: NewsletterWebVisibility;
		siteName: string;
		subject: string;
		previewText?: string;
		themeSlug?: string;
		/** Header and footer details stamped at `params.mdf.newsletter`. */
		metadata?: Partial<NewsletterMetadata>;
		senderId?: string | null;
		fromLocalPart?: string | null;
	},
): Promise<BuiltNewsletterResult> {
	const catalog = await themeApiService.getAllThemes(plugin);
	const theme = pickNewsletterTheme(catalog, opts.themeSlug);
	if (!theme) {
		throw new Error('No newsletter theme (such as "essay") found in the theme catalog.');
	}

	const workspacePath = plugin.absWorkspacePath;
	const projectName = NEWSLETTER_LOCAL_PROJECT_NAME;

	// Ensure local staging Foundry project exists
	const existing = await plugin.foundryProjectService.getProjectInfo(workspacePath, projectName);
	let projectPath: string;
	if (existing.success && existing.data?.path) {
		projectPath = existing.data.path;
	} else {
		const created = await plugin.foundryProjectService.createProject({
			workspacePath,
			name: projectName,
		});
		if (!created.success || !created.data?.path) {
			throw new Error(created.error || 'Failed to create local newsletter build project.');
		}
		projectPath = created.data.path;
	}

	const contentDir = path.join(projectPath, 'content');
	const staticDir = path.join(projectPath, 'static');
	await fs.promises.rm(contentDir, { recursive: true, force: true });
	await fs.promises.mkdir(contentDir, { recursive: true });
	await fs.promises.mkdir(staticDir, { recursive: true });

	const parsed = await readNewsletterNote(plugin, note);
	const input = opts.metadata ?? { description: opts.previewText ?? parsed.description };
	const media = await prepareNewsletterMedia(
		plugin,
		note,
		parsed.bodyWithoutFrontmatter,
		input.authorAvatar ?? '',
		staticDir,
	);
	const metadata = buildNewsletterThemeParams({
		siteName: opts.siteName,
		...input,
		subject: opts.subject || note.basename,
		date: input.date || parsed.date,
		authorAvatar: media.authorAvatar,
	});
	const normalizedMd = buildNewsletterMarkdownWithFrontmatter(media.body, {
		title: metadata.subject,
		subtitle: metadata.description,
		date: metadata.date,
	});
	await fs.promises.writeFile(path.join(contentDir, '_index.md'), normalizedMd, 'utf8');

	// Configure project with newsletter theme (`essay` + `base-email`)
	const canonicalBaseUrl = `https://${opts.newsletterHost.trim().toLowerCase()}/i/${opts.issueSlug.trim().replace(/^\/+|\/+$/g, '')}/`;
	const mdfridayParams = entryToMdfridayParams(theme);
	const moduleImport = entryToModuleImport(theme);
	const configRes = await plugin.foundryProjectConfigService.setAll(workspacePath, projectName, {
		title: opts.siteName || 'Newsletter',
		baseURL: canonicalBaseUrl,
		languageCode: 'en',
		params: {
			mdfriday: mdfridayParams,
			mdf: { newsletter: { ...metadata } },
		},
		module: {
			imports: [moduleImport],
		},
	});
	if (!configRes.success) {
		throw new Error(configRes.error || 'Failed to apply newsletter theme configuration.');
	}

	// Run Foundry SSG build
	const buildRes = await plugin.foundryBuildService.buildProject({
		workspacePath,
		projectNameOrPath: projectName,
		clean: true,
	});
	if (!buildRes.success) {
		throw new Error(buildRes.error || 'Newsletter SSG build failed.');
	}
	const publicDir = buildRes.data?.outputDir || path.join(projectPath, 'public');

	// Post-process HTML -> CSS-inlined email.html, email.txt, cleaned/removed web index.html, preflight
	const transformed = await transformBuiltNewsletterDir(
		createNodeNewsletterFsPort(),
		publicDir,
		{
			newsletterHost: opts.newsletterHost,
			issueSlug: opts.issueSlug,
			webVisibility: opts.webVisibility,
			siteName: opts.siteName,
			subject: opts.subject,
			...(opts.previewText !== undefined ? { previewText: opts.previewText } : {}),
			senderId: opts.senderId ?? null,
			fromLocalPart: opts.fromLocalPart ?? null,
			requireAssets: true,
			fetchRemoteCss,
		},
	);

	// A missing avatar is hidden instead of blocking the issue.
	if (metadata.authorAvatar && transformed.missingAssets.includes(metadata.authorAvatar)) {
		console.warn(`[newsletter] avatar missing from build, hidden: ${metadata.authorAvatar}`);
		return buildNewsletterIssue(plugin, note, { ...opts, metadata: { ...input, authorAvatar: '' } });
	}

	return {
		projectName,
		projectPath,
		publicDir,
		theme,
		artifact: transformed.artifact,
		preflight: transformed.preflight,
		inlinedStylesheets: transformed.inlinedStylesheets,
		missingStylesheets: transformed.missingStylesheets,
		metadata,
		missingMedia: Array.from(new Set([...media.missing, ...transformed.missingAssets])),
	};
}

/**
 * Publishes the built newsletter `public/` directory (images + optional web `index.html`) to R2
 * under the vault's `kind = 'newsletter'` project, writing `nl:<host>:<slug>` in hosting KV.
 */
export async function publishNewsletterAssets(
	plugin: FridayPlugin,
	opts: {
		localProjectName: string;
		remoteProjectId: string;
		newsletterHost: string;
		issueSlug: string;
		webVisibility: NewsletterWebVisibility;
		theme: CatalogEntry;
	},
): Promise<PublishedNewsletterReleaseResult> {
	const auth = await plugin.projectServiceManager?.resolveAuthToken();
	if (!auth?.token) {
		throw new Error('Sign in with your MDFriday account before publishing a newsletter.');
	}
	const apiBaseUrl = resolveApiBaseUrl(plugin.settings);

	const publishRes = await plugin.foundryPublishService.publish({
		workspacePath: plugin.absWorkspacePath,
		projectName: opts.localProjectName,
		method: 'cloudflare',
		authToken: auth.token,
		guest: false,
		force: true,
		kind: 'newsletter',
		hostingMode: 'custom',
		apiBaseUrl,
		config: {
			type: 'cloudflare',
			apiBaseUrl,
			projectId: opts.remoteProjectId,
			authToken: auth.token,
			hostingMode: 'custom',
			releaseTheme: {
				id: opts.theme.slug,
				version: opts.theme.version,
				mode: 'themed',
			},
			newsletter: {
				host: opts.newsletterHost,
				slug: opts.issueSlug,
				visibility: opts.webVisibility,
			},
		},
	});

	if (!publishRes.success || !publishRes.data?.releaseId) {
		throw new Error(publishRes.error || 'Failed to upload newsletter assets.');
	}

	return {
		projectId: opts.remoteProjectId,
		releaseId: publishRes.data.releaseId,
		newsletterUrl:
			publishRes.data.newsletterUrl ||
			publishRes.data.url ||
			`https://${opts.newsletterHost}/i/${opts.issueSlug}/`,
		filesUploaded: publishRes.data.filesUploaded,
		bytesTransferred: publishRes.data.bytesTransferred,
	};
}
