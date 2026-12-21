import { TFolder } from 'obsidian';
import type FridayPlugin from '../../../main';
import { formatVaultPath } from './projects';

export type StudioFolderChoice = {
	path: string;
	displayPath?: string;
	src: string;
};

function isHiddenFolder(path: string, configDir: string): boolean {
	if (!path || path === '/') return false;
	if (path === configDir || path.startsWith(`${configDir}/`)) return true;
	return path.split('/').some((part) => part.startsWith('.'));
}

/** Vault folders offered when creating an app, including the vault root and nested folders. */
export function listStudioFolders(plugin: FridayPlugin): StudioFolderChoice[] {
	const configDir = plugin.app.vault.configDir || '.obsidian';
	return plugin.app.vault
		.getAllLoadedFiles()
		.filter((file): file is TFolder => file instanceof TFolder)
		.filter((folder) => !isHiddenFolder(folder.path, configDir))
		.map((folder) => ({
			path: folder.path || '/',
			displayPath: formatVaultPath(folder.path),
			src: ''
		}))
		.sort((a, b) => {
			if (a.path === '/') return -1;
			if (b.path === '/') return 1;
			return a.path.localeCompare(b.path);
		});
}
