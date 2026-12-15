import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Guards the progressive-enhancement fallback for the dynamic-viewport height
// utility. `h-dvh` keeps fixed, full-viewport surfaces (sidebar rail, drawers,
// map shells) pinned to the visible viewport on mobile Safari; browsers without
// the `dvh` unit (Safari < 15.4) need the `100vh` fallback declared first so the
// element does not collapse to `height: auto`. See the comment in global.css.
describe('global.css — h-dvh fallback', () => {
  // The web vitest suite runs with cwd = apps/web.
  const css = readFileSync(resolve(process.cwd(), 'src/styles/global.css'), 'utf8');

  it('overrides .h-dvh with a 100vh fallback before 100dvh', () => {
    const match = css.match(/\.h-dvh\s*\{([^}]*)\}/);
    expect(match, 'a .h-dvh override must exist in global.css').not.toBeNull();
    const body = match?.[1] ?? '';
    const vhIndex = body.indexOf('height: 100vh');
    const dvhIndex = body.indexOf('height: 100dvh');
    expect(vhIndex, 'the 100vh fallback must be present').toBeGreaterThanOrEqual(0);
    expect(dvhIndex, 'the 100dvh declaration must be present').toBeGreaterThanOrEqual(0);
    // 100dvh must come second so supporting browsers keep the live viewport.
    expect(dvhIndex).toBeGreaterThan(vhIndex);
  });

  it('declares the override after @tailwind utilities so it wins the cascade', () => {
    const utilitiesIndex = css.indexOf('@tailwind utilities');
    const overrideIndex = css.indexOf('.h-dvh');
    expect(utilitiesIndex).toBeGreaterThanOrEqual(0);
    expect(overrideIndex).toBeGreaterThan(utilitiesIndex);
  });
});
