import type { WorkspaceLeaf } from 'obsidian';
import type FridayPlugin from '../main';
import { STUDIO_DISPLAY_NAME, STUDIO_ICON, STUDIO_ONLY, STUDIO_VIEW_TYPE } from './constants';
import { StudioView } from './studio-view';
import './styles.css';

const LEGACY_SERVER_VIEW_TYPE = 'MDFriday_Garden';

export { STUDIO_ONLY, STUDIO_VIEW_TYPE } from './constants';

export function registerStudio(plugin: FridayPlugin) {
	try {
		plugin.registerView(STUDIO_VIEW_TYPE, (leaf) => new StudioView(leaf, plugin));
	} catch {
		console.error('[studio] View already registered, skipping');
	}

	plugin.addRibbonIcon(STUDIO_ICON, STUDIO_DISPLAY_NAME, () => {
		void activateStudioView(plugin);
	});

	plugin.addCommand({
		id: 'open-mdfriday-studio',
		name: STUDIO_DISPLAY_NAME,
		callback: () => {
			void activateStudioView(plugin);
		}
	});

	if (STUDIO_ONLY) {
		plugin.app.workspace.onLayoutReady(() => {
			for (const leaf of plugin.app.workspace.getLeavesOfType(LEGACY_SERVER_VIEW_TYPE)) {
				leaf.detach();
			}
		});
	}
}

export async function activateStudioView(plugin: FridayPlugin) {
	const { workspace } = plugin.app;
	const existing = workspace.getLeavesOfType(STUDIO_VIEW_TYPE);
	const leaf: WorkspaceLeaf = existing[0] ?? workspace.getLeaf('tab');

	if (existing.length === 0) {
		await leaf.setViewState({ type: STUDIO_VIEW_TYPE, active: true });
	}

	await workspace.revealLeaf(leaf);
}
