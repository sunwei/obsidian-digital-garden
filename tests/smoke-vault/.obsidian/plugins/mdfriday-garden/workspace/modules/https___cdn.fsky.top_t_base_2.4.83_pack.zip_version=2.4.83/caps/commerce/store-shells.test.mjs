/**
 * Contract: garden commerce themes expose a store shell that includes
 * static product partials (#mdf-store-root / .mdf-store-buy markers in source).
 *
 * Run: node --test families/base/caps/commerce/store-shells.test.mjs
 *  (from theme/ or via path below)
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const familiesRoot = join(here, '../../..');

const GARDEN_STORE_THEMES = [
  {
    family: 'base',
    storeLayout: 'layouts/_default/store.html',
    shell: null,
  },
  {
    family: 'canopy',
    storeLayout: 'layouts/_default/store.html',
    shell: 'layouts/_partials/canopy/page-shell-store.html',
  },
  {
    family: 'folio',
    storeLayout: 'layouts/_default/store.html',
    shell: 'layouts/_partials/folio/page-shell-store.html',
  },
  {
    family: 'quartz',
    storeLayout: 'layouts/_default/store.html',
    shell: 'layouts/_partials/brew/page-shell-store.html',
  },
  {
    family: 'flint',
    storeLayout: 'layouts/_default/store.html',
    shell: 'layouts/_partials/docs/page-shell-store.html',
  },
  {
    family: 'jasper',
    storeLayout: 'layouts/_default/store.html',
    shell: 'layouts/_partials/help/page-shell-store.html',
  },
  {
    family: 'creator',
    storeLayout: 'layouts/_default/store.html',
    shell: 'layouts/_partials/creator/page-shell-store.html',
  },
  {
    family: 'atlas',
    storeLayout: 'layouts/_default/store.html',
    shell: 'layouts/_partials/atlas/page-shell-store.html',
  },
];

function read(rel) {
  return readFileSync(join(familiesRoot, rel), 'utf8');
}

describe('store shells across garden themes', () => {
  for (const theme of GARDEN_STORE_THEMES) {
    it(`${theme.family}: store.html layout exists`, () => {
      const p = join(familiesRoot, theme.family, theme.storeLayout);
      assert.equal(existsSync(p), true, p);
    });

    if (theme.shell) {
      it(`${theme.family}: page-shell-store includes profile + products partials`, () => {
        const html = read(join(theme.family, theme.shell));
        assert.match(html, /mdf-store-layout/);
        assert.match(html, /mdf-store-page/);
        assert.match(html, /store-profile\.html/);
        assert.match(html, /store-products\.html/);
      });
    }
  }

  it('base store-products uses #mdf-store-root and .mdf-store-buy', () => {
    const products = read('base/layouts/_partials/store-products.html');
    const card = read('base/layouts/_partials/store-product-card.html');
    assert.match(products, /id="mdf-store-root"/);
    assert.match(products, /mdfStore/);
    assert.match(card, /mdf-store-buy/);
    assert.match(card, /data-offer-id/);
    assert.match(card, /data-price-id/);
  });

  it('commerce.js binds static store buy via initStore', () => {
    const js = read('base/static/caps/commerce/commerce.js');
    assert.match(js, /function initStore\b/);
    assert.match(js, /\.mdf-store-buy/);
    assert.match(js, /#mdf-store-root/);
    // Store path must not re-fetch the public offers list (static stamp only).
    const initStoreBlock = js.slice(js.indexOf('function initStore'), js.indexOf('function downloadKey'));
    assert.equal(/fetchOffers|\/v1\/public\/commerce\/offers/.test(initStoreBlock), false);
  });

  it('pricing.html remains a compat alias to store layout', () => {
    for (const theme of GARDEN_STORE_THEMES) {
      const pricing = join(familiesRoot, theme.family, 'layouts/_default/pricing.html');
      if (!existsSync(pricing)) continue;
      const html = readFileSync(pricing, 'utf8');
      assert.match(
        html,
        /store|page-shell-store|mdf-store-layout/,
        `${theme.family} pricing.html should alias store`,
      );
    }
  });
});
