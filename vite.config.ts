import { cpSync, existsSync, mkdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uiPkgDir = path.join(__dirname, 'node_modules', '@mdfriday', 'ui');
const uiRoot = realpathSync(uiPkgDir);
const uiRequire = createRequire(path.join(uiRoot, 'package.json'));
const prodOutDir = path.join(__dirname, 'dist');
const smokePluginDir = path.join(__dirname, 'tests', 'smoke-vault', '.obsidian', 'plugins', 'mdfriday-garden');

const nodeExternals = [
	'obsidian',
	'electron',
	'crypto',
	'@codemirror/autocomplete',
	'@codemirror/closebrackets',
	'@codemirror/collab',
	'@codemirror/commands',
	'@codemirror/comment',
	'@codemirror/fold',
	'@codemirror/gutter',
	'@codemirror/highlight',
	'@codemirror/history',
	'@codemirror/language',
	'@codemirror/lint',
	'@codemirror/matchbrackets',
	'@codemirror/panel',
	'@codemirror/rangeset',
	'@codemirror/rectangular-selection',
	'@codemirror/search',
	'@codemirror/state',
	'@codemirror/stream-parser',
	'@codemirror/text',
	'@codemirror/tooltip',
	'@codemirror/view',
	'@lezer/common',
	'@lezer/highlight',
	'@lezer/lr',
	'fs',
	'fs/promises',
	'path',
	'net',
	'tls',
	'stream',
	'stream/promises',
	'http',
	'https',
	'util',
	'os',
	'process',
	'url',
	'worker_threads',
	'child_process',
	'node:fs',
	'node:fs/promises',
	'node:path',
	'node:stream',
	'node:process',
	'node:url',
	'node:worker_threads',
	'node:child_process'
];

/**
 * Garden bundles the installed `@mdfriday/ui` package. Bare imports in those
 * files (`@lucide/svelte/icons/star`, `bits-ui`, …) must resolve from the UI
 * package, not from Garden's own dependencies.
 */
function resolveUiPackageDeps(): Plugin {
	const gardenPkg = path.join(__dirname, 'package.json');
	return {
		name: 'resolve-ui-package-deps',
		enforce: 'pre',
		async resolveId(id, importer) {
			if (!importer || (!importer.startsWith(uiRoot) && !importer.startsWith(uiPkgDir))) return null;
			if (id.startsWith('.') || path.isAbsolute(id) || id.startsWith('\0')) return null;
			// Keep one client Svelte runtime with Garden's `mount()`.
			// Node `require.resolve('svelte')` lands on index-server.js and breaks setContext.
			if (id === 'svelte' || id.startsWith('svelte/')) {
				const resolved = await this.resolve(id, gardenPkg, { skipSelf: true });
				return resolved?.id ?? null;
			}
			try {
				return uiRequire.resolve(id);
			} catch {
				return null;
			}
		}
	};
}

/** Keep Node / Obsidian externals as real require() targets, not Vite browser stubs. */
function keepNodeExternals(): Plugin {
	const ids = new Set(nodeExternals);
	return {
		name: 'keep-node-externals',
		enforce: 'pre',
		resolveId(id) {
			if (ids.has(id)) return { id, external: true };
		}
	};
}

/**
 * Obsidian deletes every line matching `^//[#@] sourceMappingURL=data:...`.
 * Terser (bundled via @mdfriday/core) builds that comment inside template
 * literals that contain real newlines, so the stripper removes live code and
 * the plugin fails to parse with "Unexpected token ')'".
 *
 * Rejoin those lines with a `\n` escape so the runtime string is unchanged
 * and no line starts with a sourceMappingURL comment.
 */
function escapeObsidianSourceMappingUrlLines(code: string): string {
	return code.replace(/\r?\n([ \t]*\/\/[@#] sourceMappingURL=)/g, '\\n$1');
}

function protectObsidianSourceMappingUrlLines(): Plugin {
	return {
		name: 'protect-obsidian-sourcemappingurl-lines',
		generateBundle(_options, bundle) {
			for (const item of Object.values(bundle)) {
				if (item.type === 'chunk') {
					item.code = escapeObsidianSourceMappingUrlLines(item.code);
				}
			}
		}
	};
}

function copyArtifactsToRootAndSmokeVault(): Plugin {
	return {
		name: 'copy-garden-artifacts',
		closeBundle() {
			const mainJs = path.join(prodOutDir, 'main.js');
			if (!existsSync(mainJs)) return;
			cpSync(mainJs, path.join(__dirname, 'main.js'));
			cpSync(path.join(__dirname, 'manifest.json'), path.join(prodOutDir, 'manifest.json'));
			const styles = path.join(prodOutDir, 'styles.css');
			if (existsSync(styles)) {
				cpSync(styles, path.join(__dirname, 'styles.css'));
			}

			mkdirSync(smokePluginDir, { recursive: true });
			cpSync(mainJs, path.join(smokePluginDir, 'main.js'));
			cpSync(path.join(__dirname, 'manifest.json'), path.join(smokePluginDir, 'manifest.json'));
			if (existsSync(styles)) {
				cpSync(styles, path.join(smokePluginDir, 'styles.css'));
			}
			console.log('[garden] deployed → tests/smoke-vault/.obsidian/plugins/mdfriday-garden');
		}
	};
}

export default defineConfig(({ mode }) => {
	const prod = mode === 'production';
	const defaultCfEnv = process.env.MDF_CF_ENV || (prod ? 'production' : 'staging');

	return {
		plugins: [
			keepNodeExternals(),
			resolveUiPackageDeps(),
			tailwindcss(),
			svelte(),
			protectObsidianSourceMappingUrlLines(),
			copyArtifactsToRootAndSmokeVault()
		],
		resolve: {
			alias: {
				events: path.resolve(__dirname, 'node_modules/events/events.js'),
				jszip: path.resolve(__dirname, 'node_modules/jszip/lib/index.js'),
				setimmediate: path.resolve(__dirname, 'src/shims/setimmediate.cjs'),
				immediate: path.resolve(__dirname, 'src/shims/immediate.cjs')
			},
			conditions: ['svelte', 'browser', 'import', 'module', 'default'],
			dedupe: ['svelte', '@lucide/svelte']
		},
		optimizeDeps: {
			exclude: ['@mdfriday/ui']
		},
		server: {
			fs: {
				allow: [__dirname, uiRoot]
			}
		},
		define: {
			'process.env.NODE_ENV': JSON.stringify(prod ? 'production' : 'development'),
			__MDF_DEFAULT_CF_ENV__: JSON.stringify(defaultCfEnv),
			global: 'window'
		},
		build: {
			outDir: prodOutDir,
			emptyOutDir: true,
			lib: {
				entry: path.resolve(__dirname, 'src/main.ts'),
				formats: ['cjs'],
				fileName: () => 'main.js'
			},
			rollupOptions: {
				external: nodeExternals,
				output: {
					inlineDynamicImports: true,
					assetFileNames: 'styles.css',
					exports: 'named'
				}
			},
			sourcemap: !prod,
			minify: prod,
			target: 'es2018',
			cssCodeSplit: false
		}
	};
});
