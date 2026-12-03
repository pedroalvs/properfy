import { detailNavState, readDetailOrigin, originToPath, type DetailOrigin } from '../detail-nav';

describe('detail-nav', () => {
  it('detailNavState wraps the origin as { from }', () => {
    expect(detailNavState('today')).toEqual({ from: 'today' });
    expect(detailNavState('schedule')).toEqual({ from: 'schedule' });
  });

  it('readDetailOrigin returns the origin for a valid state', () => {
    expect(readDetailOrigin({ from: 'today' })).toBe('today');
    expect(readDetailOrigin({ from: 'schedule' })).toBe('schedule');
    expect(readDetailOrigin({ from: 'offers' })).toBe('offers');
    expect(readDetailOrigin({ from: 'more' })).toBe('more');
  });

  it('readDetailOrigin returns null for absent or unknown state (e.g. a deep link)', () => {
    expect(readDetailOrigin(null)).toBeNull();
    expect(readDetailOrigin(undefined)).toBeNull();
    expect(readDetailOrigin({})).toBeNull();
    expect(readDetailOrigin({ from: 'mars' })).toBeNull();
    expect(readDetailOrigin({ from: 123 })).toBeNull();
    expect(readDetailOrigin('today')).toBeNull();
  });

  it('originToPath maps each origin to its tab root', () => {
    const expected: Record<DetailOrigin, string> = {
      today: '/today',
      schedule: '/schedule',
      offers: '/marketplace',
      more: '/profile',
    };
    (Object.keys(expected) as DetailOrigin[]).forEach((origin) => {
      expect(originToPath(origin)).toBe(expected[origin]);
    });
  });
});
