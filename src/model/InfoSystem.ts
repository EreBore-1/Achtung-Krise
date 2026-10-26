import { CONFIG } from '../config';
import type { HexGrid } from './HexGrid';
import type { CrisisType, InfoSource, RoleId, Tile } from './types';

/** Meldung ohne ID und Zeitpunkt. Die Session ergänzt beides */
export interface InfoDraft {
  role: RoleId;
  source: InfoSource;
  title: string;
  text: string;
  tile: Tile | null;
}

export const CRISIS_NAMES: Record<CrisisType, string> = {
  waldbrand: 'Waldbrand',
  ueberschwemmung: 'Überschwemmung',
};

/** So beschreiben Anwohner, was sie sehen */
const CITIZEN_WORDS: Record<CrisisType, string> = {
  waldbrand: 'Rauch und Flammen',
  ueberschwemmung: 'steigendes Wasser',
};

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/** Teilt die Karte in vier Sektoren */
function sectorOf(grid: HexGrid, tile: Tile): string {
  const northSouth = tile.row < grid.rows / 2 ? 'Nord' : 'Süd';
  const westEast = tile.col < grid.cols / 2 ? 'west' : 'ost';
  return northSouth + westEast;
}

/**
 * Stabsleitung: immer korrekt, aber nur grob nach Sektor.
 * @param since z. B. "Spielbeginn" oder "dem Lagebild von Tag 1, 06:00 Uhr"
 */
export function situationReport(grid: HexGrid, hidden: Tile[], since: string): InfoDraft {
  const base = {
    role: 'stabsleitung' as RoleId,
    source: 'lagemeldung' as InfoSource,
    title: 'Lagemeldung',
    tile: null,
  };

  if (hidden.length === 0) {
    return { ...base, text: `Seit ${since} wurden keine neuen Krisenfelder gemeldet.` };
  }

  const counts = new Map<string, number>();
  for (const tile of hidden) {
    const sector = sectorOf(grid, tile);
    counts.set(sector, (counts.get(sector) ?? 0) + 1);
  }
  const parts = [...counts].map(([sector, count]) => `${sector}: ${count}`);
  return { ...base, text: `Seit ${since}: ${hidden.length} neue Krisenfelder (${parts.join(', ')}).` };
}

/** BuMa: nennt ein genaues Feld, ist aber manchmal ungenau (dann ein Nachbarfeld) */
export function citizenReport(grid: HexGrid, tile: Tile): InfoDraft {
  let reported = tile;
  if (Math.random() > CONFIG.info.citizenAccuracy) {
    const neighbors = grid.neighbors(tile);
    if (neighbors.length > 0) reported = pick(neighbors);
  }
  return {
    role: 'buma',
    source: 'buergermeldung',
    title: 'Bürgermeldung (unbestätigt)',
    text: `Anwohner melden ${CITIZEN_WORDS[tile.crisis!]} bei Feld (${reported.col}, ${reported.row}).`,
    tile: reported,
  };
}

/** Einsatzleitung: bestätigt, aber nur mit grober Ortsangabe */
export function leitstelleReport(tile: Tile): InfoDraft {
  return {
    role: 'einsatzleitung',
    source: 'leitstelle',
    title: 'Leitstelle',
    text: `Bestätigtes Krisenfeld (${CRISIS_NAMES[tile.crisis!]}) in Zeile ${tile.row}. Genaue Lage unbekannt.`,
    tile: null,
  };
}