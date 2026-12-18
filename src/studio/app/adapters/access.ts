/**
 * Fake Access adapter for Studio UI development.
 * Mirrors access-service list keys + person-centric grants aggregation.
 */
import type { AccessOverview } from '@mdfriday/ui/access-shared';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function loadAccessOverview(): Promise<AccessOverview> {
	await sleep(140);
	return {
		metrics: [
			{
				id: 'people',
				label: 'People with Access',
				value: '185',
				hint: 'Unique people'
			},
			{
				id: 'grants',
				label: 'Active Grants',
				value: '342',
				hint: 'Resource permissions'
			},
			{
				id: 'keys',
				label: 'Active Keys',
				value: '216',
				hint: 'Valid credentials'
			},
			{
				id: 'expiring',
				label: 'Expiring Soon',
				value: '8',
				hint: 'Next 30 days',
				tone: 'down'
			}
		],
		grants: [
			{
				id: 'g-alex-masterclass',
				personName: 'Alex Chen',
				personEmail: 'alex@example.com',
				resourcesTitle: 'Digital Garden Masterclass',
				resourcesDetail: '3 Resources · member-guide + library + welcome',
				keyCount: 2,
				sourceLabel: 'Product Purchase',
				grantedAtLabel: '17 Dec 2026',
				status: 'active'
			},
			{
				id: 'g-jordan-vip',
				personName: 'Jordan Blake',
				personEmail: 'jordan@studio.test',
				resourcesTitle: 'VIP Membership',
				resourcesDetail: '5 Resources · vip + library + essays',
				keyCount: 1,
				sourceLabel: 'Product Purchase',
				grantedAtLabel: '12 Dec 2026',
				status: 'expiring_soon'
			},
			{
				id: 'g-sam-manual',
				personEmail: 'sam.lee@newsletter.test',
				resourcesTitle: 'Essay pack',
				resourcesDetail: '1 Resource · essay-pack',
				keyCount: 1,
				sourceLabel: 'Manual Grant',
				grantedAtLabel: '4 Dec 2026',
				status: 'active'
			},
			{
				id: 'g-morgan-pending',
				personName: 'Morgan Lee',
				personEmail: 'morgan@example.com',
				resourcesTitle: 'Publish templates',
				resourcesDetail: '1 Resource · templates',
				keyCount: 0,
				sourceLabel: 'Manual Grant',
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
				expiresAtLabel: 'Never',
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
				expiresAtLabel: 'Never',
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
