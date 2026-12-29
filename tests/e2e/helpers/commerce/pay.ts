import type { Page } from 'playwright';
import { creemTestRequest, CREEM_TEST_SUCCESS_CARD } from './creem.ts';
import { redactPageText, redactUrl } from './sanitize.ts';

export type PayResult =
	| { ok: true; successUrl: string; via: 'redirect' | 'creem_getCheckout' }
	| { ok: false; blocked: string; url: string };

const CARD_DIGITS = CREEM_TEST_SUCCESS_CARD.replace(/\D/g, '');
const CARD_SPACED = CARD_DIGITS.replace(/(\d{4})(?=\d)/g, '$1 ').trim();

function sleep(ms: number) {
	return new Promise((r) => setTimeout(r, ms));
}

export function isClaimSuccessUrl(url: string): boolean {
	try {
		const parsed = new URL(url);
		return Boolean(parsed.searchParams.get('ci') && parsed.searchParams.get('t'));
	} catch {
		return false;
	}
}

function successUrlFromCheckout(url: string): string {
	try {
		return new URL(url).searchParams.get('success_url') || '';
	} catch {
		return '';
	}
}

async function paidReturnPage(page: Page): Promise<boolean> {
	try {
		if (/\/return\/?$/.test(new URL(page.url()).pathname)) return true;
	} catch {
		/* ignore malformed URL */
	}
	const text = await visibleText(page);
	return /Thank you for your payment/i.test(text);
}

function checkoutRefFromUrl(url: string): string | null {
	try {
		const parsed = new URL(url);
		const q = parsed.searchParams.get('checkout_id') || parsed.searchParams.get('checkoutId');
		if (q) return q;
		const parts = parsed.pathname.split('/').filter(Boolean);
		const last = parts[parts.length - 1] ?? '';
		if (/^(ch_|chk_|che_)/i.test(last) || last.startsWith('ch_')) return last;
		const named = parts.find((p) => /^(ch_|chk_|che_)/i.test(p));
		return named ?? null;
	} catch {
		return null;
	}
}

async function visibleText(page: Page): Promise<string> {
	const chunks: string[] = [];
	for (const frame of page.frames()) {
		const text = await frame.locator('body').innerText({ timeout: 2_000 }).catch(() => '');
		if (text.trim()) chunks.push(text);
	}
	return chunks.join('\n');
}

function detectBlocker(url: string, text: string): string | null {
	const blob = `${url}\n${text}`;
	if (
		/recaptcha|h-captcha|hcaptcha|cf-challenge|cdn-cgi\/challenge|are you (a |human)|verify you are human|captcha/i.test(
			blob,
		)
	) {
		return `CAPTCHA or bot challenge at ${url}: ${redactPageText(text)}`;
	}
	if (
		/3-?d secure|3ds|authentication required|complete authentication/i.test(blob) &&
		!/test/i.test(text)
	) {
		return `3DS / authentication wall at ${url}: ${redactPageText(text)}`;
	}
	return null;
}

async function lookupPaidSuccessUrl(
	creemApiKey: string,
	checkoutRef: string | null,
): Promise<string | null> {
	if (!checkoutRef) return null;
	const paths = [
		`/v1/checkouts?checkout_id=${encodeURIComponent(checkoutRef)}`,
		`/v1/checkouts/${encodeURIComponent(checkoutRef)}`,
	];
	for (const path of paths) {
		try {
			const body = await creemTestRequest<Record<string, unknown>>(creemApiKey, 'GET', path);
			const rec = (
				body.object && typeof body.object === 'object'
					? body.object
					: Array.isArray(body.data)
						? body.data[0]
						: body
			) as Record<string, unknown> | undefined;
			if (!rec || typeof rec !== 'object') continue;
			const status = String(rec.status ?? '');
			const successUrl = String(rec.success_url ?? rec.successUrl ?? '');
			if (status === 'completed' && isClaimSuccessUrl(successUrl)) return successUrl;
		} catch {
			/* try next shape */
		}
	}
	return null;
}

async function hasInvalidCard(page: Page): Promise<boolean> {
	if (await page.getByText(/Invalid card number/i).isVisible().catch(() => false)) return true;
	for (const frame of page.frames()) {
		const hit = await frame.getByText(/Invalid card number/i).isVisible().catch(() => false);
		if (hit) return true;
	}
	return false;
}

const CARD_NUMBER =
	'input[name="number"], input[autocomplete="cc-number"], input[name="cardnumber"], input[placeholder*="Card number" i], #Field-numberInput';
const CARD_EXP =
	'input[name="expirationDate"], input[autocomplete="cc-exp"], input[name="exp-date"], input[placeholder*="MM" i]';
const CARD_CVV = 'input[name="cvv"], input[autocomplete="cc-csc"], input[name="cvc"], input[placeholder*="CVC" i]';

async function cardRoot(page: Page) {
	const titled = page.locator('iframe[title="card-form"]');
	if (await titled.count()) return page.frameLocator('iframe[title="card-form"]');
	for (const frame of page.frames()) {
		if (await frame.locator(CARD_NUMBER).count()) return frame;
	}
	return page;
}

async function waitForCardForm(page: Page, timeoutMs: number): Promise<boolean> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (await page.locator('iframe[title="card-form"]').isVisible().catch(() => false)) return true;
		for (const frame of page.frames()) {
			if (await frame.locator(CARD_NUMBER).count()) return true;
		}
		if (await page.locator(CARD_NUMBER).count()) return true;
		await sleep(400);
	}
	return false;
}

async function readNumberValue(page: Page): Promise<string> {
	const card = await cardRoot(page);
	const number = card.locator(CARD_NUMBER).first();
	const raw = (await number.inputValue().catch(() => '')) || '';
	return raw.replace(/\D/g, '');
}

async function tryCopySuccessfulPaymentCard(page: Page): Promise<boolean> {
	const row = page.locator('text=/Successful payment/i').first();
	if (!(await row.isVisible().catch(() => false))) return false;
	const copyNear = row
		.locator('xpath=ancestor::*[self::div or self::li or self::section][1]//button[contains(., "Copy")]')
		.first();
	const copyBtn = (await copyNear.isVisible().catch(() => false))
		? copyNear
		: page.getByRole('button', { name: /^Copy$/i }).first();
	if (!(await copyBtn.isVisible().catch(() => false))) return false;
	await copyBtn.click().catch(() => undefined);
	await sleep(400);
	return true;
}

async function clearAndFocusNumber(page: Page) {
	const card = await cardRoot(page);
	const number = card.locator(CARD_NUMBER).first();
	await number.click({ clickCount: 3 }).catch(() => number.click());
	await number.fill('').catch(() => undefined);
	return number;
}

async function pasteOrTypeCardNumber(page: Page, digits: string, spaced: string): Promise<void> {
	const number = await clearAndFocusNumber(page);
	const pasted = await page
		.evaluate(async () => {
			try {
				const text = await navigator.clipboard.readText();
				return (text || '').replace(/\D/g, '');
			} catch {
				return '';
			}
		})
		.catch(() => '');
	if (pasted.length >= 15) {
		await number.press('ControlOrMeta+v').catch(async () => {
			await number.pressSequentially(pasted, { delay: 35 });
		});
		await sleep(300);
		if ((await readNumberValue(page)).length >= 15) return;
	}
	for (const candidate of [spaced, digits]) {
		await clearAndFocusNumber(page);
		await number.fill(candidate).catch(() => undefined);
		await sleep(250);
		if ((await readNumberValue(page)).length >= 15) return;
		await clearAndFocusNumber(page);
		await number.pressSequentially(candidate, { delay: 45 });
		await sleep(250);
		if ((await readNumberValue(page)).length >= 15) return;
	}
}

async function fillCardFields(page: Page, buyerName: string): Promise<void> {
	const holder = page.locator('input[name="cardHolderName"]');
	await holder.waitFor({ state: 'visible', timeout: 15_000 });
	await holder.fill(buyerName);

	await tryCopySuccessfulPaymentCard(page);

	const card = await cardRoot(page);
	const exp = card.locator(CARD_EXP).first();
	const cvv = card.locator(CARD_CVV).first();

	await pasteOrTypeCardNumber(page, CARD_DIGITS, CARD_SPACED);

	await exp.click({ clickCount: 3 }).catch(() => exp.click());
	await exp.fill('');
	await exp.pressSequentially('1230', { delay: 45 });
	await cvv.click({ clickCount: 3 }).catch(() => cvv.click());
	await cvv.fill('');
	await cvv.pressSequentially('123', { delay: 45 });
	await sleep(500);
}

/**
 * Navigate to claim success URL with retries.
 * Creem often starts its own redirect while getCheckout already returned —
 * concurrent navigations surface as net::ERR_ABORTED.
 */
export async function openClaimSuccess(page: Page, successUrl: string): Promise<void> {
	for (let attempt = 0; attempt < 5; attempt++) {
		if (isClaimSuccessUrl(page.url())) return;
		try {
			await page.goto(successUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
			if (isClaimSuccessUrl(page.url())) return;
		} catch (err) {
			if (isClaimSuccessUrl(page.url())) return;
			const msg = String(err);
			const retryable = /ERR_ABORTED|Navigation interrupted|interrupted by another|net::ERR_/i.test(msg);
			if (!retryable && attempt >= 2) throw err;
			await sleep(700 * (attempt + 1));
		}
	}
	if (!isClaimSuccessUrl(page.url())) {
		await page.goto(successUrl, { waitUntil: 'load', timeout: 60_000 });
	}
}

export async function payOnCreemCheckout(
	page: Page,
	opts: { checkoutUrl: string | null; email: string; creemApiKey: string; buyerName?: string },
): Promise<PayResult> {
	const buyerName = opts.buyerName ?? 'Garden E2E Buyer';
	// Clipboard paste of Creem's "Successful payment" test card is the most reliable fill path.
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
	if (opts.checkoutUrl) {
		await page.goto(opts.checkoutUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
	}
	const checkoutRef = checkoutRefFromUrl(opts.checkoutUrl || page.url());
	let checkoutSuccessUrl = successUrlFromCheckout(opts.checkoutUrl || page.url());

	const nameInput = page.locator('#name');
	for (let attempt = 0; attempt < 4; attempt++) {
		try {
			await nameInput.waitFor({ state: 'visible', timeout: 12_000 });
			break;
		} catch {
			const text = await visibleText(page);
			const payVisible = await page
				.locator('button[type="submit"]')
				.filter({ hasText: /Pay \$|Subscribe/i })
				.isVisible()
				.catch(() => false);
			if (payVisible) break;
			const retryable = /could not start the payment|refresh the page to try again/i.test(text);
			if (retryable && attempt < 3) {
				await sleep(1_500 * (attempt + 1));
				await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => undefined);
				continue;
			}
			throw new Error(
				`Creem checkout did not show the name field at ${redactUrl(page.url())}: ${redactPageText(text)}`,
			);
		}
	}
	if (await nameInput.isVisible().catch(() => false)) {
		await nameInput.fill(buyerName);
		await nameInput.blur();
		const emailInput = page.locator('#email');
		if (
			(await emailInput.isVisible().catch(() => false)) &&
			(await emailInput.isEnabled().catch(() => false))
		) {
			await emailInput.fill(opts.email);
		}
		const continueBtn = page.getByRole('button', { name: /Continue to payment/i });
		await continueBtn.waitFor({ state: 'visible', timeout: 20_000 });
		await page.waitForFunction(() => {
			const btn = [...document.querySelectorAll('button')].find((el) =>
				/Continue to payment/i.test(el.textContent || ''),
			);
			if (!btn) return false;
			const text = (btn.textContent || '').trim();
			return !(btn as HTMLButtonElement).disabled && !/updating/i.test(text);
		}, { timeout: 20_000 });
		await continueBtn.click();
		await page.getByRole('button', { name: /Pay \$|Subscribe/i }).waitFor({ state: 'visible', timeout: 20_000 });
	}

	const cardRail = page.getByRole('button', { name: /^Card$/i }).or(page.getByText(/^Card$/i)).first();
	if (await cardRail.isVisible().catch(() => false)) {
		await cardRail.click().catch(() => undefined);
		await sleep(400);
	}

	const cardReady = await waitForCardForm(page, 45_000);
	if (!cardReady) {
		const text = await visibleText(page);
		const blocked = detectBlocker(page.url(), text);
		const pulled = await lookupPaidSuccessUrl(opts.creemApiKey, checkoutRef);
		if (pulled) {
			await openClaimSuccess(page, pulled);
			return {
				ok: true,
				successUrl: isClaimSuccessUrl(page.url()) ? page.url() : pulled,
				via: 'creem_getCheckout',
			};
		}
		return {
			ok: false,
			blocked:
				blocked ??
				`Payment card form did not appear at ${redactUrl(page.url())}: ${redactPageText(text)}`,
			url: page.url(),
		};
	}

	let filledOk = false;
	for (let attempt = 0; attempt < 3; attempt++) {
		await fillCardFields(page, buyerName);
		const digits = await readNumberValue(page);
		const invalid = await hasInvalidCard(page);
		if (digits.length >= 15 && !invalid) {
			filledOk = true;
			break;
		}
		await sleep(400);
	}
	if (!filledOk) {
		const text = await visibleText(page);
		return {
			ok: false,
			blocked: `Invalid card number after fill retries at ${redactUrl(page.url())}: ${redactPageText(text)}`,
			url: page.url(),
		};
	}

	const payBtn = page.locator('button[type="submit"]').filter({ hasText: /Pay|Subscribe/i });
	await payBtn.waitFor({ state: 'visible', timeout: 15_000 });
	await page
		.waitForFunction(() => {
			const btn = [...document.querySelectorAll('button[type="submit"]')].find((el) =>
				/Pay|Subscribe/i.test(el.textContent || ''),
			);
			return !!btn && !(btn as HTMLButtonElement).disabled;
		}, { timeout: 20_000 })
		.catch(() => undefined);
	if (!checkoutSuccessUrl) checkoutSuccessUrl = successUrlFromCheckout(page.url());
	await payBtn.click();

	const ref = checkoutRefFromUrl(page.url()) || checkoutRef;
	const payStarted = Date.now();
	const deadline = payStarted + 120_000;
	let reclicked = false;
	let refillTried = false;
	while (Date.now() < deadline) {
		if (isClaimSuccessUrl(page.url())) {
			return { ok: true, successUrl: page.url(), via: 'redirect' };
		}
		const pulled = await lookupPaidSuccessUrl(opts.creemApiKey, ref);
		if (pulled) {
			await openClaimSuccess(page, pulled);
			return {
				ok: true,
				successUrl: isClaimSuccessUrl(page.url()) ? page.url() : pulled,
				via: 'creem_getCheckout',
			};
		}
		if ((await paidReturnPage(page)) && isClaimSuccessUrl(checkoutSuccessUrl)) {
			await openClaimSuccess(page, checkoutSuccessUrl);
			return {
				ok: true,
				successUrl: isClaimSuccessUrl(page.url()) ? page.url() : checkoutSuccessUrl,
				via: 'redirect',
			};
		}

		if (!refillTried && (await hasInvalidCard(page))) {
			refillTried = true;
			await fillCardFields(page, buyerName);
			if (await payBtn.isVisible().catch(() => false)) {
				await payBtn.click().catch(() => undefined);
			}
		} else if (!reclicked && Date.now() - payStarted > 15_000) {
			const stillCheckout = /creem|checkout/i.test(page.url());
			if (stillCheckout && (await payBtn.isVisible().catch(() => false))) {
				await payBtn.click().catch(() => undefined);
				reclicked = true;
			}
		}
		await sleep(2_000);
	}

	if ((await paidReturnPage(page)) && isClaimSuccessUrl(checkoutSuccessUrl)) {
		await openClaimSuccess(page, checkoutSuccessUrl);
		return {
			ok: true,
			successUrl: isClaimSuccessUrl(page.url()) ? page.url() : checkoutSuccessUrl,
			via: 'redirect',
		};
	}

	const text = await visibleText(page);
	const blocked = detectBlocker(page.url(), text);
	if (await hasInvalidCard(page)) {
		return {
			ok: false,
			blocked: `Invalid card number after Pay at ${redactUrl(page.url())}: ${redactPageText(text)}`,
			url: page.url(),
		};
	}
	return {
		ok: false,
		blocked: blocked ?? `Timed out after Pay at ${redactUrl(page.url())}: ${redactPageText(text)}`,
		url: page.url(),
	};
}
