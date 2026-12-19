import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { asArray, asNumber, asString, moneyLabel, resolveStudioProjectId, studioApi } from './studio-api';

export type InsightsRange = '7d' | '30d';

export type InsightsMetric = {
	id: string;
	label: string;
	value: string;
	hint?: string;
	tone?: 'neutral' | 'up' | 'down';
};

export type InsightsRank = {
	id: string;
	label: string;
	value: string;
};

export type StudioInsights = {
	range: InsightsRange;
	metrics: InsightsMetric[];
	pages: InsightsRank[];
	sources: InsightsRank[];
	resources: InsightsRank[];
	suggestions: string[];
};

function pct(value: number): string {
	return `${(value * 100).toFixed(1)}%`;
}

function suggestionCopy(plugin: FridayPlugin, item: unknown): string {
	if (typeof item === 'string') return item;
	if (!item || typeof item !== 'object') return '';
	const row = item as { code?: unknown; source?: unknown };
	const code = typeof row.code === 'string' ? row.code : '';
	if (code === 'traffic_low_subscribe') return studioT(plugin, 'insights_suggest_traffic_low_subscribe');
	if (code === 'low_traffic_conversions') return studioT(plugin, 'insights_suggest_low_traffic');
	if (code === 'subscribe_no_orders') return studioT(plugin, 'insights_suggest_subscribe_no_orders');
	if (code === 'top_source') {
		return studioT(plugin, 'insights_suggest_top_source', {
			source: typeof row.source === 'string' && row.source ? row.source : studioT(plugin, 'insights_direct')
		});
	}
	return '';
}

export async function loadStudioInsights(
	plugin: FridayPlugin,
	projectName: string,
	range: InsightsRange = '30d'
): Promise<StudioInsights> {
	const projectId = await resolveStudioProjectId(plugin, projectName);
	if (!projectId) {
		return { range, metrics: [], pages: [], sources: [], resources: [], suggestions: [] };
	}
	const res = await studioApi(
		plugin,
		'GET',
		`/v1/projects/${encodeURIComponent(projectId)}/insights?range=${range}`
	);
	const metrics = (res.json?.metrics ?? {}) as Record<string, unknown>;
	const pageviews = asNumber(metrics.pageviews);
	const newSubscriptions = asNumber(metrics.newSubscriptions);
	const orders = asNumber(metrics.orders);
	const revenueMinor = asNumber(metrics.revenueMinor);
	return {
		range,
		metrics: [
			{
				id: 'pageviews',
				label: studioT(plugin, 'insights_pageviews'),
				value: String(pageviews),
				hint: studioT(plugin, 'insights_pageviews_hint')
			},
			{
				id: 'subscriptions',
				label: studioT(plugin, 'insights_subscriptions'),
				value: String(newSubscriptions),
				hint: studioT(plugin, 'insights_subscriptions_hint'),
				tone: newSubscriptions > 0 ? 'up' : 'neutral'
			},
			{
				id: 'orders',
				label: studioT(plugin, 'insights_orders'),
				value: String(orders),
				hint: studioT(plugin, 'insights_orders_hint'),
				tone: orders > 0 ? 'up' : 'neutral'
			},
			{
				id: 'revenue',
				label: studioT(plugin, 'insights_revenue'),
				value: moneyLabel(revenueMinor),
				hint: studioT(plugin, 'insights_revenue_hint')
			},
			{
				id: 'visitToSubscribe',
				label: studioT(plugin, 'insights_visit_subscribe'),
				value: pct(asNumber(metrics.visitToSubscribe)),
				hint: studioT(plugin, 'insights_conversion_hint')
			},
			{
				id: 'visitToOrder',
				label: studioT(plugin, 'insights_visit_order'),
				value: pct(asNumber(metrics.visitToOrder)),
				hint: studioT(plugin, 'insights_conversion_hint')
			}
		],
		pages: asArray(res.json?.pages).map((row, index) => ({
			id: `page-${index}`,
			label: asString(row.path) || '/',
			value: String(asNumber(row.pageviews))
		})),
		sources: asArray(res.json?.sources).map((row, index) => ({
			id: `source-${index}`,
			label: asString(row.source) || studioT(plugin, 'insights_direct'),
			value: String(asNumber(row.pageviews))
		})),
		resources: asArray(res.json?.resources).map((row) => ({
			id: asString(row.id) || asString(row.slug),
			label: asString(row.title) || asString(row.slug),
			value: studioT(plugin, 'insights_resource_stats', {
				unlocks: asNumber(row.unlocks),
				sales: asNumber(row.sales)
			})
		})),
		suggestions: Array.isArray(res.json?.suggestions)
			? res.json!.suggestions.map((item) => suggestionCopy(plugin, item)).filter(Boolean)
			: []
	};
}
