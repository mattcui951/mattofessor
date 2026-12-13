import type { TftSetTables } from './types';
import { set19 } from './set19';

export type * from './types';

/** One module per set. Adding a set is one file plus one line here. */
export const tftTablesBySet: Record<number, TftSetTables> = {
	19: set19
};

export function tftTablesFor(set: number): TftSetTables | undefined {
	return tftTablesBySet[set];
}
