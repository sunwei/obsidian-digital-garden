import type FridayPlugin from '../../main';

/** Translate a Studio UI key (`studio.<key>`). */
export function studioT(
	plugin: FridayPlugin,
	key: string,
	params?: Record<string, string | number>
): string {
	return plugin.i18n.t(`studio.${key}`, params);
}

export function studioCopy(plugin: FridayPlugin, i18nTick: number) {
	void i18nTick;
	return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
}
