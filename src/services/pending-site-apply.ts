/**
 * Pending ProjectState apply when Site.svelte had not registered yet.
 * Flushed from registerSiteComponent once the handle is ready.
 */
export type PendingSiteApply<T> = { state: T; epoch?: number };

/**
 * Take a pending apply if it still matches selectionEpoch.
 * Stale epochs (user switched target before mount) are dropped.
 */
export function takePendingSiteApply<T>(
	pending: PendingSiteApply<T> | null | undefined,
	selectionEpoch: number,
): PendingSiteApply<T> | null {
	if (!pending) return null;
	if (pending.epoch !== undefined && pending.epoch !== selectionEpoch) return null;
	return pending;
}
