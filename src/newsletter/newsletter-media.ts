/**
 * Preprocesses the media of one newsletter issue before the SSG build,
 * following the themed single-note flow in `prepareThemedSingleNoteMedia`.
 */
import * as fs from 'fs';
import * as path from 'path';
import { TFile, type Plugin } from 'obsidian';
import { NOTE_MEDIA_STATIC_PREFIX, resolveNoteMediaFile } from '../media/note-media';
import {
	NEWSLETTER_AUTHOR_MEDIA_DIR,
	NEWSLETTER_NOTE_MEDIA_DIR,
	isNewsletterMediaPath,
	newsletterStagedPath,
	rewriteNewsletterMedia,
	type ResolvedNewsletterMedia,
} from './newsletter-media-core';

export interface PreparedNewsletterMedia {
	/** Note body with local media rewritten to staged paths. */
	body: string;
	/** Staged path or external URL; empty when there is no usable avatar. */
	authorAvatar: string;
	/** Local references in the body that do not exist in the vault. */
	missing: string[];
}

/** Last staged set per static dir, so text-only edits reuse the copied files. */
const stagedSignatures = new Map<string, string>();

function absPath(staticDir: string, rel: string): string {
	return path.join(staticDir, ...rel.split('/'));
}

function resolveAvatarFile(plugin: Plugin, avatar: string): TFile | null {
	const rel = avatar.replace(/\\/g, '/').replace(/^\/+/, '');
	if (!rel || !isNewsletterMediaPath(rel)) return null;
	const file = plugin.app.vault.getAbstractFileByPath(rel);
	return file instanceof TFile ? file : null;
}

export async function prepareNewsletterMedia(
	plugin: Plugin,
	note: TFile,
	body: string,
	avatar: string,
	staticDir: string,
): Promise<PreparedNewsletterMedia> {
	const staged = new Map<string, ResolvedNewsletterMedia>();
	const files: Array<{ file: TFile; stagedPath: string }> = [];

	const rewritten = rewriteNewsletterMedia(body, (target) => {
		const file = resolveNoteMediaFile(plugin, encodeURI(target), note.path);
		if (!file) return null;
		let media = staged.get(file.path);
		if (!media) {
			media = {
				vaultPath: file.path,
				stagedPath: newsletterStagedPath(NEWSLETTER_NOTE_MEDIA_DIR, file.path, staged.size),
			};
			staged.set(file.path, media);
			files.push({ file, stagedPath: media.stagedPath });
		}
		return media;
	});

	const rawAvatar = avatar.trim();
	let authorAvatar = '';
	if (/^https?:\/\//i.test(rawAvatar)) {
		authorAvatar = rawAvatar;
	} else if (rawAvatar) {
		const file = resolveAvatarFile(plugin, rawAvatar);
		if (file) {
			authorAvatar = `${NEWSLETTER_AUTHOR_MEDIA_DIR}/avatar.${file.extension.toLowerCase()}`;
			files.push({ file, stagedPath: authorAvatar });
		} else {
			console.warn(`[newsletter] avatar missing, hidden: ${rawAvatar}`);
		}
	}

	const signature = JSON.stringify(files.map(({ file, stagedPath }) => [stagedPath, file.path, file.stat.mtime, file.stat.size]));
	const reusable =
		stagedSignatures.get(staticDir) === signature &&
		files.every(({ stagedPath }) => fs.existsSync(absPath(staticDir, stagedPath)));

	if (!reusable) {
		stagedSignatures.delete(staticDir);
		await fs.promises.rm(path.join(staticDir, NOTE_MEDIA_STATIC_PREFIX), { recursive: true, force: true });
		for (const { file, stagedPath } of files) {
			const dest = absPath(staticDir, stagedPath);
			await fs.promises.mkdir(path.dirname(dest), { recursive: true });
			await fs.promises.writeFile(dest, Buffer.from(await plugin.app.vault.readBinary(file)));
		}
		stagedSignatures.set(staticDir, signature);
	}

	return { body: rewritten.body, authorAvatar, missing: rewritten.missing };
}
