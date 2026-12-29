import * as fs from 'fs';
import * as path from 'path';
import JSZip from 'jszip';

/** Preview-only files that must not ship in a site archive. */
export function isPreviewOnlyExportName(name: string): boolean {
	return name.startsWith('.');
}

/**
 * Built site directory for a Garden project.
 * Local preview serves `<project>/public`, so export uses that same tree.
 */
export function projectPublicDir(projectPath: string): string {
	return path.join(projectPath, 'public');
}

export function siteArchiveFileName(projectName: string): string {
	const base = projectName
		.trim()
		.replace(/[\\/:*?"<>|]+/g, '-')
		.replace(/^\.+/, '');
	return `${base || 'mdfriday-site'}.zip`;
}

export async function assertExportablePublicDir(publicDir: string): Promise<void> {
	let stat: fs.Stats;
	try {
		stat = await fs.promises.stat(publicDir);
	} catch {
		throw new Error('Preview build is missing');
	}
	if (!stat.isDirectory()) {
		throw new Error('Preview build is missing');
	}
	const entries = await fs.promises.readdir(publicDir);
	if (!entries.some((name) => !isPreviewOnlyExportName(name))) {
		throw new Error('Preview build is empty');
	}
}

export async function createZipFromDirectory(sourceDir: string): Promise<Uint8Array> {
	const zip = new JSZip();

	const addDirectoryToZip = async (dirPath: string, zipFolder: JSZip) => {
		const items = await fs.promises.readdir(dirPath, { withFileTypes: true });

		for (const item of items) {
			if (isPreviewOnlyExportName(item.name)) continue;
			const itemPath = path.join(dirPath, item.name);

			if (item.isDirectory()) {
				const subFolder = zipFolder.folder(item.name);
				if (subFolder) {
					await addDirectoryToZip(itemPath, subFolder);
				}
			} else if (item.isFile()) {
				const fileContent = await fs.promises.readFile(itemPath);
				zipFolder.file(item.name, new Uint8Array(fileContent));
			}
		}
	};

	await addDirectoryToZip(sourceDir, zip);
	return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export type SaveDialogResult = {
	canceled: boolean;
	filePath?: string;
};

/**
 * Native save dialog via Obsidian desktop's Electron bridge (`window.electron`),
 * same approach as the official obsidian-importer plugin and MDFriday Share.
 */
export async function showZipSaveDialog(opts: {
	title: string;
	defaultPath: string;
	zipFilterName?: string;
	allFilterName?: string;
}): Promise<SaveDialogResult> {
	const dialog = window.electron?.remote?.dialog;
	if (!dialog?.showSaveDialog) {
		throw new Error('Save dialog is only available on Obsidian desktop');
	}

	return dialog.showSaveDialog({
		title: opts.title,
		defaultPath: opts.defaultPath,
		filters: [
			{ name: opts.zipFilterName || 'ZIP Files', extensions: ['zip'] },
			{ name: opts.allFilterName || 'All Files', extensions: ['*'] }
		]
	});
}

export function withZipExtension(filePath: string): string {
	return filePath.toLowerCase().endsWith('.zip') ? filePath : `${filePath}.zip`;
}

export async function writeZipFile(filePath: string, zipContent: Uint8Array): Promise<void> {
	await fs.promises.writeFile(filePath, zipContent);
}
