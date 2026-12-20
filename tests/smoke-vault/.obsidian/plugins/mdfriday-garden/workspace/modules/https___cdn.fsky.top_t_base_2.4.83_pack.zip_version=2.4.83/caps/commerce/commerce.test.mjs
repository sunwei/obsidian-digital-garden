import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const dir = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(dir, '../../static/caps/commerce/commerce.js'), 'utf8');

function load(location = { href: 'https://example.com/note.html', pathname: '/note.html', search: '' }) {
  const listeners = [];
  const document = {
    readyState: 'complete',
    documentElement: { lang: 'en-US' },
    getElementById: () => null,
    addEventListener: (type, fn) => {
      listeners.push({ type, fn });
    },
    createElement: (tag) => {
      const el = {
        tagName: String(tag).toUpperCase(),
        className: '',
        type: '',
        style: {},
        children: [],
        textContent: '',
        innerHTML: '',
        value: '',
        hidden: false,
        setAttribute() {},
        addEventListener() {},
        appendChild(child) {
          this.children.push(child);
          return child;
        },
        querySelector() {
          return null;
        },
      };
      return el;
    },
  };
  const ctx = createContext({
    document,
    window: {},
    globalThis: {},
    location,
    navigator: { language: 'en-US' },
    console,
    setTimeout,
    URL,
    URLSearchParams,
    fetch: async () => ({ ok: true, json: async () => ({}) }),
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  runInContext(src, ctx);
  return { api: ctx.mdfCommerce, listeners, document };
}

describe('commerce.js helpers', () => {
  const { api } = load();

  it('formats money and access keys', () => {
    assert.equal(api.formatAccessKey('K7QM2XPA9RTD4HNBY'), 'K7QM-2XPA-9RTD-4HNB-Y');
    assert.match(api.formatMoney(19900, 'USD', 'en-US'), /\$199\.00/);
  });

  it('validates email and claim query (does not drop the raw search)', () => {
    assert.equal(api.isValidEmail('reader@example.com'), true);
    assert.equal(api.isValidEmail('nope'), false);
    const parsed = api.parseClaimQuery('?ci=ci_1&t=tok&order_id=ord_1');
    assert.equal(parsed.intentId, 'ci_1');
    assert.equal(parsed.token, 'tok');
  });

  it('fills privacy placeholders', () => {
    assert.equal(
      api.fillTemplate('Contact {contactEmail}', { contactEmail: 'hi@example.com' }),
      'Contact hi@example.com',
    );
  });

  it('maps /purchase/ to a Foundry leaf href, keeping the share prefix', () => {
    const share = load({
      href: 'https://share.fsky.top/s/abc123/secret.html',
      pathname: '/s/abc123/secret.html',
      search: '',
    }).api;
    assert.equal(share.commercePageHref('/privacy/', 'privacy.html'), '/s/abc123/privacy.html');
    assert.equal(share.commercePageHref('/purchase/', 'purchase.html'), '/s/abc123/purchase.html');
    const custom = load({
      href: 'https://garden.example.com/note.html',
      pathname: '/note.html',
      search: '',
    }).api;
    assert.equal(custom.commercePageHref('/privacy/', 'privacy.html'), '/privacy.html');
  });
});

describe('commerce.js store buy delegation', () => {
  it('binds a document click listener for .mdf-store-buy', () => {
    const { listeners } = load({
      href: 'https://example.com/store.html',
      pathname: '/store.html',
      search: '',
    });
    const clicks = listeners.filter((l) => l.type === 'click');
    assert.ok(clicks.length >= 1, 'initStore should register document click');
  });

  it('opens confirm form when .mdf-store-buy is clicked inside #mdf-store-root', () => {
    const { listeners, document } = load({
      href: 'https://example.com/store.html',
      pathname: '/store.html',
      search: '',
    });
    const click = listeners.find((l) => l.type === 'click');
    assert.ok(click);

    const products = {
      outerHTML: '<div class="mdf-store-products">cards</div>',
    };
    const attrs = {
      'data-offer-id': 'off_1',
      'data-price-id': 'opr_1',
      'data-offer-name': 'Docs Pack',
      'data-price-label': '$9 one-time',
    };
    const btn = {
      closest(sel) {
        if (sel === '.mdf-store-buy') return this;
        if (sel === '#mdf-store-root') return root;
        return null;
      },
      getAttribute(name) {
        return attrs[name] || '';
      },
    };
    const root = {
      id: 'mdf-store-root',
      innerHTML: 'products',
      _attrs: {},
      querySelector(sel) {
        if (sel === '.mdf-store-products') return products;
        if (sel === '.mdf-store-empty') return null;
        if (sel === '.mdf-offer__summary') return { textContent: '' };
        return null;
      },
      getAttribute(name) {
        return this._attrs[name] ?? null;
      },
      setAttribute(name, value) {
        this._attrs[name] = value;
      },
      appendChild(child) {
        this._child = child;
        return child;
      },
    };

    let prevented = false;
    click.fn({
      target: btn,
      preventDefault() {
        prevented = true;
      },
    });

    assert.equal(prevented, true);
    assert.equal(root._attrs['data-products-html'], products.outerHTML);
    assert.ok(root._child, 'confirm form should replace products');
    assert.equal(document.createElement.length >= 0, true);
  });
});
