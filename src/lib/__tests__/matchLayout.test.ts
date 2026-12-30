import { describe, expect, it } from 'vitest';
import { DENSITIES, MATCH_DENSITIES, matchDensity, matchStyle, matchText, TEXT_FACTORS } from '../matchLayout';

describe('match layout', () => {
  it('maps the text sizes to their factors', () => {
    expect(TEXT_FACTORS).toEqual({ small: 1, medium: 1.15, large: 1.3, xlarge: 1.5 });
  });

  it('falls back to the defaults on missing or unknown values', () => {
    for (const v of [undefined, '', 'huge', 'toString']) {
      expect(matchText(v)).toBe('medium');
      expect(matchDensity(v)).toBe('detailed');
    }
    expect(matchStyle(null)).toBe(matchStyle({ matchText: 'medium', matchDensity: 'detailed' }));
  });

  it('writes the factor, the 12px floor and the density sizes', () => {
    expect(matchStyle({ matchText: 'small' })).toContain('--mt:1;--mt-min:0px');
    expect(matchStyle({ matchText: 'xlarge', matchDensity: 'compact' })).toContain('--mt:1.5;--mt-min:12px;--h-champ:36px');
    for (const d of MATCH_DENSITIES) expect(Object.keys(DENSITIES[d])).toEqual(Object.keys(DENSITIES.detailed));
  });
});
