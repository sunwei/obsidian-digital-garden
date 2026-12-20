/**
 * Minimal typings for the Electron bridge Obsidian exposes on desktop
 * (`window.electron`), used by official plugins such as obsidian-importer.
 */
interface ElectronFileFilter {
	name: string;
	extensions: string[];
}

interface ElectronSaveDialogOptions {
	title?: string;
	defaultPath?: string;
	filters?: ElectronFileFilter[];
}

interface ElectronSaveDialogReturnValue {
	canceled: boolean;
	filePath?: string;
}

interface ElectronDialog {
	showSaveDialog(options: ElectronSaveDialogOptions): Promise<ElectronSaveDialogReturnValue>;
}

interface ElectronRemote {
	dialog: ElectronDialog;
	BrowserWindow?: new (options: Record<string, unknown>) => {
		loadURL: (url: string) => Promise<void>;
		destroy: () => void;
		isDestroyed?: () => boolean;
		webContents: {
			capturePage: () => Promise<{
				isEmpty?: () => boolean;
				toJPEG?: (quality: number) => Uint8Array;
				toDataURL?: () => string;
			}>;
		};
	};
}

interface ElectronBridge {
	remote: ElectronRemote;
}

interface Window {
	electron?: ElectronBridge;
}
