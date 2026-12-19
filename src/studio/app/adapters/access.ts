import type { AccessOverview } from '@mdfriday/ui/access-shared';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { listAccessKeys } from '../../../access/access-service';
import { formatDay, listStudioRemoteProjects } from './studio-api';

export async function loadAccessOverview(plugin: FridayPlugin): Promise<AccessOverview> {
	const projects = await listStudioRemoteProjects(plugin);
	const keys = [];
	for (const project of projects) {
		const rows = await listAccessKeys(plugin, project.id).catch(() => []);
		for (const row of rows) keys.push({ ...row, projectName: project.name });
	}
	const active = keys.filter((k) => k.status === 'active');
	const people = new Set(active.map((k) => (k.note && k.note.includes('@') ? k.note : k.label)).filter(Boolean));
	return {
		metrics: [
			{
				id: 'people',
				label: studioT(plugin, 'access_metric_people'),
				value: String(people.size),
				hint: studioT(plugin, 'access_metric_people_hint')
			},
			{
				id: 'grants',
				label: studioT(plugin, 'access_metric_grants'),
				value: String(active.reduce((sum, k) => sum + (k.grantsSummary?.length || k.grants.length), 0)),
				hint: studioT(plugin, 'access_metric_grants_hint')
			},
			{
				id: 'keys',
				label: studioT(plugin, 'access_metric_keys'),
				value: String(active.length),
				hint: studioT(plugin, 'access_metric_keys_hint')
			},
			{
				id: 'expiring',
				label: studioT(plugin, 'access_metric_expiring'),
				value: String(keys.filter((k) => k.expiresAt && k.expiresAt < Date.now() + 14 * 86400_000).length),
				hint: studioT(plugin, 'access_metric_expiring_hint'),
				tone: 'down'
			}
		],
		grants: active.map((key) => {
			const email = key.note && key.note.includes('@') ? key.note : key.label.includes('@') ? key.label : key.label;
			return {
				id: key.id,
				personName: key.label,
				personEmail: email,
				resourcesTitle: key.grantsSummary?.[0] || key.grants[0]?.scope || '',
				resourcesDetail: (key.grantsSummary ?? key.grants.map((g) => g.scope)).join(' + '),
				keyCount: 1,
				sourceLabel: studioT(plugin, key.source === 'purchase' ? 'access_source_purchase' : 'access_source_manual_grant'),
				grantedAtLabel: '',
				status: 'active' as const
			};
		}),
		keys: keys.map((key) => ({
			id: key.id,
			label: key.label,
			secretHint: key.secretHint,
			status: key.status === 'paused' || key.status === 'revoked' ? key.status : 'active',
			kind: key.kind,
			assignedEmail: key.note && key.note.includes('@') ? key.note : null,
			assignedName: key.label,
			grantsSummary: key.grantsSummary?.length ? key.grantsSummary : key.grants.map((g) => g.scope),
			expiresAtLabel: key.expiresAt ? formatDay(key.expiresAt) : studioT(plugin, 'access_never'),
			createdAtLabel: ''
		}))
	};
}
