import { Platform } from 'obsidian';

type NativeImageLike = {
	isEmpty?: () => boolean;
	toJPEG?: (quality: number) => Uint8Array;
	toDataURL?: () => string;
};

type CaptureWindow = {
	loadURL: (url: string) => Promise<void>;
	destroy: () => void;
	isDestroyed?: () => boolean;
	webContents: {
		capturePage: () => Promise<NativeImageLike>;
	};
};

type BrowserWindowCtor = new (options: Record<string, unknown>) => CaptureWindow;

const previewCache = new Map<string, string>();
let captureQueue: Promise<void> = Promise.resolve();

function resolveBrowserWindow(): BrowserWindowCtor | null {
	const remoteWindow = window.electron?.remote?.BrowserWindow;
	if (remoteWindow) return remoteWindow;
	try {
		const req = (window as unknown as { require?: (id: string) => unknown }).require;
		const electron = req?.('electron') as
			| { remote?: { BrowserWindow?: BrowserWindowCtor } }
			| undefined;
		return electron?.remote?.BrowserWindow ?? null;
	} catch {
		return null;
	}
}

function imageToDataUrl(image: NativeImageLike): string | null {
	if (image.isEmpty?.()) return null;
	if (image.toJPEG) {
		return `data:image/jpeg;base64,${Buffer.from(image.toJPEG(72)).toString('base64')}`;
	}
	return image.toDataURL?.() ?? null;
}

function wait(ms: number): Promise<void> {
	return new Promise((resolve) => {
		window.setTimeout(resolve, ms);
	});
}

async function captureOnce(url: string): Promise<string | null> {
	const BrowserWindow = resolveBrowserWindow();
	if (!BrowserWindow) return null;

	// Obsidian 1.8 ships Electron 34. Offscreen BrowserWindows crash on destroy
	// in that line, so capture from a hidden painted window instead.
	const win = new BrowserWindow({
		show: false,
		width: 1280,
		height: 800,
		paintWhenInitiallyHidden: true,
		skipTaskbar: true,
		webPreferences: {
			javascript: true,
			images: true
		}
	});

	try {
		await Promise.race([
			win.loadURL(url),
			wait(15000).then(() => {
				throw new Error('timeout');
			})
		]);
		await wait(800);
		if (win.isDestroyed?.()) return null;
		return imageToDataUrl(await win.webContents.capturePage());
	} catch {
		return null;
	} finally {
		if (!win.isDestroyed?.()) win.destroy();
	}
}

/** Capture a live site into a data URL. Desktop only; results are cached per URL. */
export async function captureStudioSitePreview(url: string): Promise<string | null> {
	const trimmed = url.trim();
	if (!trimmed || !/^https?:\/\//i.test(trimmed)) return null;
	const cached = previewCache.get(trimmed);
	if (cached) return cached;
	if (!Platform.isDesktopApp) return null;

	let result: string | null = null;
	const run: Promise<void> = captureQueue.then(async () => {
		const again = previewCache.get(trimmed);
		if (again) {
			result = again;
			return;
		}
		result = await captureOnce(trimmed);
		if (result) previewCache.set(trimmed, result);
	});
	const queued: Promise<void> = run.then(
		(): void => {
			return;
		},
		(): void => {
			return;
		}
	);
	captureQueue = queued;
	await run;
	return result;
}
