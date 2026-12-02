/**
 * Offline harness for the plugin's main user journeys, driven through the REAL
 * `@mdfriday/core` the plugin bundles (no network, no Obsidian runtime).
 *
 * What is real: workspace / project / project-config / serve services, the build, the HTTP
 * preview server, the control-plane client and `CloudflareSession`.
 * What is stand-in: the theme (a tiny local layout instead of a downloaded pack) and the
 * control-plane HTTP transport (`createStrictHttpClient`).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Core = any;

export async function loadCore(): Promise<Core> {
	const core = await import('@mdfriday/core');
	core.setGlobalLogLevel?.(core.LogLevel?.ERROR ?? 3);
	return core;
}

/* ------------------------------------------------------------------ */
/* Vault + project                                                     */
/* ------------------------------------------------------------------ */

export type TestVault = {
	root: string;
	/** `<vault>/.obsidian/plugins/mdfriday-garden/workspace` — what the plugin calls absWorkspacePath. */
	workspace: string;
	/** Absolute path of the source folder (a folder inside the vault). */
	sourceDir: string;
	cleanup(): void;
};

export const DEFAULT_NOTES: Record<string, string> = {
	'index.md': '---\ntitle: Home\n---\n\n# Home\n\n[About](about.md)\n',
	'about.md': '---\ntitle: About\n---\n\n# About\n',
	'skills/intro.md': '---\ntitle: Intro\n---\n\n# Intro\n',
};

export function createTestVault(
	folderName = 'notes',
	notes: Record<string, string> = DEFAULT_NOTES,
): TestVault {
	const root = mkdtempSync(path.join(tmpdir(), 'mdf-garden-journey-'));
	const workspace = path.join(root, 'vault/.obsidian/plugins/mdfriday-garden/workspace');
	const sourceDir = path.join(root, 'vault', folderName);
	mkdirSync(workspace, { recursive: true });
	for (const [rel, body] of Object.entries(notes)) {
		const file = path.join(sourceDir, rel);
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, body);
	}
	vaultRoots.push(root);
	return {
		root,
		workspace,
		sourceDir,
		cleanup: () => {
			// Intentionally deferred to process exit, see `vaultRoots`.
		},
	};
}

/**
 * Temp vaults are removed when the test process exits, not per test.
 *
 * Core keeps process-level state about the last workspace it touched; deleting that directory
 * mid-process makes the next preview in the same process fail to create the `/s/<id>/` symlink
 * ("Source does not exist: .."). Obsidian runs one workspace per process so users never see it;
 * a test process runs many, so we only delete once nothing can use them any more.
 */
const vaultRoots: string[] = [];
process.once('exit', () => {
	for (const root of vaultRoots) rmSync(root, { recursive: true, force: true });
});

/** Fresh core services — call again to model "closed and reopened Obsidian". */
export function createServices(core: Core) {
	return {
		workspace: core.createObsidianWorkspaceService(),
		project: core.createObsidianProjectService(),
		projectConfig: core.createObsidianProjectConfigService(),
		build: core.createObsidianBuildService(),
		serve: core.createObsidianServeService(
			{ get() {}, postJSON() {} },
			{ apiBaseUrl: 'https://api.mdfriday.com' },
		),
	};
}
export type Services = ReturnType<typeof createServices>;

/** Workspace init + project creation (what `ProjectServiceManager.createProject` does first). */
export async function createProject(
	services: Services,
	vault: TestVault,
	name: string,
): Promise<{ projectDir: string }> {
	const init = await services.workspace.initWorkspace(vault.workspace);
	if (!init.success) throw new Error(`initWorkspace: ${init.error}`);
	const created = await services.project.createProject({
		name,
		workspacePath: vault.workspace,
		sourceFolder: vault.sourceDir,
	});
	if (!created.success) throw new Error(`createProject: ${created.error}`);
	const info = await services.project.getProjectInfo(vault.workspace, name);
	if (!info.success) throw new Error(`getProjectInfo: ${info.error}`);
	return { projectDir: info.data.path as string };
}

/** Config exactly as stored on disk (not through any service). */
export function readConfigFromDisk(projectDir: string): Record<string, unknown> {
	return JSON.parse(readFileSync(path.join(projectDir, 'config.json'), 'utf8'));
}

/**
 * Minimal local theme so the build needs no pack download. Every page links to itself and to
 * its siblings via RelPermalink, and carries an absolute canonical (`.Permalink`) — the two
 * things `baseURL` controls.
 */
export function installLocalLayouts(projectDir: string): void {
	const layouts = path.join(projectDir, 'layouts');
	mkdirSync(path.join(layouts, '_default'), { recursive: true });
	writeFileSync(
		path.join(layouts, '_default/baseof.html'),
		'<!doctype html><html><head><title>{{ .Title }}</title>' +
			'<link rel="canonical" href="{{ .Permalink }}"></head>' +
			'<body>{{ block "main" . }}{{ end }}</body></html>',
	);
	writeFileSync(
		path.join(layouts, 'index.html'),
		'{{ define "main" }}<a id="self" href="{{ .RelPermalink }}">self</a>' +
			'{{ range .Site.RegularPages }}<a class="page" href="{{ .RelPermalink }}">{{ .Title }}</a>{{ end }}{{ end }}',
	);
	writeFileSync(
		path.join(layouts, '_default/single.html'),
		'{{ define "main" }}<h1>{{ .Title }}</h1>{{ .Content }}{{ end }}',
	);
}

/* ------------------------------------------------------------------ */
/* Preview                                                             */
/* ------------------------------------------------------------------ */

export type PreviewReport = {
	/** `http://localhost:PORT<path>` as returned by the serve service. */
	url: string;
	origin: string;
	port: number;
	html: string;
	canonical: string;
	/** hrefs found on the home page (as written in the HTML). */
	links: string[];
	/** Links that do not resolve against this server (or point at another origin). */
	broken: { link: string; reason: string }[];
};

/**
 * Start the preview on a random port, fetch the home page and follow every link the way a
 * browser would: relative links resolve against the page URL, absolute links are taken as-is.
 * A link to `http://localhost/...` (no port) is `ERR_CONNECTION_REFUSED` in the real bug.
 */
export async function previewAndCheckLinks(
	services: Services,
	vault: TestVault,
	projectName: string,
	opts: {
		/**
		 * Origin the `<link rel="canonical">` is allowed to point at. With `canonicalHost` set
		 * (share hosting) the canonical is absolute on the public host by design, so it is not
		 * fetched from the local server. Every other link is always held to the local origin.
		 */
		canonicalOrigin?: string;
	} = {},
): Promise<PreviewReport> {
	const started = await services.serve.startServer({
		workspacePath: vault.workspace,
		projectName,
		port: 0,
	});
	if (!started.success) throw new Error(`startServer: ${started.error}`);
	const { url, port } = started.data as { url: string; port: number };
	try {
		const page = new URL(url);
		const origin = page.origin;
		// Always address the server through the host it advertises (it listens on IPv6 here).
		const home = await fetch(url);
		const html = await home.text();
		// Page links only (`<a href>`); the canonical `<link>` is reported separately.
		const links = [...html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map((m) => m[1]);
		const canonical = /rel="canonical" href="([^"]*)"/.exec(html)?.[1] ?? '';

		const broken: PreviewReport['broken'] = [];
		for (const link of [...links, canonical].filter(Boolean)) {
			const resolved = new URL(link, url);
			if (link === canonical && opts.canonicalOrigin && resolved.origin === opts.canonicalOrigin) {
				continue;
			}
			if (resolved.origin !== origin) {
				broken.push({ link, reason: `points at ${resolved.origin}, server is ${origin}` });
				continue;
			}
			try {
				const res = await fetch(resolved);
				if (res.status !== 200) broken.push({ link, reason: `HTTP ${res.status}` });
			} catch (error) {
				broken.push({ link, reason: String((error as Error).cause ?? error) });
			}
		}
		return { url, origin, port, html, canonical, links, broken };
	} finally {
		await services.serve.stopServer();
	}
}

/* ------------------------------------------------------------------ */
/* Control plane transport                                             */
/* ------------------------------------------------------------------ */

type RouteReply = { status?: number; body: unknown };

export type StrictHttpClient = {
	requests: { method: string; url: string }[];
	get(url: string, headers?: Record<string, string>): Promise<unknown>;
	postJSON(url: string, data: unknown, headers?: Record<string, string>): Promise<unknown>;
	delete(url: string, headers?: Record<string, string>): Promise<unknown>;
};

/**
 * Stand-in for the plugin's `requestUrl`-based client with the one behavior that matters here:
 * like Obsidian's `requestUrl`, it rejects anything that is not an absolute http(s) URL with
 * "Invalid URL". Routes are `"GET /v1/projects"` → reply.
 */
export function createStrictHttpClient(routes: Record<string, RouteReply>): StrictHttpClient {
	const requests: StrictHttpClient['requests'] = [];
	const handle = async (method: string, url: string): Promise<unknown> => {
		requests.push({ method, url });
		let parsed: URL;
		try {
			parsed = new URL(url);
		} catch {
			throw new Error(`Invalid URL: ${url}`);
		}
		const reply = routes[`${method} ${parsed.pathname}`];
		const status = reply ? (reply.status ?? 200) : 404;
		const text = JSON.stringify(reply ? reply.body : { error: { code: 'not_found', message: 'no route' } });
		return {
			status,
			ok: status >= 200 && status < 300,
			data: text,
			text: async () => text,
			json: async () => JSON.parse(text),
		};
	};
	return {
		requests,
		get: (url) => handle('GET', url),
		postJSON: (url) => handle('POST', url),
		delete: (url) => handle('DELETE', url),
	};
}
