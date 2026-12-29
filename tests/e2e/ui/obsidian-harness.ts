/**
 * Headed Obsidian launcher for Garden UI E2E.
 *
 * Dedicated --user-data-dir (does not touch Wayde's normal session).
 * Pre-seeds Restricted Mode OFF via localStorage `enable-plugin-<vaultId>` so
 * Obsidian never shows "Trust author…" (that button opens Community plugins —
 * which we must NOT visit; the plugin is already installed in the vault).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	rmSync,
	statSync,
	writeFileSync,
	readFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const SMOKE_VAULT = path.join(REPO_ROOT, 'tests/smoke-vault');
export const OBSIDIAN_APP = '/Applications/Obsidian.app';
export const OBSIDIAN_BIN = path.join(OBSIDIAN_APP, 'Contents/MacOS/Obsidian');
export const PLUGIN_ID = 'mdfriday-garden';
export const PUBLISH_MENU = 'Publish with MDFriday Digital Garden';
export const OPEN_IN_MENU = 'Open in MDFriday Digital Garden';
export const E2E_VAULT_ID = 'e2egarden0000001';

const DEFAULT_USER_DATA = '/tmp/mdf-garden-ui-e2e-obsidian';

export function obsidianAppPresent(): boolean {
	return existsSync(OBSIDIAN_BIN) || existsSync(OBSIDIAN_APP);
}

function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const s = createServer();
		s.listen(0, '127.0.0.1', () => {
			const addr = s.address();
			if (!addr || typeof addr === 'string') {
				s.close();
				reject(new Error('no port'));
				return;
			}
			const { port } = addr;
			s.close((err) => (err ? reject(err) : resolve(port)));
		});
		s.on('error', reject);
	});
}

/** Ensure vault already trusts local community plugins list (no store install). */
export function ensureVaultPluginPreseed(vaultPath: string): void {
	const obsidianDir = path.join(vaultPath, '.obsidian');
	mkdirSync(path.join(obsidianDir, 'plugins', PLUGIN_ID), { recursive: true });
	const community = path.join(obsidianDir, 'community-plugins.json');
	writeFileSync(community, JSON.stringify([PLUGIN_ID], null, 0));
	const pluginDir = path.join(obsidianDir, 'plugins', PLUGIN_ID);
	for (const name of ['main.js', 'styles.css', 'manifest.json']) {
		const p = path.join(pluginDir, name);
		if (!existsSync(p)) {
			throw new Error(
				`Local plugin artifact missing: ${p}\nRun: npm run build:smoke (do NOT install from Community plugins)`,
			);
		}
	}
}

/** Register smoke-vault in a fresh Obsidian user-data dir (first-open safe). */
export function writeE2eObsidianJson(userDataDir: string, vaultPath: string, vaultId = E2E_VAULT_ID): string {
	mkdirSync(userDataDir, { recursive: true });
	const cfg = {
		vaults: {
			[vaultId]: {
				path: vaultPath,
				ts: Date.now(),
				open: true,
			},
		},
	};
	writeFileSync(path.join(userDataDir, 'obsidian.json'), JSON.stringify(cfg));
	return vaultId;
}

/**
 * Fresh --user-data-dir starts on the installer asar (currently 1.8.10).
 * The plugin requires minAppVersion 1.13.0, so that first session shows
 * "Failed to load plugin". Copy the already-downloaded updated asar so
 * Obsidian boots on the same version as the normal desktop session.
 */
export function seedUpdatedObsidianAsar(userDataDir: string): string | null {
	const searchDirs = [
		path.join(homedir(), 'Library/Application Support/obsidian'),
		userDataDir,
	];
	let best: { src: string; name: string; version: number[] } | null = null;
	for (const dir of searchDirs) {
		if (!existsSync(dir)) continue;
		for (const name of readdirSync(dir)) {
			const match = /^obsidian-(\d+)\.(\d+)\.(\d+)\.asar$/.exec(name);
			if (!match) continue;
			const version = [Number(match[1]), Number(match[2]), Number(match[3])];
			if (
				!best ||
				version[0] > best.version[0] ||
				(version[0] === best.version[0] && version[1] > best.version[1]) ||
				(version[0] === best.version[0] && version[1] === best.version[1] && version[2] > best.version[2])
			) {
				best = { src: path.join(dir, name), name, version };
			}
		}
	}
	if (!best || !existsSync(best.src) || statSync(best.src).size < 1_000_000) return null;
	mkdirSync(userDataDir, { recursive: true });
	const dest = path.join(userDataDir, best.name);
	if (path.resolve(best.src) !== path.resolve(dest)) copyFileSync(best.src, dest);
	return best.name;
}

export interface ObsidianSession {
	browser: Browser;
	page: Page;
	port: number;
	userDataDir: string;
	vaultId: string;
	child: ChildProcess;
	cdpUrl: string;
}

async function waitForCdp(port: number, timeoutMs: number): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	let lastErr: unknown;
	while (Date.now() < deadline) {
		try {
			const res = await fetch(`http://127.0.0.1:${port}/json/version`);
			if (res.ok) return;
		} catch (err) {
			lastErr = err;
		}
		await sleep(400);
	}
	throw new Error(`Obsidian CDP not up on :${port} within ${timeoutMs}ms (${String(lastErr)})`);
}

async function waitForObsidianPage(browser: Browser, timeoutMs: number): Promise<Page> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		for (const ctx of browser.contexts()) {
			for (const p of ctx.pages()) {
				if (p.url().startsWith('app://obsidian.md')) return p;
			}
		}
		await sleep(400);
	}
	throw new Error('No Obsidian page target after launch');
}

/**
 * Obsidian stores Restricted Mode in localStorage:
 *   enable-plugin-<appId> === "true"  → plugins allowed
 * Clicking "Trust author and enable plugins" ALSO opens Settings → Community plugins
 * (store browse). We must never click that — pre-seed localStorage + reload instead.
 */
export async function ensureRestrictedModeOff(page: Page, vaultId: string): Promise<void> {
	await page.waitForFunction(() => typeof localStorage !== 'undefined', null, { timeout: 60_000 });

	const key = `enable-plugin-${vaultId}`;
	const state = await page.evaluate((k) => {
		const before = localStorage.getItem(k);
		localStorage.setItem(k, 'true');
		return { before, after: localStorage.getItem(k), appId: (window as unknown as { app?: { appId?: string } }).app?.appId || null };
	}, key);

	// Also set under live appId if it differs from vault id
	if (state.appId && state.appId !== vaultId) {
		await page.evaluate((id) => localStorage.setItem(`enable-plugin-${id}`, 'true'), state.appId);
	}

	const needsReload = state.before !== 'true';
	if (needsReload) {
		console.log(`  preseed Restricted Mode OFF (${key}); reloading vault…`);
		await page.reload({ waitUntil: 'domcontentloaded' });
		await sleep(1500);
	}

	// Close Trust modal / Community settings if somehow open — never click Trust/Download.
	await leaveCommunityPluginUi(page);
}

/** Leave Settings / Community plugin browse/download UI; never click Download/Install/Browse. */
export async function leaveCommunityPluginUi(page: Page): Promise<void> {
	for (let i = 0; i < 8; i++) {
		const info = await page.evaluate(() => {
			const body = document.body?.innerText || '';
			const onCommunity =
				/Community plugins|Browse|Search community plugins|插件市场|社区插件/i.test(body) &&
				!!document.querySelector('.vertical-tab-content, .mod-community-modal, .community-modal, .setting-item');
			const trustVisible = [...document.querySelectorAll('button')].some((b) =>
				/Trust author and enable plugins|信任作者/.test(b.textContent || ''),
			);
			const downloadVisible = [...document.querySelectorAll('button')].some((b) =>
				/^(Download|Install|Browse)$/i.test((b.textContent || '').trim()),
			);
			return { onCommunity, trustVisible, downloadVisible, bodySlice: body.slice(0, 200) };
		});

		if (!info.onCommunity && !info.trustVisible) break;

		// Close Trust modal WITHOUT enabling via that button (would open Community plugins).
		if (info.trustVisible) {
			await page.evaluate(() => {
				// Prefer dismiss / "Browse vault in Restricted Mode" then we'll enable via localStorage.
				for (const b of Array.from(document.querySelectorAll('button'))) {
					const t = (b.textContent || '').trim();
					if (/Browse vault in Restricted Mode|Cancel|关闭|取消/.test(t)) {
						(b as HTMLButtonElement).click();
						return;
					}
				}
				// Or click modal close
				const close = document.querySelector(
					'.modal-close-button, .modal .clickable-icon',
				) as HTMLElement | null;
				close?.click();
			});
			await sleep(400);
			continue;
		}

		if (info.onCommunity) {
			console.log('  leaving Community plugins settings (local plugin already installed)…');
			// Close settings: Escape, then click X if needed
			await page.keyboard.press('Escape');
			await sleep(300);
			await page.evaluate(() => {
				const close =
					(document.querySelector('.modal-close-button') as HTMLElement | null) ||
					(document.querySelector('.vertical-tab-header .clickable-icon') as HTMLElement | null) ||
					([...document.querySelectorAll('.setting-close-button, button')].find((b) =>
						/close|关闭/i.test(b.getAttribute('aria-label') || b.textContent || ''),
					) as HTMLElement | undefined);
				close?.click();
				// Also try app.setting.close()
				try {
					(window as unknown as { app?: { setting?: { close?: () => void } } }).app?.setting?.close?.();
				} catch {
					/* ignore */
				}
			});
			await sleep(400);
		}
	}
}

export async function dismissHarmlessModals(page: Page): Promise<void> {
	await page.evaluate(() => {
		// Do NOT click Trust author / Download / Install / Browse community.
		const forbid =
			/Trust author|Download|Install|Browse|社区|安装|下载|Enable plugins/i;
		for (const b of Array.from(document.querySelectorAll('button'))) {
			const t = (b.textContent || '').trim();
			if (!t || forbid.test(t)) continue;
			if (/^(OK|Got it|I understand|Close|Dismiss|知道了)$/i.test(t)) {
				(b as HTMLButtonElement).click();
			}
		}
	});
}

/**
 * Launch headed Obsidian with Garden smoke vault; Restricted Mode already off;
 * local mdfriday-garden only (no community store).
 */
export async function launchObsidianForUiE2e(opts?: {
	userDataDir?: string;
	vaultPath?: string;
	port?: number;
	vaultId?: string;
}): Promise<ObsidianSession> {
	if (!obsidianAppPresent()) {
		throw new Error(`Obsidian.app not found at ${OBSIDIAN_APP}`);
	}
	const vaultPath = opts?.vaultPath ?? SMOKE_VAULT;
	if (!existsSync(vaultPath)) {
		throw new Error(`Smoke vault missing: ${vaultPath}`);
	}
	ensureVaultPluginPreseed(vaultPath);

	const userDataDir = opts?.userDataDir ?? DEFAULT_USER_DATA;
	const vaultId = opts?.vaultId ?? E2E_VAULT_ID;
	rmSync(userDataDir, { recursive: true, force: true });
	writeE2eObsidianJson(userDataDir, vaultPath, vaultId);
	const asar = seedUpdatedObsidianAsar(userDataDir);
	if (asar) console.log(`  seeded Obsidian app package ${asar}`);

	const port = opts?.port ?? (await freePort());
	const child = spawn(
		OBSIDIAN_BIN,
		[`--user-data-dir=${userDataDir}`, `--remote-debugging-port=${port}`],
		{
			stdio: ['ignore', 'ignore', 'ignore'],
			detached: true,
			env: { ...process.env },
		},
	);
	child.unref();

	try {
		await waitForCdp(port, 60_000);
		const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
		const page = await waitForObsidianPage(browser, 60_000);

		// Critical: turn Restricted Mode off WITHOUT opening Community plugins UI.
		await ensureRestrictedModeOff(page, vaultId);
		await leaveCommunityPluginUi(page);
		await dismissHarmlessModals(page);

		await page.waitForFunction(
			(pluginId: string) => {
				const w = window as unknown as {
					app?: {
						vault?: { getName?: () => string };
						plugins?: { plugins?: Record<string, unknown>; enabledPlugins?: Set<string> };
					};
				};
				return !!(w.app?.vault && w.app?.plugins?.plugins?.[pluginId]);
			},
			PLUGIN_ID,
			{ timeout: 90_000 },
		);

		await leaveCommunityPluginUi(page);
		await page.waitForSelector('.nav-folder-title[data-path="Garden"]', { timeout: 60_000 });

		// Sanity: plugin came from local vault, not a store install flow.
		const enabled = await page.evaluate((pluginId) => {
			const w = window as unknown as {
				app?: { plugins?: { plugins?: Record<string, { manifest?: { dir?: string } }> } };
			};
			const plug = w.app?.plugins?.plugins?.[pluginId];
			return {
				loaded: !!plug,
				dir: plug?.manifest?.dir || null,
			};
		}, PLUGIN_ID);
		if (!enabled.loaded) {
			throw new Error('mdfriday-garden did not load from local vault plugins/');
		}
		console.log(`  local plugin loaded dir=${enabled.dir}`);
		await recoverStudioView(page);
		try {
			await page.getByRole('button', { name: /^(Apps|应用)$/ }).first().waitFor({ timeout: 30_000 });
		} catch (err) {
			const debug = await page.evaluate((pluginId) => {
				const w = window as unknown as {
					app?: {
						plugins?: { plugins?: Record<string, unknown>; enabledPlugins?: Set<string> };
						commands?: { commands?: Record<string, unknown> };
						workspace?: { getLeavesOfType?: (t: string) => Array<{ view?: { containerEl?: HTMLElement } }> };
					};
				};
				const leaves = w.app?.workspace?.getLeavesOfType?.('mdfriday-studio') || [];
				return {
					title: document.title,
					loaded: !!w.app?.plugins?.plugins?.[pluginId],
					commands: Object.keys(w.app?.commands?.commands || {}).filter((id) => id.includes('mdfriday') || id.includes('studio')),
					ribbon: Array.from(document.querySelectorAll('.side-dock-ribbon-action')).map((el) => el.getAttribute('aria-label')),
					studio: leaves.map((leaf) => (leaf.view?.containerEl?.innerText || '').slice(0, 240)),
					buttons: Array.from(document.querySelectorAll('button')).map((b) => (b.textContent || '').trim()).filter(Boolean).slice(0, 20),
				};
			}, PLUGIN_ID);
			console.error('  studio recover debug', debug);
			throw err;
		}

		return {
			browser,
			page,
			port,
			userDataDir,
			vaultId,
			child,
			cdpUrl: `http://127.0.0.1:${port}`,
		};
	} catch (err) {
		try {
			if (child.pid) process.kill(-child.pid, 'SIGTERM');
		} catch {
			/* ignore */
		}
		throw err;
	}
}


const STUDIO_APPS = /^(Apps|应用)$/;
const STUDIO_MANAGE = /^(Manage|管理)$/;
const STUDIO_PUBLISH = /^(Publish|发布)$/;
const STUDIO_NEW_APP = /^(\+ New App|\+ 新建应用)$/;
const STUDIO_CREATE = /^(Create|创建)$/;
const STUDIO_OPEN_GARDEN = /^(Open Garden|打开 Garden)$/;

function studioNav(page: Page) {
	return page.getByRole('button', { name: STUDIO_APPS }).first();
}

function studioManageButton(page: Page) {
	return page.locator('button[aria-label="Manage"], button[aria-label="管理"]').first();
}

/** Publish is a split button whose textContent can include a leading space from the icon. */
function studioPublishButton(page: Page) {
	return page.getByRole('button', { name: STUDIO_PUBLISH }).first();
}

/** Apps home and the project page are both valid Studio shells. Agent pages hide the Apps nav. */
async function studioShellVisible(page: Page): Promise<boolean> {
	if (await studioNav(page).isVisible().catch(() => false)) return true;
	if (await studioManageButton(page).isVisible().catch(() => false)) return true;
	if (await studioPublishButton(page).isVisible().catch(() => false)) return true;
	return false;
}

async function leaveStudioAgentPage(page: Page): Promise<void> {
	if (await studioNav(page).isVisible().catch(() => false)) return;
	const home = page.locator('a[aria-label="{MDFriday} home"], a[aria-label*="home"]').first();
	if (await home.isVisible().catch(() => false)) {
		await home.click({ force: true });
	}
	await studioNav(page).waitFor({ timeout: 20_000 });
}

async function waitForStudioAppsReady(page: Page): Promise<void> {
	await page.locator('.apps').first().waitFor({ timeout: 30_000 });
	await page.getByRole('button', { name: STUDIO_NEW_APP }).waitFor({ timeout: 20_000 });
	await page.waitForFunction(
		() => {
			const text = document.body?.innerText || '';
			if (/Loading apps|正在加载应用/.test(text)) return false;
			return document.querySelectorAll('.mdf-app-card').length > 0 || /No Projects Yet|还没有项目/.test(text);
		},
		undefined,
		{ timeout: 30_000 },
	);
}

async function clickByName(page: Page, name: RegExp, timeout = 20_000): Promise<void> {
	const loc = page.getByRole('button', { name }).first();
	await loc.waitFor({ timeout });
	await loc.click({ force: true });
}

async function clickDnsConflictIfPresent(page: Page): Promise<void> {
	const overwrite = page.getByRole('button', { name: /^(Overwrite|覆盖)$/ }).first();
	if (await overwrite.isVisible().catch(() => false)) {
		await overwrite.click({ force: true });
	}
}

/** Reopen Studio when the restored leaf is stale (`Plugin no longer active`). */
export async function recoverStudioView(page: Page): Promise<void> {
	await page.evaluate(async (pluginId) => {
		const w = window as unknown as {
			app: {
				workspace: {
					getLeavesOfType: (type: string) => Array<{
						detach: () => void;
						view?: { containerEl?: HTMLElement; contentEl?: HTMLElement };
					}>;
				};
				commands: { executeCommandById: (id: string) => Promise<boolean> | boolean };
			};
		};
		const leaves = w.app.workspace.getLeavesOfType('mdfriday-studio');
		for (const leaf of leaves) {
			const text = `${leaf.view?.contentEl?.innerText || ''} ${leaf.view?.containerEl?.innerText || ''}`;
			if (/Plugin no longer active/i.test(text) || !leaf.view) leaf.detach();
		}
		await w.app.commands.executeCommandById(`${pluginId}:open-mdfriday-studio`);
	}, PLUGIN_ID);
}

/** Open MDFriday Studio from the ribbon, tab, or plugin command. */
export async function openStudio(page: Page): Promise<void> {
	await leaveCommunityPluginUi(page);
	await dismissHarmlessModals(page);
	if (await studioShellVisible(page)) return;

	const ribbon = page.locator('.side-dock-ribbon-action[aria-label="MDFriday Studio"], .side-dock-ribbon-action:has(svg.mdfriday-studio)').first();
	if (await ribbon.isVisible().catch(() => false)) {
		await ribbon.click({ force: true });
	} else {
		const tab = page.locator('.workspace-tab-header').filter({ hasText: 'MDFriday Studio' }).first();
		if (await tab.isVisible().catch(() => false)) {
			await tab.click({ force: true });
		}
		if (!(await studioShellVisible(page))) {
			await recoverStudioView(page);
		}
	}
	await page.waitForFunction(
		() => {
			const buttons = Array.from(document.querySelectorAll('button'));
			return buttons.some((button) => {
				const name = `${button.getAttribute('aria-label') || ''} ${(button.textContent || '').trim()}`;
				return /^(Apps|应用)$/.test((button.textContent || '').trim()) || /^(Manage|管理)$/.test(button.getAttribute('aria-label') || '') || /^(Publish|发布)$/.test(name.trim());
			});
		},
		undefined,
		{ timeout: 30_000 },
	);
}

/** Studio topbar → Apps. */
export async function openStudioApps(page: Page): Promise<void> {
	await openStudio(page);
	await leaveStudioAgentPage(page);
	await clickByName(page, STUDIO_APPS);
	await page.locator('.apps, .mdf-app-card').first().waitFor({ timeout: 30_000 });
}

/**
 * Open the Garden app from Studio Apps.
 * Creates it from the Garden folder when the Apps list is empty.
 */
export async function openGardenApp(page: Page): Promise<void> {
	await leaveCommunityPluginUi(page);
	await dismissHarmlessModals(page);

	const garden = page.locator('.nav-folder-title[data-path="Garden"]');
	await garden.waitFor({ timeout: 30_000 });
	await garden.click({ force: true });

	await openStudio(page);
	const manage = studioManageButton(page);
	const openGarden = page.getByRole('link', { name: STUDIO_OPEN_GARDEN }).first();
	if (await manage.isVisible().catch(() => false)) {
		const switcher = page.locator('button[aria-label="Garden, Switch project"], button[aria-label="Garden, 切换项目"]').first();
		if (await switcher.isVisible().catch(() => false)) {
			await studioPublishButton(page).waitFor({ timeout: 20_000 });
			return;
		}
	}

	await openStudioApps(page);
	await waitForStudioAppsReady(page);
	if (await openGarden.isVisible().catch(() => false)) {
		await openGarden.click({ force: true });
	} else {
		await clickByName(page, STUDIO_NEW_APP);
		const dialog = page.locator('.mdf-image-search');
		await dialog.waitFor({ timeout: 15_000 });
		const search = dialog.locator('input').first();
		await search.fill('Garden');
		const row = dialog.locator('.mdf-image-search__row').filter({ hasText: /^\s*\/Garden\s*$/ }).first();
		await row.waitFor({ timeout: 10_000 });
		await row.click({ force: true });
		const create = dialog.getByRole('button', { name: STUDIO_CREATE });
		await create.waitFor({ timeout: 10_000 });
		await create.click({ force: true });
		await dialog.waitFor({ state: 'hidden', timeout: 20_000 });
	}

	await manage.waitFor({ timeout: 45_000 });
	await studioPublishButton(page).waitFor({ timeout: 20_000 });
}

async function clickStudioPublish(page: Page): Promise<void> {
	const publish = studioPublishButton(page);
	await publish.waitFor({ timeout: 20_000 });
	// Opening a project starts a local preview; Publish stays disabled until that finishes.
	// A force-click on the disabled button is ignored, and the live card then keeps the previous URL.
	const deadline = Date.now() + 90_000;
	while (Date.now() < deadline) {
		if (await publish.isEnabled().catch(() => false)) break;
		await sleep(400);
	}
	if (!(await publish.isEnabled().catch(() => false))) {
		throw new Error('Studio Publish stayed disabled while preview was still running');
	}
	await publish.click();
	const started = Date.now() + 20_000;
	while (Date.now() < started) {
		if ((await page.locator('.mdf-live-site__track').count()) > 0) return;
		if (!(await publish.isEnabled().catch(() => true))) return;
		await sleep(200);
	}
}

async function waitForLiveSiteUrl(
	page: Page,
	opts: { expectHostname?: string; timeoutMs?: number } = {},
): Promise<{ publicUrl: string; sharedKey: string | null }> {
	const expectHost = (opts.expectHostname || '').toLowerCase();
	const deadline = Date.now() + (opts.timeoutMs ?? 180_000);
	let publicUrl = '';
	let sharedKey: string | null = null;
	while (Date.now() < deadline) {
		await leaveCommunityPluginUi(page);
		await clickDnsConflictIfPresent(page);
		const state = await page.evaluate((host) => {
			const resultUrl =
				(document.querySelector('a.mdf-live-site__host') as HTMLAnchorElement | null)?.href || '';
			const body = document.body?.innerText || '';
			const shareMatch = /share\.fsky\.top\/s\//i.test(resultUrl) ? resultUrl : '';
			let customMatch = '';
			if (host && resultUrl.toLowerCase().includes(host.toLowerCase())) {
				customMatch = resultUrl;
			}
			const noticeNodes = Array.from(document.querySelectorAll('.notice'));
			let noticeKey: string | null = null;
			for (const n of noticeNodes) {
				const t = (n.textContent || '').replace(/\s+/g, ' ');
				const km = t.match(/Access key:\s*([0-9A-Za-z-]{10,})/i);
				if (km?.[1]) {
					noticeKey = km[1];
					break;
				}
			}
			if (!noticeKey) {
				const km2 = body.match(/Access key:\s*([0-9A-Za-z-]{10,})/i);
				if (km2?.[1]) noticeKey = km2[1];
			}
			return {
				resultUrl,
				shareMatch,
				customMatch,
				building: !!document.querySelector('.mdf-live-site__track'),
				noticeKey,
			};
		}, expectHost);
		if (state.noticeKey) {
			const norm = normalizeNoticeKey(state.noticeKey);
			sharedKey = norm.length === 17 ? norm : state.noticeKey;
		}

		const candidate = expectHost ? state.customMatch : state.resultUrl || state.shareMatch;
		const hostOk = expectHost
			? candidate.toLowerCase().includes(expectHost)
			: /share\.fsky\.top\/s\//.test(candidate);
		if (!state.building && candidate && hostOk) {
			publicUrl = candidate.replace(/\/?$/, '/');
			if (!/^https?:\/\//i.test(publicUrl)) {
				publicUrl = `https://${publicUrl.replace(/^\/+/, '')}`;
			}
			if (!sharedKey) {
				await sleep(800);
				sharedKey = await readSharedKeyFromNotice(page);
			}
			break;
		}
		await sleep(1500);
	}
	if (!publicUrl) {
		const debug = await page.evaluate(() => {
			const body = (document.body?.innerText || '').slice(0, 1200);
			const err = document.querySelector('.mdf-live-site, .quota-error')?.textContent?.trim() || '';
			const building = !!document.querySelector('.mdf-live-site__track');
			const urlText =
				(document.querySelector('a.mdf-live-site__host') as HTMLAnchorElement | null)?.href || '';
			return { err, building, body, urlText };
		});
		throw new Error(
			`Timed out waiting for Studio live URL` +
				(expectHost ? ` (expect host=${expectHost})` : '') +
				` (building=${debug.building} url=${debug.urlText} err=${debug.err}) body=${debug.body.replace(/\s+/g, ' ').slice(0, 400)}`,
		);
	}
	return { publicUrl, sharedKey };
}

/**
 * Product path: Apps → open Garden → click Publish → LiveSiteCard URL.
 * Never opens Community plugins / Download.
 */
export async function publishGardenFolderViaUi(page: Page): Promise<string> {
	await openGardenApp(page);
	await clickStudioPublish(page);
	const published = await waitForLiveSiteUrl(page);
	return published.publicUrl;
}

export function readSmokePluginData(): {
	mdfKey: string | null;
	pathConfigs?: Record<string, unknown>;
	mdfKeyKind?: string | null;
	mdfKeyPlan?: string | null;
} {
	const p = path.join(SMOKE_VAULT, '.obsidian/plugins', PLUGIN_ID, 'data.json');
	if (!existsSync(p)) return { mdfKey: null };
	return JSON.parse(readFileSync(p, 'utf8')) as {
		mdfKey: string | null;
		pathConfigs?: Record<string, unknown>;
		mdfKeyKind?: string | null;
		mdfKeyPlan?: string | null;
	};
}

/**
 * Seed smoke-vault plugin data.json with a Personal MDF_ key so headed UI
 * sees Sales (not guest-disabled) without Google OAuth.
 */
export function seedPersonalPluginData(opts: {
	mdfKey: string;
	email?: string;
	apiBase?: string;
	shareBase?: string;
}): void {
	const dataPath = path.join(SMOKE_VAULT, '.obsidian/plugins', PLUGIN_ID, 'data.json');
	const prev = existsSync(dataPath)
		? (JSON.parse(readFileSync(dataPath, 'utf8')) as Record<string, unknown>)
		: {};
	const next: Record<string, unknown> = {
		...prev,
		mdfKey: opts.mdfKey,
		mdfKeyKind: 'user',
		mdfKeyPlan: 'personal',
		mdfKeyEnv: 'staging',
		mdfAccountEmail: opts.email ?? null,
		mdfAccountSignedOut: false,
		mdfQuotaFeatures: ['commerce', 'custom_domain', 'ai', 'rollback', 'permanent_retention', 'unlimited_projects'],
		mdfQuotaMaxCustomDomains: 1,
		cloudflareEnv: 'staging',
		cloudflareResolvedEnv: 'staging',
		cloudflareApiBaseUrl: opts.apiBase ?? 'https://api.fsky.top',
		cloudflarePublicBaseUrl: opts.shareBase ?? 'https://share.fsky.top',
		pathConfigs: {
			Garden: {
				mode: 'themed',
				themeSlug: 'canopy',
				hasPasswordFlag: false,
				updatedAt: Date.now(),
			},
		},
	};
	writeFileSync(dataPath, JSON.stringify(next, null, 2));
	clearLocalGardenFoundryCache();
}

/**
 * Drop on-disk Garden Foundry project + registry row so the next Open/Publish
 * recreates a clean project (rm of the folder alone leaves a stale projects.json).
 */
export function clearLocalGardenFoundryCache(): void {
	const wsRoot = path.join(SMOKE_VAULT, '.obsidian/plugins', PLUGIN_ID, 'workspace');
	const localProject = path.join(wsRoot, 'projects', 'Garden');
	if (existsSync(localProject)) {
		rmSync(localProject, { recursive: true, force: true });
		console.log('  cleared local Foundry project cache for Garden');
	}
	const registryPath = path.join(wsRoot, '.mdfriday', 'projects.json');
	if (!existsSync(registryPath)) return;
	try {
		const registry = JSON.parse(readFileSync(registryPath, 'utf8')) as {
			version?: string;
			projects?: Array<{ name?: string; status?: string }>;
		};
		const before = registry.projects?.length ?? 0;
		registry.projects = (registry.projects || []).filter((p) => p.name !== 'Garden');
		if ((registry.projects?.length ?? 0) !== before) {
			writeFileSync(registryPath, JSON.stringify(registry, null, 2));
			console.log('  cleared Garden entry from Foundry projects.json');
		}
	} catch (err) {
		console.warn('  failed to patch Foundry projects.json', err);
	}
}

/**
 * Abort non-terminal releases for every project on this key (clears DO publish locks).
 */
export async function abortInFlightReleases(opts: {
	apiBase: string;
	token: string;
	clientHeader: string;
}): Promise<number> {
	const base = opts.apiBase.replace(/\/$/, '');
	const headers = {
		authorization: `Bearer ${opts.token}`,
		'X-MDFriday-Client': opts.clientHeader,
	};
	const listRes = await fetch(`${base}/v1/projects`, { headers });
	if (!listRes.ok) return 0;
	const list = (await listRes.json()) as {
		projects?: Array<{ id?: string; projectId?: string }>;
	};
	let n = 0;
	for (const p of list.projects || []) {
		const projectId = p.id || p.projectId;
		if (!projectId) continue;
		const relRes = await fetch(`${base}/v1/projects/${projectId}/releases`, { headers });
		if (!relRes.ok) continue;
		const body = (await relRes.json()) as {
			releases?: Array<{ id?: string; state?: string }>;
		};
		for (const rel of body.releases || []) {
			if (!rel.id) continue;
			if (!['opened', 'uploading', 'committing'].includes(String(rel.state || ''))) continue;
			const abortRes = await fetch(`${base}/v1/projects/${projectId}/releases/${rel.id}/abort`, {
				method: 'POST',
				headers,
			});
			if (abortRes.ok || abortRes.status === 409) n += 1;
		}
	}
	return n;
}

/**
 * Clear Personal/commerce keys left by prior E2E so guest UI tests mint a fresh
 * guest key and publish to share.fsky.top (not a leftover custom domain).
 */
export function resetSmokePluginDataForGuestPublish(opts?: {
	apiBase?: string;
	shareBase?: string;
	themeSlug?: string;
}): void {
	const dataPath = path.join(SMOKE_VAULT, '.obsidian/plugins', PLUGIN_ID, 'data.json');
	const prev = existsSync(dataPath)
		? (JSON.parse(readFileSync(dataPath, 'utf8')) as Record<string, unknown>)
		: {};
	const themeSlug = opts?.themeSlug ?? 'canopy';
	const next: Record<string, unknown> = {
		...prev,
		mdfKey: null,
		mdfKeyKind: null,
		mdfKeyPlan: null,
		mdfKeyEnv: 'staging',
		mdfAccountEmail: null,
		mdfAccountSignedOut: false,
		mdfContentExpiresAt: null,
		mdfProjectCount: 0,
		mdfStorageBytes: 0,
		mdfQuotaFeatures: [],
		mdfQuotaMaxCustomDomains: 0,
		hasPublishedOnce: false,
		cloudflareEnv: 'staging',
		cloudflareResolvedEnv: 'staging',
		cloudflareApiBaseUrl: opts?.apiBase ?? 'https://api.fsky.top',
		cloudflarePublicBaseUrl: opts?.shareBase ?? 'https://share.fsky.top',
		pathConfigs: {
			Garden: {
				mode: 'themed',
				themeSlug,
				hasPasswordFlag: false,
				updatedAt: Date.now(),
			},
		},
	};
	writeFileSync(dataPath, JSON.stringify(next, null, 2));
	clearLocalGardenFoundryCache();
}

export interface SalesPanelLinkResult {
	visible: boolean;
	enabled: boolean;
	text: string;
	line: string;
	/** Advanced ▸ Selling capability toggle is on. */
	sellingOn?: boolean;
}

/** Open a Manage page of the Studio agent page for the Garden app. */
export async function openStudioManagePage(
	page: Page,
	pageName: 'access' | 'store' | 'branding',
): Promise<void> {
	await openGardenApp(page);
	const target =
		pageName === 'access'
			? '.mdf-manage-access'
			: pageName === 'store'
				? '.mdf-manage-store'
				: '.branding-domains';
	if (await page.locator(target).count()) return;
	const manage = studioManageButton(page);
	await manage.waitFor({ timeout: 30_000 });
	if (!(await page.locator('.mdf-manage-hub').count())) {
		const hubCrumb = page.locator('.mdf-manage-panel__crumb-link').filter({ hasText: STUDIO_MANAGE }).first();
		if (await hubCrumb.isVisible().catch(() => false)) {
			await hubCrumb.click({ force: true });
		} else {
			await manage.click({ force: true });
			await sleep(300);
			if (!(await page.locator('.mdf-manage-hub').count())) {
				await manage.click({ force: true });
			}
		}
	}
	await page.waitForSelector('.mdf-manage-hub', { timeout: 15_000 });
	const title =
		pageName === 'access'
			? /^(Access|访问)$/
			: pageName === 'store'
				? /^(Store|商店)$/
				: /^(Branding|品牌)$/;
	const card = page
		.locator('.mdf-manage-hub__grid button.mdf-settings-nav-card')
		.filter({ has: page.locator('.mdf-settings-nav-card__title', { hasText: title }) })
		.first();
	await card.waitFor({ timeout: 10_000 });
	await card.evaluate((el) => {
		el.scrollIntoView({ block: 'center', inline: 'nearest' });
		(el as HTMLButtonElement).click();
	});
	await page.waitForSelector(target, { timeout: 20_000 });
}

/** Studio ▸ Manage ▸ Store is present for the open project. */
export async function assertSalesSectionInPanel(page: Page): Promise<SalesPanelLinkResult> {
	await openStudioManagePage(page, 'store');
	const visible = (await page.locator('.mdf-manage-store').count()) > 0;
	if (!visible) throw new Error('Studio Manage ▸ Store is missing');
	const sellingOn = await page.evaluate(async (pluginId) => {
		const w = window as unknown as {
			app: {
				plugins: {
					plugins: Record<
						string,
						{
							currentProjectName?: string | null;
							projectServiceManager?: { getConfig: (name: string) => Promise<Record<string, unknown>> };
						}
					>;
				};
			};
		};
		const plugin = w.app.plugins.plugins[pluginId];
		const name = plugin?.currentProjectName;
		if (!name || !plugin.projectServiceManager) return false;
		const config = await plugin.projectServiceManager.getConfig(name);
		const commerce = config?.commerce as { enable?: unknown } | undefined;
		return commerce?.enable === true || commerce?.enable === 1;
	}, PLUGIN_ID);
	return {
		visible: true,
		enabled: true,
		text: 'Store',
		line: 'Studio Manage ▸ Store',
		sellingOn,
	};
}

/**
 * Enable commerce for the open project so publish includes the store.
 * Studio has no separate selling switch; the setting lives in the project configuration.
 */
export async function enableSellingInPanel(page: Page): Promise<void> {
	const result = await page.evaluate(async (pluginId) => {
		const w = window as unknown as {
			app: {
				plugins: {
					plugins: Record<
						string,
						{
							currentProjectName?: string | null;
							projectServiceManager?: {
								getConfig: (name: string) => Promise<Record<string, unknown>>;
								saveConfig: (name: string, key: string, value: unknown) => Promise<boolean>;
							};
						}
					>;
				};
			};
		};
		const plugin = w.app.plugins.plugins[pluginId];
		const name = plugin?.currentProjectName;
		const manager = plugin?.projectServiceManager;
		if (!name || !manager) return false;
		const config = await manager.getConfig(name);
		const commerce =
			config?.commerce && typeof config.commerce === 'object'
				? (config.commerce as Record<string, unknown>)
				: {};
		return manager.saveConfig(name, 'commerce', { ...commerce, enable: true });
	}, PLUGIN_ID);
	if (!result) throw new Error('Could not enable commerce for the open Studio project');
}

export async function deleteStagingProject(opts: {
	apiBase: string;
	projectId: string;
	token: string;
	clientHeader: string;
}): Promise<void> {
	await fetch(`${opts.apiBase.replace(/\/$/, '')}/v1/projects/${opts.projectId}`, {
		method: 'DELETE',
		headers: {
			authorization: `Bearer ${opts.token}`,
			'X-MDFriday-Client': opts.clientHeader,
		},
	});
}

export async function resolveProjectIdForUrl(opts: {
	apiBase: string;
	token: string;
	clientHeader: string;
	publicUrl: string;
}): Promise<string | null> {
	const siteMatch = opts.publicUrl.match(/\/s\/([A-Za-z0-9_-]+)/);
	const siteId = siteMatch?.[1];
	const res = await fetch(`${opts.apiBase.replace(/\/$/, '')}/v1/projects`, {
		headers: {
			authorization: `Bearer ${opts.token}`,
			'X-MDFriday-Client': opts.clientHeader,
		},
	});
	if (!res.ok) return null;
	const body = (await res.json()) as {
		projects?: Array<{
			id?: string;
			projectId?: string;
			siteId?: string;
			site_id?: string;
			url?: string;
			baseURL?: string;
		}>;
	};
	const list = body.projects || [];
	for (const p of list) {
		const id = p.id || p.projectId;
		const sid = p.siteId || p.site_id;
		const url = `${p.url || ''} ${p.baseURL || ''}`;
		if (siteId && (sid === siteId || url.includes(`/s/${siteId}`))) return id || null;
	}
	return list[0]?.id || list[0]?.projectId || null;
}

function pidAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

export async function closeObsidianSession(session: ObsidianSession | undefined): Promise<void> {
	if (!session) return;
	try {
		await session.browser.close();
	} catch {
		/* disconnect only */
	}
	const pid = session.child.pid;
	try {
		if (pid) process.kill(-pid, 'SIGTERM');
	} catch {
		try {
			session.child.kill('SIGTERM');
		} catch {
			/* ignore */
		}
	}
	// Wait for exit so a late data.json flush cannot overwrite the next test's seed.
	const deadline = Date.now() + 8_000;
	while (pid && pidAlive(pid) && Date.now() < deadline) {
		await sleep(200);
	}
	if (pid && pidAlive(pid)) {
		try {
			process.kill(-pid, 'SIGKILL');
		} catch {
			try {
				session.child.kill('SIGKILL');
			} catch {
				/* ignore */
			}
		}
		const killDeadline = Date.now() + 3_000;
		while (pidAlive(pid) && Date.now() < killDeadline) {
			await sleep(150);
		}
	}
	// Filesystem settle after Electron teardown
	await sleep(400);
}

/** Open the Garden app on Studio (Apps list → Open Garden). */
export async function openGardenPublishPanel(page: Page): Promise<void> {
	await openGardenApp(page);
}

export interface AccessKeysLinkResult {
	visible: boolean;
	hrefOrDisabled: string;
}

/** Studio ▸ Manage ▸ Access is present for the open project. */
export async function assertAccessKeysLinkInPanel(page: Page): Promise<AccessKeysLinkResult> {
	if (await page.locator('input[name="mdf-access-prot"]').count()) {
		throw new Error('Old access editor is still present');
	}
	await openStudioManagePage(page, 'access');
	const visible = (await page.locator('.mdf-manage-access').count()) > 0;
	if (!visible) throw new Error('Studio Manage ▸ Access is missing');
	return { visible: true, hrefOrDisabled: 'ready:Studio Manage ▸ Access' };
}

export interface PublishUiResult {
	publicUrl: string;
	sharedKey: string | null;
}

function normalizeNoticeKey(raw: string): string {
	return raw
		.toUpperCase()
		.replace(/[-\s]/g, '')
		.replace(/O/g, '0')
		.replace(/[IL]/g, '1');
}

/** Scrape Obsidian Notice toast for `Access key: …` after a protected publish. */
export async function readSharedKeyFromNotice(page: Page): Promise<string | null> {
	const raw = await page.evaluate(() => {
		const nodes = Array.from(document.querySelectorAll('.notice, .notice-container .notice'));
		for (const n of nodes) {
			const text = (n.textContent || '').replace(/\s+/g, ' ').trim();
			const m = text.match(/Access key:\s*([0-9A-Za-z-]{10,})/i);
			if (m?.[1]) return m[1];
		}
		const body = document.body?.innerText || '';
		const m2 = body.match(/Access key:\s*([0-9A-Za-z-]{10,})/i);
		return m2?.[1] || null;
	});
	if (!raw) return null;
	const norm = normalizeNoticeKey(raw);
	return norm.length === 17 ? norm : raw;
}

/**
 * Product path: Apps → Garden → Publish.
 * Also captures shared access key from the success Notice when present.
 *
 * @param opts.expectHostname — after custom-domain bind, wait for this host
 *   (e.g. e2e-….jiashu.ink) instead of only share.fsky.top.
 */
export async function publishGardenFolderViaUiWithAccess(
	page: Page,
	opts: { expectHostname?: string; timeoutMs?: number } = {},
): Promise<PublishUiResult> {
	await openGardenApp(page);
	await clickStudioPublish(page);
	return waitForLiveSiteUrl(page, opts);
}
