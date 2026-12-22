import { TFile, type App } from 'obsidian';

const IMAGE_EXT = new Set([
	'png',
	'jpg',
	'jpeg',
	'gif',
	'webp',
	'svg',
	'ico',
	'avif',
]);

export function vaultImageSrc(app: App, vaultPath: string): string {
	const file = app.vault.getAbstractFileByPath(vaultPath);
	if (!(file instanceof TFile)) return '';
	if (!IMAGE_EXT.has(file.extension.toLowerCase())) return '';
	return app.vault.getResourcePath(file);
}

export function listVaultImages(app: App): TFile[] {
	return app.vault
		.getFiles()
		.filter((file) => IMAGE_EXT.has(file.extension.toLowerCase()))
		.sort((a, b) => a.path.localeCompare(b.path));
}

export function listVaultImageChoices(app: App): Array<{ path: string; src: string }> {
	return listVaultImages(app).map((file) => ({
		path: file.path,
		src: app.vault.getResourcePath(file)
	}));
}
