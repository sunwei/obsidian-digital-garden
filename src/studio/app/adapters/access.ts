/**
 * Fake Access adapter for Studio UI development.
 * Mirrors access-service list keys + person-centric grants aggregation.
 */
import type { AccessOverview } from '@mdfriday/ui/access-shared';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function loadAccessOverview(plugin: FridayPlugin): Promise<AccessOverview> {
	await sleep(140);
	return {
		metrics: [
			{
				id: 'people',
				label: studioT(plugin, 'access_metric_people'),
				value: '185',
				hint: studioT(plugin, 'access_metric_people_hint')
			},
			{
				id: 'grants',
				label: studioT(plugin, 'access_metric_grants'),
				value: '342',
				hint: studioT(plugin, 'access_metric_grants_hint')
			},
			{
				id: 'keys',
				label: studioT(plugin, 'access_metric_keys'),
				value: '216',
				hint: studioT(plugin, 'access_metric_keys_hint')
			},
			{
				id: 'expiring',
				label: studioT(plugin, 'access_metric_expiring'),
				value: '8',
				hint: studioT(plugin, 'access_metric_expiring_hint'),
				tone: 'down'
			}
		],
		grants: [
			{
				id: 'g-alex-masterclass',
				personName: 'Alex Chen',
				personEmail: 'alex@example.com',
				resourcesTitle: 'Digital Garden Masterclass',
				resourcesDetail: studioT(plugin, 'access_resources_detail_many', {
					count: 3,
					slugs: 'member-guide + library + welcome'
				}),
				keyCount: 2,
				sourceLabel: studioT(plugin, 'access_source_purchase'),
				grantedAtLabel: '17 Dec 2026',
				status: 'active'
			},
			{
				id: 'g-jordan-vip',
				personName: 'Jordan Blake',
				personEmail: 'jordan@studio.test',
				resourcesTitle: 'VIP Membership',
				resourcesDetail: studioT(plugin, 'access_resources_detail_many', {
					count: 5,
					slugs: 'vip + library + essays'
				}),
				keyCount: 1,
				sourceLabel: studioT(plugin, 'access_source_purchase'),
				grantedAtLabel: '12 Dec 2026',
				status: 'expiring_soon'
			},
			{
				id: 'g-sam-manual',
				personEmail: 'sam.lee@newsletter.test',
				resourcesTitle: 'Essay pack',
				resourcesDetail: studioT(plugin, 'access_resources_detail_one', {
					slugs: 'essay-pack'
				}),
				keyCount: 1,
				sourceLabel: studioT(plugin, 'access_source_manual_grant'),
				grantedAtLabel: '4 Dec 2026',
				status: 'active'
			},
			{
				id: 'g-morgan-pending',
				personName: 'Morgan Lee',
				personEmail: 'morgan@example.com',
				resourcesTitle: 'Publish templates',
				resourcesDetail: studioT(plugin, 'access_resources_detail_one', {
					slugs: 'templates'
				}),
				keyCount: 0,
				sourceLabel: studioT(plugin, 'access_source_manual_grant'),
				grantedAtLabel: '18 Dec 2026',
				status: 'pending'
			}
		],
		keys: [
			{
				id: 'key_alex_annual',
				label: 'alex-annual',
				secretHint: '9f2a',
				status: 'active',
				kind: 'reader',
				assignedName: 'Alex Chen',
				assignedEmail: 'alex@example.com',
				grantsSummary: ['member-guide', 'library', 'welcome'],
				expiresAtLabel: '17 Mar 2027',
				createdAtLabel: '3 Mar 2026'
			},
			{
				id: 'key_alex_shared',
				label: 'alex-shared-preview',
				secretHint: 'c41b',
				status: 'active',
				kind: 'shared',
				assignedName: 'Alex Chen',
				assignedEmail: 'alex@example.com',
				grantsSummary: ['welcome'],
				expiresAtLabel: studioT(plugin, 'access_never'),
				createdAtLabel: '10 Dec 2026'
			},
			{
				id: 'key_jordan_vip',
				label: 'jordan-vip',
				secretHint: 'a8e0',
				status: 'active',
				kind: 'reader',
				assignedName: 'Jordan Blake',
				assignedEmail: 'jordan@studio.test',
				grantsSummary: ['vip', 'library', 'essay-pack'],
				expiresAtLabel: '12 Jan 2027',
				createdAtLabel: '12 Dec 2026'
			},
			{
				id: 'key_sam_essay',
				label: 'sam-essay',
				secretHint: '11cd',
				status: 'paused',
				kind: 'reader',
				assignedEmail: 'sam.lee@newsletter.test',
				grantsSummary: ['essay-pack'],
				expiresAtLabel: '4 Jun 2027',
				createdAtLabel: '4 Dec 2026'
			},
			{
				id: 'key_unassigned_batch',
				label: 'batch-dec-18',
				secretHint: '77ea',
				status: 'active',
				kind: 'reader',
				assignedName: null,
				assignedEmail: null,
				grantsSummary: ['templates'],
				expiresAtLabel: studioT(plugin, 'access_never'),
				createdAtLabel: '18 Dec 2026'
			},
			{
				id: 'key_revoked_old',
				label: 'legacy-trial',
				secretHint: '0042',
				status: 'revoked',
				kind: 'reader',
				assignedName: 'Morgan Lee',
				assignedEmail: 'morgan@example.com',
				grantsSummary: ['welcome'],
				expiresAtLabel: '—',
				createdAtLabel: '1 Nov 2026'
			}
		]
	};
}
