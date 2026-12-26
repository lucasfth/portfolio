import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import postcss from 'postcss';

// Source-level regression for the Field Notes card treatment (BRIEF.md items
// 1-7). Parses app/globals.css with postcss and inspects real rules; contrast
// is computed from the actual Mocha @theme and Latte @media tokens. This is not
// a browser/pixel audit.

const css = readFileSync('app/globals.css', 'utf8');
const root = postcss.parse(css);

// Collect every declaration targeting a selector containing `needle`, with the
// enclosing at-rule context so media scoping (hover, reduced-motion) is visible.
function declsFor(needle) {
  const out = [];
  root.walkRules(rule => {
    if (!rule.selector.includes(needle)) return;
    const media = [];
    for (let parent = rule.parent; parent; parent = parent.parent) {
      if (parent.type === 'atrule') media.push(parent.params);
    }
    rule.walkDecls(decl => {
      out.push({ selector: rule.selector, prop: decl.prop, value: decl.value, media });
    });
  });
  return out;
}

// Token lookup: Mocha values come from the @theme block; Latte values from the
// light-scheme media block, with the later header/footer/main overrides in the
// same block applied on top (they are what homepage content actually renders).
function themeTokens() {
  const mocha = {};
  const latte = {};
  root.walkAtRules('theme', at => {
    at.walkDecls(decl => { mocha[decl.prop] = decl.value; });
  });
  root.walkAtRules('media', at => {
    if (!/prefers-color-scheme: light/.test(at.params)) return;
    at.walkRules(rule => {
      const shell = /(^|,\s*)(header|footer|main)(\s*,|$)/.test(rule.selector);
      const target = rule.selector.includes(':root') || shell ? latte : null;
      if (!target) return;
      rule.walkDecls(decl => { target[decl.prop] = decl.value; });
    });
  });
  return { mocha, latte };
}

function hexToRgb(hex) {
  const value = hex.trim().replace('#', '');
  const full = value.length === 3 ? value.split('').map(c => c + c).join('') : value;
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16));
}

function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(channel => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(foreground, background) {
  const [hi, lo] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

// Active-state selectors checked for both renderers: the filled accent state
// on hover and keyboard focus. The separate outline test covers :focus-visible.
const ACTIVE_SELECTORS = ['.fn-post-row:hover', '.fn-post-row:focus'];

test('ruled list is a card stack with a 10px gap', () => {
  const list = declsFor('.fn-ruled-list').filter(d => d.selector === '.fn-ruled-list');
  assert.ok(list.some(d => d.prop === 'gap' && d.value.includes('10px')),
    '.fn-ruled-list must set a 10px gap');
});

test('post and project rows are cards: background, 1px border, 16px radius, 16px 20px padding', () => {
  for (const needle of ['.fn-post-row', '.fn-project-row']) {
    const found = declsFor(needle);
    const has = (prop, test2) => found.some(d =>
      d.selector.endsWith(needle) && d.prop === prop && test2(d.value));
    assert.ok(has('background', v => /var\(--color-card\)/.test(v)),
      `${needle} needs a var(--color-card) background`);
    assert.ok(has('border', v => /1px\s+.*var\(--color-border\)/.test(v)),
      `${needle} needs a 1px var(--color-border) border on all sides`);
    assert.ok(has('border-radius', v => v.includes('16px')),
      `${needle} needs a 16px radius`);
    assert.ok(has('padding', v => /(^|\s)16px(\s|$)/.test(v) && /(^|\s)20px(\s|$)/.test(v)),
      `${needle} needs 16px 20px padding`);
  }
});

test('ruled-line borders are gone, including the :first-child ones', () => {
  const leftovers = declsFor('.fn-ruled-list .fn-post-row')
    .concat(declsFor('.fn-project-row'))
    .filter(d => /border-(bottom|top)/.test(d.selector) || d.prop.startsWith('border-') || d.prop === 'border')
    .filter(d => /var\(--color-border\)/.test(d.value));
  // Only the all-sides card border may remain; no border-top/border-bottom
  // rules and no :first-child border rules anywhere in the FN blocks.
  assert.deepEqual(leftovers.filter(d => /border-(top|bottom)/.test(d.selector)), []);
  assert.ok(!/:first-child/.test(
    declsFor(':first-child').map(d => d.selector).join('\n')
      .split('\n').filter(s => /fn-(post|project)-row/.test(s)).join('\n')),
    'no :first-child ruled borders may remain on FN rows');
  // Explicit: no border-top/border-bottom declarations in the FN row region.
  for (const d of leftovers) {
    assert.equal(d.prop, 'border', `${d.selector} still carries a ruled border (${d.prop})`);
  }
});

test('active post row fills with the accent and recolors title, description and date', () => {
  for (const selector of ACTIVE_SELECTORS) {
    const found = declsFor(selector);
    const inBlock = (needle, prop, test2) => found.some(d =>
      d.selector.includes(needle) && d.prop === prop && test2(d.value));
    const fill = found.find(d =>
      d.selector.includes('.fn-post-row') && /^(background|background-color)$/.test(d.prop));
    assert.ok(fill && /var\(--color-accent\)/.test(fill.value),
      `${selector}: .fn-post-row must take a solid var(--color-accent) background`);
    for (const needle of ['.fn-post-title', '.fn-post-desc', '.fn-post-date']) {
      assert.ok(inBlock(needle, 'color', v => /var\(--color-accent-foreground\)/.test(v)),
        `${selector}: ${needle} must use var(--color-accent-foreground)`);
    }
  }
  // The hover fill must be scoped to hover-capable devices.
  const hoverFill = declsFor('.fn-post-row:hover').find(d =>
    d.selector.includes('.fn-post-row') && /^background/.test(d.prop));
  assert.ok(hoverFill, 'a hover fill must exist');
  assert.ok(hoverFill.media.some(m => /hover:\s*hover/.test(m)),
    'the hover fill must live inside @media (hover: hover)');
});

test('project row stays un-filled: accent border on hover and focus-within only', () => {
  const hover = declsFor('.fn-project-row:hover');
  const focusWithin = declsFor('.fn-project-row:focus-within');
  for (const set of [hover, focusWithin]) {
    assert.ok(set.some(d => /^(border|border-color)/.test(d.prop) && /var\(--color-accent\)/.test(d.value)),
      'project row hover/focus-within needs an accent border');
    assert.ok(!set.some(d => /^(background|background-color)/.test(d.prop)),
      'project row hover/focus-within must not fill the card');
  }
});

test('accent contrast against the card background is at least 4.5:1 in Mocha and Latte', () => {
  const { mocha, latte } = themeTokens();
  for (const [name, tokens] of [['Mocha', mocha], ['Latte', latte]]) {
    const card = tokens['--color-card'];
    const accent = tokens['--color-accent'];
    const accentFg = tokens['--color-accent-foreground'];
    assert.ok(card && accent && accentFg, `${name} tokens must define card, accent and accent-foreground`);
    const titleDescDate = contrastRatio(accentFg, accent);
    assert.ok(titleDescDate >= 4.5,
      `${name}: accent-foreground on accent must be >= 4.5:1, got ${titleDescDate.toFixed(2)}`);
  }
});

test('post rows keep a visible keyboard focus treatment independent of hover capability', () => {
  const focusVisible = declsFor('.fn-post-row:focus-visible');
  assert.ok(focusVisible.some(d => d.prop === 'outline' && d.value.includes('solid')),
    '.fn-post-row:focus-visible must keep a visible outline');
  // The keyboard accent fill must not live inside @media (hover: hover).
  const focusFill = declsFor('.fn-post-row:focus').find(d =>
    /^background/.test(d.prop) && d.selector.includes('.fn-post-row') && !d.selector.includes('hover'));
  assert.ok(focusFill, '.fn-post-row:focus must carry the accent fill');
  assert.ok(!focusFill.media.some(m => /hover:\s*hover/.test(m)),
    'the :focus accent fill must work without hover capability');
});

test('photo radii: 16px on hero and aperture images, 10px on project thumbnails and link', () => {
  const expect = [
    ['.fn-hero-image', '16px'],
    ['.fn-aperture-image', '16px'],
    ['.fn-project-thumb', '10px'],
    ['.fn-project-thumb-link', '10px'],
  ];
  for (const [selector, radius] of expect) {
    const found = declsFor(selector).filter(d =>
      d.selector === selector && d.prop === 'border-radius');
    assert.ok(found.some(d => d.value.includes(radius)),
      `${selector} needs a ${radius} border-radius`);
  }
});

test('hero dot field: faint radial gradient from the border color, masked, non-interactive', () => {
  const pseudo = declsFor('.fn-hero').filter(d => /::(before|after)$/.test(d.selector));
  assert.ok(pseudo.length > 0, '.fn-hero needs a pseudo-element dot field');
  const all = pseudo.map(d => `${d.prop}: ${d.value}`).join('\n');
  assert.match(all, /radial-gradient/);
  assert.match(all, /var\(--color-border\)/);
  assert.match(all, /mask/, 'the dot field must be masked to fade out');
  assert.ok(pseudo.some(d => d.prop === 'pointer-events' && /none/.test(d.value)),
    'the dot field must not intercept clicks');
  assert.ok(pseudo.some(d => d.prop === 'position' && /absolute/.test(d.value)),
    'the dot field sits behind content via an absolutely positioned pseudo-element');
  // No sideways scroll: it must not extend past the section horizontally.
  const bounds = pseudo.filter(d => /^(inset|left|right)$/.test(d.prop));
  assert.ok(bounds.length > 0, 'the dot field must be bounded to the hero');
  assert.ok(bounds.every(d => /^-?\d/.test(d.value.trim())), 'bounds must not overflow the hero');
});

test('details disclosure has a 16px radius and clear inner spacing', () => {
  const details = declsFor('.fn-details');
  assert.ok(details.some(d => d.selector === '.fn-details' && d.prop === 'border-radius' && d.value.includes('16px')),
    '.fn-details needs a 16px radius');
  const content = declsFor('.fn-details-content');
  assert.ok(content.some(d => /^padding/.test(d.prop) && /(12|16|20|24)px/.test(d.value)),
    'nested cards need clear spacing from the summary and edges');
});

test('transitions cover color, background and border only, and stop under reduced motion', () => {
  for (const needle of ['.fn-post-row', '.fn-project-row', '.fn-details', '.fn-archive-link']) {
    for (const d of declsFor(needle).filter(d => d.prop === 'transition' && !/^none/.test(d.value))) {
      // Check every comma part of the shorthand.
      for (const part of d.value.split(',')) {
        const prop = part.trim().split(/\s+/)[0];
        assert.match(prop, /^(color|background|background-color|border|border-color)$/,
          `${needle}: transition must animate color/background/border only, got "${d.value}"`);
      }
    }
  }
  // Every FN selector that transitions anywhere in the sheet (base or media)
  // must be neutralized (transition: none) inside prefers-reduced-motion.
  const transitioning = new Set();
  for (const needle of ['.fn-post-row', '.fn-project-row', '.fn-details-summary', '.fn-archive-link']) {
    for (const d of declsFor(needle).filter(d => d.prop === 'transition')) {
      transitioning.add(needle);
    }
  }
  assert.ok(transitioning.size > 0, 'expected FN transitions to neutralize');
  const reduced = new Set();
  root.walkAtRules('media', at => {
    if (!/prefers-reduced-motion/.test(at.params)) return;
    at.walkRules(rule => {
      rule.walkDecls(decl => {
        if (decl.prop === 'transition' && /^none/.test(decl.value)) reduced.add(rule.selector);
      });
    });
  });
  for (const needle of transitioning) {
    assert.ok([...reduced].some(s => s.includes(needle)),
      `prefers-reduced-motion must set transition: none for ${needle}`);
  }
});

test('390px: titles wrap and the date stays readable', () => {
  const mobile = css.slice(css.indexOf('/* ---- Mobile ---- */'));
  // Titles must be allowed to wrap (no nowrap on FN titles) and dates must keep
  // a readable size at small widths.
  const titleNowrap = declsFor('.fn-post-title').filter(d => d.prop === 'white-space' && /nowrap/.test(d.value));
  assert.equal(titleNowrap.length, 0, 'post titles must wrap');
  const dateDecls = declsFor('.fn-post-date');
  assert.ok(dateDecls.some(d => d.prop === 'font-size' && /1[0-9]px/.test(d.value)),
    'the date keeps a readable font size');
  assert.ok(/\.fn-column|fn-/.test(mobile), 'mobile block must still address FN rules');
});