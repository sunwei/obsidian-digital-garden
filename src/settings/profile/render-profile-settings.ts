import { Setting, type SettingDefinitionItem } from 'obsidian';
import type FridayPlugin from '../../main';
import { normalizeStoreProfile } from '../../commerce/commerce-core';
import { uiT } from '../domains/domain-view';
import { ProfileManageModal } from './profile-manage-modal';

/**
 * Settings ▸ Profile — overview status + Manage modal (same pattern as Projects / Payments).
 * Stored locally as storeProfile; stamped into params.mdf.store.profile on publish.
 */
export function getProfileSettingDefinitions(plugin: FridayPlugin): SettingDefinitionItem[] {
	const t = uiT(plugin);
	return [
		{
			type: 'group',
			heading: t('profile_heading'),
			cls: 'mdfriday-profile-group',
			items: [
				{
					name: t('profile_heading'),
					desc: t('profile_desc'),
					aliases: ['profile', 'bio', 'avatar', 'social', 'store profile', 'author'],
					render: (setting) => renderProfileOverview(plugin, setting),
				},
			],
		},
	];
}

function profileOverviewText(plugin: FridayPlugin): string {
	const t = uiT(plugin);
	const p = normalizeStoreProfile(plugin.settings.storeProfile);
	const name = p.displayName.trim();
	if (!name && !p.bio.trim() && !p.avatar.trim() && p.socials.length === 0) {
		return t('profile_empty');
	}
	const parts: string[] = [];
	if (name) parts.push(name);
	if (p.avatar) parts.push(t('profile_overview_has_avatar'));
	if (p.socials.length) parts.push(t('profile_overview_socials', { n: p.socials.length }));
	return parts.length ? parts.join(' · ') : t('profile_empty');
}

function renderProfileOverview(plugin: FridayPlugin, setting: Setting): () => void {
	const t = uiT(plugin);

	setting.setName(t('profile_heading'));
	setting.setDesc(profileOverviewText(plugin));
	setting.addButton((btn) => {
		btn.setButtonText(t('profile_manage')).setCta();
		btn.onClick(() => {
			new ProfileManageModal(plugin, {
				onChanged: () => {
					setting.setDesc(profileOverviewText(plugin));
				},
			}).open();
		});
	});

	return () => {};
}
