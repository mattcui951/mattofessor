/** Text size and density of the match history and live match pages (the in-game panel keeps its own). */
import type { MatchDensity, MatchText } from './types';

export const TEXT_FACTORS: Record<MatchText, number> = { small: 1, medium: 1.15, large: 1.3, xlarge: 1.5 };

/** px. h: history row (h-maxgap: the widest the space between its columns gets), o: opened match, l: live row. */
export const DENSITIES: Record<MatchDensity, Record<string, number>> = {
  compact: { 'h-champ': 36, 'h-spell': 17, 'h-key': 28, 'h-aug': 16, 'h-item': 24, 'h-pad': 4, 'h-gap': 3, 'h-maxgap': 32, 'o-champ': 24, 'o-spell': 11, 'o-aug': 14, 'o-item': 18, 'o-pad': 1, 'l-champ': 36, 'l-spell': 16, 'l-recent': 18, 'l-pad': 3 },
  detailed: { 'h-champ': 44, 'h-spell': 21, 'h-key': 34, 'h-aug': 19, 'h-item': 28, 'h-pad': 8, 'h-gap': 6, 'h-maxgap': 56, 'o-champ': 30, 'o-spell': 14, 'o-aug': 18, 'o-item': 22, 'o-pad': 2, 'l-champ': 48, 'l-spell': 22, 'l-recent': 22, 'l-pad': 6 },
  spacious: { 'h-champ': 52, 'h-spell': 25, 'h-key': 40, 'h-aug': 23, 'h-item': 32, 'h-pad': 12, 'h-gap': 10, 'h-maxgap': 96, 'o-champ': 36, 'o-spell': 17, 'o-aug': 20, 'o-item': 26, 'o-pad': 5, 'l-champ': 56, 'l-spell': 26, 'l-recent': 26, 'l-pad': 10 },
};

export const MATCH_TEXTS = Object.keys(TEXT_FACTORS) as MatchText[];
export const MATCH_DENSITIES = Object.keys(DENSITIES) as MatchDensity[];

export function matchText(v: string | undefined): MatchText {
  return MATCH_TEXTS.includes(v as MatchText) ? (v as MatchText) : 'medium';
}

export function matchDensity(v: string | undefined): MatchDensity {
  return MATCH_DENSITIES.includes(v as MatchDensity) ? (v as MatchDensity) : 'detailed';
}

/** The CSS variables for the wrapper. Without them (the in-game panel) the styles' fallbacks apply. */
export function matchStyle(s: { matchText?: string; matchDensity?: string } | null | undefined): string {
  const text = matchText(s?.matchText);
  // From medium up no text goes under 12px; small keeps the sizes it always had.
  const vars = [`--mt:${TEXT_FACTORS[text]}`, `--mt-min:${text === 'small' ? 0 : 12}px`];
  for (const [k, v] of Object.entries(DENSITIES[matchDensity(s?.matchDensity)])) vars.push(`--${k}:${v}px`);
  return vars.join(';');
}
