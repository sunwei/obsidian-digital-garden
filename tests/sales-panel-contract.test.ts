/**
 * Store contract (no Obsidian runtime):
 * Project Store: support email / products in-plugin; payment providers are account-level (Settings).
 * Payment providers add/list mirrors DNS credentials (provider dropdown + trash disconnect).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function read(rel: string): string {
	return readFileSync(join(root, rel), 'utf8');
}

describe('Sales panel contract', () => {
	it('SalesSection wires project setup + payments settings link (no Connect modal)', () => {
		assert.equal(existsSync(join(root, 'src/svelte/SalesSection.svelte')), true);
		const section = read('src/svelte/SalesSection.svelte');
		assert.match(section, /getCommerceSetup/);
		assert.match(section, /ContactEmailModal/);
		assert.match(section, /CreateOfferModal/);
		assert.match(section, /openSettingsTab\(\{\s*section:\s*['"]payments['"]/);
		assert.match(section, /payments_manage/);
		assert.match(section, /adv_sales_stats/);
		assert.match(section, /adv_sales_view_dashboard/);
		assert.doesNotMatch(section, /ConnectCreemModal|ConnectPaymentModal|AddPaymentAccountModal/);
		assert.doesNotMatch(section, /fake.?site|grant.*site.*checkbox/i);
	});

	it('Settings Payments mirrors DNS credentials: provider dropdown add + trash disconnect', () => {
		assert.equal(
			existsSync(join(root, 'src/settings/payments/render-payments-settings.ts')),
			true,
		);
		assert.equal(existsSync(join(root, 'src/settings/payments/add-payment-modal.ts')), true);
		assert.equal(existsSync(join(root, 'src/commerce/payment-providers.ts')), true);

		const payments = read('src/settings/payments/render-payments-settings.ts');
		assert.match(payments, /getPaymentsSettingDefinitions/);
		assert.match(payments, /AddPaymentAccountModal/);
		assert.match(payments, /mdfriday-payments-group/);
		assert.match(payments, /mdfriday-payments-list/);
		assert.match(payments, /payments_add/);
		assert.match(payments, /addExtraButton/);
		assert.match(payments, /setIcon\(['"]trash['"]\)/);
		assert.match(payments, /mdfriday-settings-list-empty/);
		assert.doesNotMatch(payments, /setWarning\(\)/);

		const add = read('src/settings/payments/add-payment-modal.ts');
		assert.match(add, /availablePaymentProviders/);
		assert.match(add, /addDropdown/);
		assert.match(add, /payments_provider/);
		assert.match(add, /connectCreem/);
		assert.doesNotMatch(add, /available\.length === 1/);
		assert.doesNotMatch(add, /new ConnectPaymentModal/);

		const css = read('src/styles/capability-sections.css');
		assert.match(css, /mdfriday-payments-list/);

		const setting = read('src/setting.ts');
		assert.match(setting, /getPaymentsSettingDefinitions/);
	});

	it('PublishPanel wires SalesSection', () => {
		const panel = read('src/svelte/publish/PublishPanel.svelte');
		assert.match(panel, /SalesSection/);
	});

	it('AccessSection lists resources without page counts + manage-keys dashboard link', () => {
		const section = read('src/svelte/AccessSection.svelte');
		assert.doesNotMatch(section, /access_scope_assets|pageCount/);
		assert.match(section, /access_manage_keys/);
		assert.doesNotMatch(section, /access_view_dashboard/);
	});

	it('commerce-service exposes account connections + project offer/settings writes', () => {
		const svc = read('src/commerce/commerce-service.ts');
		assert.match(svc, /ensureProjectRegistered/);
		assert.match(svc, /putCommerceSettings/);
		assert.match(svc, /listPaymentConnections/);
		assert.match(svc, /disconnectPaymentConnection/);
		assert.match(svc, /connectCreem/);
		assert.match(svc, /POST.*\/v1\/commerce\/connections|\/v1\/commerce\/connections/);
		assert.match(svc, /createOffer/);
		assert.match(svc, /verify:\s*true/);
		assert.equal(existsSync(join(root, 'src/settings/payments/add-payment-modal.ts')), true);
		assert.equal(existsSync(join(root, 'src/commerce/contact-email-modal.ts')), true);
		assert.equal(existsSync(join(root, 'src/commerce/create-offer-modal.ts')), true);
	});

	it('CreateOfferModal grants catalog scopes or * (no invented site option)', () => {
		const modal = read('src/commerce/create-offer-modal.ts');
		assert.match(modal, /listOfferScopeChoices/);
		assert.match(modal, /createOffer/);
		assert.match(modal, /scope: '\*'/);
		assert.doesNotMatch(modal, /['"]site['"]\s*,\s*true|fakeSite|invent.*site/i);
	});

	it('i18n covers store, products, payment providers, dashboard link copy', () => {
		const en = read('src/i18n/locales/en.ts');
		assert.match(en, /adv_sales_title:\s*"Store"/);
		assert.match(en, /sales_setup_contact:\s*"Support Email"/);
		assert.match(en, /sales_setup_creem:\s*"Payment Provider"/);
		assert.match(en, /sales_setup_offers:\s*"Products"/);
		assert.match(en, /sales_offer_create:\s*"Add product"/);
		assert.match(en, /sales_offer_sellable:\s*"Available for sale"/);
		assert.match(en, /payments_heading:\s*"Payment Providers"/);
		assert.match(en, /payments_add:/);
		assert.match(en, /payments_provider:/);
		assert.match(en, /payments_provider_creem:/);
		assert.match(en, /payments_manage:\s*"Manage payment settings"/);
		assert.doesNotMatch(en, /access_scope_assets:|access_scope_pages:/);
		assert.match(en, /adv_sales_stats:/);
		assert.match(en, /access_manage_keys:\s*"Manage keys ↗"/);
		assert.match(en, /adv_sales_view_dashboard:\s*"View orders ↗"/);
		assert.match(en, /sales_contact_title:\s*"Support Email"/);
		assert.match(en, /sales_offer_create_title:\s*"Add product"/);
		assert.match(en, /Payment Providers|payment provider/i);
		assert.doesNotMatch(en, /adv_sales_title:\s*"Selling"|sales_offer_create:\s*"New offer"/);
		const zh = read('src/i18n/locales/zh-cn.ts');
		assert.match(zh, /adv_sales_title:\s*"商店"/);
		assert.match(zh, /sales_setup_contact:\s*"支持邮箱"/);
		assert.match(zh, /sales_setup_creem:\s*"支付服务商"/);
		assert.match(zh, /sales_offer_create:\s*"添加商品"/);
		assert.match(zh, /sales_offer_sellable:\s*"可售卖"/);
		assert.match(zh, /payments_heading:\s*"支付服务商"/);
		assert.match(zh, /payments_manage:\s*"管理支付设置"/);
		assert.match(zh, /adv_sales_stats:/);
		assert.match(zh, /sales_offer_create_title:/);
	});
});
