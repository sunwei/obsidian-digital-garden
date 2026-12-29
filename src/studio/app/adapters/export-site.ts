import { Platform } from 'obsidian';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import {
	assertExportablePublicDir,
	createZipFromDirectory,
	projectPublicDir,
	showZipSaveDialog,
	siteArchiveFileName,
	withZipExtension,
	writeZipFile
} from '../../../utils/export-site';

export type StudioExportResult =
	| { canceled: true }
	| { canceled: false; path: string };

/**
 * Zip the local preview build and let the user choose where to save it.
 * This stays in the plugin: the preview already produced `public/`, and the
 * save dialog is an Obsidian desktop concern.
 */
export async function exportStudioPreviewSite(
	plugin: FridayPlugin,
	projectName: string
): Promise<StudioExportResult> {
	if (!Platform.isDesktopApp) {
		throw new Error(studioT(plugin, 'export_site_desktop_only'));
	}

	const manager = plugin.projectServiceManager;
	if (!manager) throw new Error(studioT(plugin, 'project_unavailable'));

	const info = await manager.getProjectInfo(projectName);
	if (!info?.path) throw new Error(studioT(plugin, 'export_site_missing'));

	const publicDir = projectPublicDir(info.path);
	try {
		await assertExportablePublicDir(publicDir);
	} catch {
		throw new Error(studioT(plugin, 'export_site_missing'));
	}

	const zipContent = await createZipFromDirectory(publicDir);
	const { canceled, filePath } = await showZipSaveDialog({
		title: studioT(plugin, 'export_site_dialog_title'),
		defaultPath: siteArchiveFileName(projectName),
		zipFilterName: studioT(plugin, 'export_site_zip_filter'),
		allFilterName: studioT(plugin, 'export_site_all_filter')
	});

	if (canceled || !filePath) return { canceled: true };

	const target = withZipExtension(filePath);
	await writeZipFile(target, zipContent);
	return { canceled: false, path: target };
}
