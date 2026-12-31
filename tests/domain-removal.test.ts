import assert from 'node:assert/strict';
import { test } from 'node:test';
import { domainImpact, domainImpactMessage, selectionWithoutDomain } from '../src/services/domain-removal.ts';

const t = (key: string, params?: Record<string, string>) =>
	params ? `${key}:${Object.values(params).join('|')}` : key;

const project = { id: 'p1', title: 'Notes', shareUrl: 'https://mdfriday.com/s/abc/' };
const domain = (id: string, extra: Record<string, unknown> = {}) => ({
	id,
	hostname: `${id}.com`,
	status: 'active',
	certStatus: 'active',
	projectId: 'p1',
	boundProject: project,
	...extra,
});

test('a site with no other domain moves to its share address', () => {
	const impact = domainImpact({ domains: [domain('a'), domain('b', { certStatus: 'pending' })] }, 'a');
	assert.ok(impact);
	assert.deepEqual(impact.otherHosts, []);
	assert.deepEqual(domainImpactMessage('delete', impact, t), [
		'domains_impact_offline:Notes|a.com',
		'domains_impact_share:https://mdfriday.com/s/abc/',
		'domains_delete_restore',
	]);
});

test('a site with another working domain stays on it', () => {
	const impact = domainImpact(
		{ domains: [domain('a'), domain('b'), domain('c', { projectId: 'p2' })] },
		'a',
	);
	assert.ok(impact);
	assert.deepEqual(domainImpactMessage('unbind', impact, t), [
		'domains_impact_offline:Notes|a.com',
		'domains_impact_other_hosts:b.com',
		'domains_unbind_kept',
	]);
});

test('unused and not yet working domains do not claim a site goes offline', () => {
	const unused = domainImpact({ domains: [domain('a', { projectId: null, boundProject: null })] }, 'a');
	assert.ok(unused);
	assert.equal(unused.site, null);
	assert.deepEqual(domainImpactMessage('delete', unused, t), [
		'domains_impact_unused:a.com',
		'domains_delete_restore',
	]);
	const pending = domainImpact({ domains: [domain('a', { status: 'pending' })] }, 'a');
	assert.ok(pending);
	assert.equal(domainImpactMessage('delete', pending, t)[0], 'domains_impact_not_live:a.com');
	assert.equal(domainImpact({ domains: [] }, 'a'), null);
	assert.equal(domainImpact(null, 'a'), null);
});

test('the stored selection drops the domain and keeps a valid primary', () => {
	assert.deepEqual(
		selectionWithoutDomain({ domainIds: ['a', 'b'], primaryDomainId: 'a', allowMoveFrom: ['a'] }, 'a'),
		{ domainIds: ['b'], primaryDomainId: 'b', allowMoveFrom: [] },
	);
	assert.deepEqual(selectionWithoutDomain({ domainIds: ['a'], primaryDomainId: 'a' }, 'a'), {
		domainIds: [],
		primaryDomainId: null,
		allowMoveFrom: [],
	});
	assert.equal(selectionWithoutDomain({ domainIds: ['b'] }, 'a'), null);
	assert.equal(selectionWithoutDomain(undefined, 'a'), null);
});
