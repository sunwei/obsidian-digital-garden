/**
 * Account-level payment provider catalog (plugin Settings ▸ Payments + Dashboard /payments/).
 * Creem is one entry; add more with status `available` when the API adapter ships.
 * `fake` stays out of the product catalog (E2E only).
 */

export type PaymentProviderId = 'creem';

export type PaymentProviderField = 'mode' | 'apiKey' | 'webhookSecret';

export type PaymentProviderDef = {
	id: PaymentProviderId;
	/** i18n key under ui.* for display name */
	labelKey: string;
	status: 'available' | 'coming_soon';
	fields: PaymentProviderField[];
	/** Body / help i18n keys for the connect dialog */
	connectTitleKey: string;
	connectBodyKey: string;
};

/** Product catalog — order is display order in the picker. */
export const PAYMENT_PROVIDERS: PaymentProviderDef[] = [
	{
		id: 'creem',
		labelKey: 'payments_provider_creem',
		status: 'available',
		fields: ['mode', 'apiKey', 'webhookSecret'],
		connectTitleKey: 'sales_connect_title',
		connectBodyKey: 'sales_connect_body',
	},
];

export function availablePaymentProviders(): PaymentProviderDef[] {
	return PAYMENT_PROVIDERS.filter((p) => p.status === 'available');
}

export function paymentProviderById(id: string): PaymentProviderDef | null {
	return PAYMENT_PROVIDERS.find((p) => p.id === id) ?? null;
}

export function providerLabel(
	t: (key: string, params?: Record<string, string | number>) => string,
	providerId: string,
): string {
	const def = paymentProviderById(providerId);
	if (def) return t(`ui.${def.labelKey}`);
	return t('ui.payments_provider_unknown');
}
