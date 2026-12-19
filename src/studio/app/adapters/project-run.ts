import { Notice } from 'obsidian';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { resolvePublicBaseUrl } from '../../../cloudflare-env';
import {
	computeCanonicalHost,
	computeShareBaseUrl
} from '../../../services/publish-base-url';
import type { ProgressUpdate, PublishProgressUpdate } from '../../../types/events';

export type StudioRunKind = 'preview' | 'publish';

export type StudioProjectContext = {
	name: string;
	liveUrl: string;
	host: string;
};

function hostFromUrl(url: string): string {
	try {
		const parsed = new URL(url);
		return parsed.host + (parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/$/, ''));
	} catch {
		return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
	}
}

function normalizeLocalPreviewUrl(raw: string, port: number): string {
	const fallback = `http://127.0.0.1:${port}/`;
	if (!raw) return fallback;
	const glued = raw.match(/^(https?:\/\/[^/]+:\d+)(https?:\/\/.*)$/i);
	if (glued) return `${glued[1]}/`;
	if (/^https?:\/\//i.test(raw) && !/localhost|127\.0\.0\.1/i.test(raw)) {
		return fallback;
	}
	return raw;
}

export function mapPublishProgress(
	progress: ProgressUpdate | PublishProgressUpdate
): { percentage: number; message?: string } {
	if ('phase' in progress && (progress.phase === 'building' || progress.phase === 'build-success')) {
		const pct =
			progress.phase === 'build-success' ? 40 : Math.min(40, (progress.percentage ?? 0) * 0.4);
		return { percentage: pct, message: progress.message };
	}
	if (progress.phase === 'scanning') {
		return { percentage: Math.min(40, progress.percentage ?? 0), message: progress.message };
	}
	if (progress.phase === 'uploading' || progress.phase === 'publishing') {
		return {
			percentage: 40 + Math.min(45, (progress.percentage ?? 0) * 0.45),
			message: progress.message
		};
	}
	if (progress.phase === 'deploying') {
		return {
			percentage: 85 + Math.min(10, (progress.percentage ?? 0) * 0.1),
			message: progress.message
		};
	}
	if (progress.phase === 'complete' || progress.phase === 'publish-success') {
		return { percentage: 100, message: progress.message };
	}
	return { percentage: progress.percentage ?? 0, message: progress.message };
}

export async function loadStudioProjectContext(
	plugin: FridayPlugin,
	projectName: string
): Promise<StudioProjectContext> {
	plugin.currentProjectName = projectName;
	const foundry = plugin.foundryPublishService;
	let liveUrl = '';
	if (foundry && plugin.absWorkspacePath) {
		try {
			const binding = await foundry.getCloudflareBinding({
				workspacePath: plugin.absWorkspacePath,
				projectName
			});
			if (binding.success && binding.siteId) {
				const publicBase = resolvePublicBaseUrl(plugin.settings);
				const host = computeCanonicalHost(publicBase);
				if (binding.hostingMode === 'custom') {
					const config = await plugin.projectServiceManager?.getConfig(projectName);
					const custom =
						(typeof config?.publicUrl === 'string' && config.publicUrl) ||
						(typeof config?.baseURL === 'string' && /^https?:\/\//i.test(config.baseURL)
							? config.baseURL
							: '');
					liveUrl = custom || '';
				}
				if (!liveUrl && host) {
					liveUrl = `${host}${computeShareBaseUrl(publicBase, binding.siteId)}`;
				}
			}
		} catch (error) {
			console.log('[studio]', 'project-binding-failed', error);
		}
	}
	return {
		name: projectName,
		liveUrl,
		host: liveUrl ? hostFromUrl(liveUrl) : projectName
	};
}

export async function runStudioPreview(
	plugin: FridayPlugin,
	projectName: string,
	onProgress: (percentage: number, message?: string) => void
): Promise<{ url: string }> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) throw new Error(studioT(plugin, 'project_unavailable'));
	plugin.currentProjectName = projectName;
	await mgr.ensureMdfKey();
	const result = await mgr.startPreview(projectName, {
		port: 0,
		onProgress: (progress) => {
			onProgress(progress.percentage ?? 0, progress.message);
		}
	});
	if (!result.success || !result.url) {
		throw new Error(result.error || studioT(plugin, 'domains_preview_failed'));
	}
	return { url: normalizeLocalPreviewUrl(result.url, result.port || 0) };
}

export async function runStudioPublish(
	plugin: FridayPlugin,
	projectName: string,
	onProgress: (percentage: number, message?: string) => void
): Promise<{ url: string }> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) throw new Error(studioT(plugin, 'project_unavailable'));
	plugin.currentProjectName = projectName;
	await mgr.ensureMdfKey();
	const result = await mgr.buildAndPublishCloudflare(projectName, {
		onProgress: (progress) => {
			const mapped = mapPublishProgress(progress);
			onProgress(mapped.percentage, mapped.message);
		}
	});
	if (!result.success) {
		throw new Error(result.error || studioT(plugin, 'domains_publish_failed'));
	}
	const url = result.url || result.baseURL || '';
	if (!url) {
		const ctx = await loadStudioProjectContext(plugin, projectName);
		if (ctx.liveUrl) return { url: ctx.liveUrl };
		throw new Error(studioT(plugin, 'domains_no_live_url'));
	}
	return { url };
}

export function noticeStudioError(plugin: FridayPlugin, action: string, error: unknown) {
	const message = error instanceof Error ? error.message : String(error);
	new Notice(studioT(plugin, 'domains_run_failed', { action, message }), 5000);
}
