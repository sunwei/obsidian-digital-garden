/**
 * Obsidian SecretStorage helpers.
 * Secret ids are lowercase alphanumeric with optional dashes.
 */

export const PAYMENT_API_KEY_SECRET_ID = 'mdfriday-payment-api-key';
export const PAYMENT_WEBHOOK_SECRET_ID = 'mdfriday-payment-webhook-secret';

export interface ObsidianSecretStorage {
	getSecret(id: string): string | null;
	setSecret(id: string, secret: string): void;
	deleteSecret?(id: string): boolean;
}

export function readObsidianSecret(storage: ObsidianSecretStorage, id: string): string | null {
	const value = storage.getSecret(id);
	return value ? value : null;
}

export function writeObsidianSecret(storage: ObsidianSecretStorage, id: string, secret: string): void {
	storage.setSecret(id, secret);
}

export function deleteObsidianSecret(storage: ObsidianSecretStorage, id: string): void {
	if (typeof storage.deleteSecret === 'function') {
		storage.deleteSecret(id);
		return;
	}
	// Official SecretStorage has no delete. An empty value is treated as missing on read.
	storage.setSecret(id, '');
}
