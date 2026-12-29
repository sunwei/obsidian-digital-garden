/**
 * Drive Studio Domains add (Automatic Aliyun) and Manage ▸ Branding bind.
 */
import { setTimeout as sleep } from 'node:timers/promises';
import type { Page } from 'playwright';
import { openGardenApp, openStudioApps, openStudioManagePage } from './obsidian-harness.ts';

export type AutomaticDomainResult = {
	hostname: string;
	elapsedMs: number;
};

async function clickOverwriteIfPresent(page: Page): Promise<void> {
	const overwrite = page.getByRole('button', { name: /^(Overwrite|覆盖)$/ }).first();
	if (await overwrite.isVisible().catch(() => false)) {
		await overwrite.click({ force: true });
	}
}

async function fillLabeledInput(page: Page, label: string, value: string): Promise<void> {
	const field = page.locator('.mdf-add-domain__field').filter({ hasText: label }).locator('input').first();
	await field.waitFor({ timeout: 15_000 });
	await field.fill(value);
}

/**
 * Studio ▸ Domains ▸ Add a domain ▸ Automatic Aliyun.
 * SSL/DNS wait runs inside the Studio flow.
 */
export async function addDomainAutomaticViaStudioUi(
	page: Page,
	opts: {
		hostname: string;
		accessKeyId: string;
		accessKeySecret: string;
		timeoutMs?: number;
	},
): Promise<AutomaticDomainResult> {
	const started = Date.now();
	await openStudioApps(page);
	await page.getByRole('button', { name: /^(Domains|域名)$/ }).first().click({ force: true });
	await page.locator('.domains-page').waitFor({ timeout: 20_000 });
	await page.getByRole('button', { name: /^(\+ Add a domain|\+ 添加域名)$/ }).click({ force: true });
	await page.locator('.mdf-add-domain').waitFor({ timeout: 20_000 });

	await page.locator('.mdf-checklist-option').filter({ hasText: /Website|网站/ }).first().click({ force: true });
	await page.locator('.mdf-checklist-option').filter({ hasText: /Automatic|自动/ }).first().click({ force: true });
	const provider = page.locator('select.mdf-add-domain__select');
	await provider.waitFor({ timeout: 10_000 });
	await provider.selectOption('aliyun');

	await fillLabeledInput(page, 'Access Key ID', opts.accessKeyId);
	await fillLabeledInput(page, 'Access Key Secret', opts.accessKeySecret);

	await page.getByRole('button', { name: /^(Verify|验证)$/ }).click({ force: true });
	await page
		.getByText(/Configuration looks valid|配置有效/)
		.first()
		.waitFor({ timeout: 60_000 });

	await page.getByRole('button', { name: /^(Next|下一步)$/ }).click({ force: true });
	const hostField = page.locator('.mdf-add-domain__field').filter({ hasText: /^(Domain|域名)/ }).locator('input').first();
	await hostField.waitFor({ timeout: 15_000 });
	await hostField.fill(opts.hostname);
	await page.getByRole('button', { name: /^(Start automatic setup|开始自动配置)$/ }).click({ force: true });

	const deadline = Date.now() + (opts.timeoutMs ?? 900_000);
	while (Date.now() < deadline) {
		await clickOverwriteIfPresent(page);
		const done = page.getByRole('button', { name: /^(Done|完成)$/ }).first();
		if (await done.isVisible().catch(() => false)) {
			await done.click({ force: true });
			break;
		}
		const error = await page.locator('.mdf-add-domain__error').textContent().catch(() => '');
		if (error?.trim()) {
			throw new Error(`Studio domain setup failed: ${error.trim()}`);
		}
		await sleep(1500);
	}
	if (Date.now() >= deadline) {
		throw new Error(`Timed out waiting for Studio Automatic domain setup of ${opts.hostname}`);
	}

	const back = page.getByRole('button', { name: /^(Back to Domains|返回域名)$/ }).first();
	if (await back.isVisible().catch(() => false)) {
		await back.click({ force: true });
	}
	await page.locator('.domains-page').waitFor({ timeout: 20_000 });
	const listedDeadline = Date.now() + 60_000;
	let listed = '';
	while (Date.now() < listedDeadline) {
		listed = ((await page.locator('.mdf-domain-table').first().textContent().catch(() => '')) || '');
		if (listed.toLowerCase().includes(opts.hostname.toLowerCase())) break;
		await sleep(1000);
	}
	if (!listed.toLowerCase().includes(opts.hostname.toLowerCase())) {
		throw new Error(`Domains table did not list ${opts.hostname}: ${listed.replace(/\s+/g, ' ').slice(0, 240)}`);
	}

	return { hostname: opts.hostname, elapsedMs: Date.now() - started };
}

/** Manage ▸ Branding ▸ Custom domain: select hostname and save. */
export async function bindDomainViaBrandingUi(page: Page, hostname: string): Promise<void> {
	await openGardenApp(page);
	await openStudioManagePage(page, 'branding');
	const section = page.locator('.branding-domains');
	await section.waitFor({ timeout: 20_000 });

	const alreadyBound =
		(await section.locator('.branding-domains__host').filter({ hasText: hostname }).count()) > 0 &&
		(await section.locator('input[type="checkbox"]').count()) === 0;
	if (alreadyBound) return;

	await section.getByRole('button', { name: /^(Edit settings|编辑设置)$/ }).click({ force: true });
	const row = section.locator('.branding-domains__choice').filter({ hasText: hostname }).first();
	await row.waitFor({ timeout: 20_000 });
	const checkbox = row.locator('input[type="checkbox"]').first();
	await checkbox.waitFor({ timeout: 10_000 });
	if (!(await checkbox.isChecked())) {
		await checkbox.check({ force: true });
	}
	await section.getByRole('button', { name: /^(Save|保存)$/ }).click({ force: true });
	await section.getByRole('button', { name: /^(Edit settings|编辑设置)$/ }).waitFor({ timeout: 20_000 });
	await assertBrandingShowsHost(page, hostname);
}

/** Assert Branding lists the hostname for this site. */
export async function assertBrandingShowsHost(page: Page, hostname: string): Promise<void> {
	await openStudioManagePage(page, 'branding');
	const text = (await page.locator('.branding-domains').textContent()) || '';
	if (!text.toLowerCase().includes(hostname.toLowerCase())) {
		throw new Error(`Manage ▸ Branding did not show ${hostname}`);
	}
}
