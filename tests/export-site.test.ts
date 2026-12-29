import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import JSZip from 'jszip';
import {
	assertExportablePublicDir,
	createZipFromDirectory,
	projectPublicDir,
	siteArchiveFileName,
	withZipExtension
} from '../src/utils/export-site.ts';

const temps: string[] = [];

afterEach(async () => {
	await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
	const dir = await mkdtemp(path.join(tmpdir(), 'mdf-export-'));
	temps.push(dir);
	return dir;
}

describe('site export', () => {
	it('names the archive after the project', () => {
		assert.equal(siteArchiveFileName('Garden'), 'Garden.zip');
		assert.equal(siteArchiveFileName('a/b'), 'a-b.zip');
		assert.equal(siteArchiveFileName('   '), 'mdfriday-site.zip');
		assert.equal(withZipExtension('/tmp/Garden'), '/tmp/Garden.zip');
		assert.equal(withZipExtension('/tmp/Garden.ZIP'), '/tmp/Garden.ZIP');
		assert.equal(projectPublicDir('/vault/projects/Garden'), path.join('/vault/projects/Garden', 'public'));
	});

	it('zips the built site and leaves preview-only files out', async () => {
		const root = await tempDir();
		const publicDir = path.join(root, 'public');
		await mkdir(path.join(publicDir, 'notes'), { recursive: true });
		await writeFile(path.join(publicDir, 'index.html'), '<h1>Garden</h1>');
		await writeFile(path.join(publicDir, 'notes', 'welcome.html'), '<p>Hi</p>');
		await writeFile(path.join(publicDir, '.core-livereload-state.json'), '{"v":1}');

		await assertExportablePublicDir(publicDir);
		const zip = await JSZip.loadAsync(await createZipFromDirectory(publicDir));
		const names = Object.keys(zip.files).sort();
		assert.deepEqual(names, ['index.html', 'notes/', 'notes/welcome.html']);
		assert.equal(await zip.file('index.html')?.async('string'), '<h1>Garden</h1>');
		assert.equal(await zip.file('notes/welcome.html')?.async('string'), '<p>Hi</p>');
	});

	it('rejects a missing or empty preview build', async () => {
		const root = await tempDir();
		await assert.rejects(() => assertExportablePublicDir(path.join(root, 'public')), /missing/);

		const empty = path.join(root, 'empty');
		await mkdir(empty);
		await writeFile(path.join(empty, '.core-livereload-state.json'), '{}');
		await assert.rejects(() => assertExportablePublicDir(empty), /empty/);
	});

	it('writes a zip that can be read back from disk', async () => {
		const root = await tempDir();
		await writeFile(path.join(root, 'index.html'), 'ok');
		const bytes = await createZipFromDirectory(root);
		const out = path.join(root, 'out.zip');
		await writeFile(out, bytes);
		const zip = await JSZip.loadAsync(await readFile(out));
		assert.equal(await zip.file('index.html')?.async('string'), 'ok');
	});
});
