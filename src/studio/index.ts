import { addIcon, type WorkspaceLeaf } from 'obsidian';
import type FridayPlugin from '../main';
import { STUDIO_DISPLAY_NAME, STUDIO_ICON, STUDIO_ONLY, STUDIO_VIEW_TYPE } from './constants';
import { STUDIO_RIBBON_ICON_SVG } from './ribbon-icon';
import { StudioView } from './studio-view';
import './styles.css';

const LEGACY_SERVER_VIEW_TYPE = 'MDFriday_Garden';

export { STUDIO_ONLY, STUDIO_VIEW_TYPE } from './constants';

export function registerStudio(plugin: FridayPlugin) {
	addIcon(STUDIO_ICON, STUDIO_RIBBON_ICON_SVG);

	try {
		plugin.registerView(STUDIO_VIEW_TYPE, (leaf) => new StudioView(leaf, plugin));
	} catch {
		console.error('[studio] View already registered, skipping');
	}

	const ribbonEl = plugin.addRibbonIcon(STUDIO_ICON, STUDIO_DISPLAY_NAME, () => {
		void activateStudioView(plugin);
	});
	styleStudioIcon(ribbonEl.querySelector('svg'));

	plugin.addCommand({
		id: 'open-mdfriday-studio',
		name: STUDIO_DISPLAY_NAME,
		callback: () => {
			void activateStudioView(plugin);
		}
	});

	plugin.app.workspace.onLayoutReady(() => {
		if (STUDIO_ONLY) {
			for (const leaf of plugin.app.workspace.getLeavesOfType(LEGACY_SERVER_VIEW_TYPE)) {
				leaf.detach();
			}
		}
		styleStudioIcons(plugin);
	});

	plugin.registerEvent(plugin.app.workspace.on('layout-change', () => styleStudioIcons(plugin)));
}

function styleStudioIcon(svg: SVGSVGElement | null) {
	if (!svg) return;
	svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
	svg.setAttribute('width', '24');
	svg.setAttribute('height', '24');
	svg.setAttribute('viewBox', '0 0 24 24');
	svg.setAttribute('fill', 'none');
	svg.setAttribute('stroke', 'currentColor');
	svg.setAttribute('stroke-width', '2');
	svg.setAttribute('stroke-linecap', 'round');
	svg.setAttribute('stroke-linejoin', 'round');
}

function styleStudioIcons(plugin: FridayPlugin) {
	plugin.app.workspace.containerEl.querySelectorAll<SVGSVGElement>('svg.svg-icon.mdfriday-studio').forEach((svg) => {
		styleStudioIcon(svg);
	});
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
