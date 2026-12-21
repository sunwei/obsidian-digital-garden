import type { WorkspaceManageOperations, WorkspaceManageResource } from '@mdfriday/core';
import type FridayPlugin from '../../../main';

export async function authToken(plugin: FridayPlugin): Promise<string | null> {
	const auth = await plugin.projectServiceManager?.resolveAuthToken();
	return auth?.token ?? null;
}

export function manageOperations(plugin: FridayPlugin): WorkspaceManageOperations | null {
	const service = plugin.foundryPublishService;
	if (!service || !plugin.absWorkspacePath || typeof service.workspaceManageOperations !== 'function') return null;
	return service.workspaceManageOperations();
}

export function workspacePath(plugin: FridayPlugin): string {
	return plugin.absWorkspacePath;
}

/** Cached rows from the workspace, without a remote request. Null when nothing is cached. */
export async function readCachedStudioManageResource(
	plugin: FridayPlugin,
	projectName: string,
	resource: WorkspaceManageResource
): Promise<Record<string, unknown>[] | null> {
	const service = plugin.foundryPublishService;
	if (!service || !plugin.absWorkspacePath) return null;
	const result = await service.readWorkspaceManageResource(plugin.absWorkspacePath, projectName, resource);
	return result.data;
}

/** Rows through the core service. The service refreshes from the remote API when its workspace cache is empty or older than 60 seconds. */
export async function loadStudioManageResource(
	plugin: FridayPlugin,
	projectName: string,
	resource: WorkspaceManageResource,
	options: { force?: boolean } = {}
): Promise<Record<string, unknown>[]> {
	const service = plugin.foundryPublishService;
	if (!service || !plugin.absWorkspacePath) return [];
	const result = await service.getWorkspaceManageResource(
		plugin.absWorkspacePath,
		projectName,
		resource,
		await authToken(plugin),
		options
	);
	return result.data ?? [];
}

export async function invalidateStudioManageResource(
	plugin: FridayPlugin,
	projectName: string,
	resources: WorkspaceManageResource[]
): Promise<void> {
	const service = plugin.foundryPublishService;
	if (!service || !plugin.absWorkspacePath) return;
	await service.invalidateWorkspaceManageData(plugin.absWorkspacePath, projectName, resources);
}
