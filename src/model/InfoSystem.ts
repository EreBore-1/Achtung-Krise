import { CONFIG } from '../config';
import type { HexGrid } from './HexGrid';
import { ROLES } from './roles';
import type { CrisisType, InfoSource, RoleId, Tile, Unit } from './types';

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

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Teilt die Karte in vier Sektoren */
function sectorOf(grid: HexGrid, tile: Tile): string {
  const northSouth = tile.row < grid.rows / 2 ? 'Nord' : 'Süd';
  const westEast = tile.col < grid.cols / 2 ? 'west' : 'ost';
  return northSouth + westEast;
}

/** Stabsleitung: immer korrekt, aber nur grob nach Sektor */
export function situationReport(grid: HexGrid, hidden: Tile[]): InfoDraft {
  const base = { role: 'stabsleitung' as RoleId, source: 'lagemeldung' as InfoSource, title: 'Lagemeldung', tile: null };

  if (hidden.length === 0) {
    return { ...base, text: 'Seit der letzten Lage wurden keine neuen Krisenfelder gemeldet.' };
  }

  const counts = new Map<string, number>();
  for (const tile of hidden) {
    const sector = sectorOf(grid, tile);
    counts.set(sector, (counts.get(sector) ?? 0) + 1);
  }
  const parts = [...counts].map(([sector, count]) => `${sector}: ${count}`);
  return { ...base, text: `Neue Krisenfelder seit der letzten Lage: ${hidden.length} (${parts.join(', ')}).` };
}

/** BuMa: nennt genaue Felder, ist aber manchmal ungenau (dann ein Nachbarfeld) */
export function citizenReports(grid: HexGrid, hidden: Tile[]): InfoDraft[] {
  const reports: InfoDraft[] = [];

  for (const tile of shuffle(hidden).slice(0, CONFIG.info.citizenReports)) {
    let reported = tile;
    if (Math.random() > CONFIG.info.citizenAccuracy) {
      const neighbors = grid.neighbors(tile);
      if (neighbors.length > 0) reported = pick(neighbors);
    }
    reports.push({
      role: 'buma',
      source: 'buergermeldung',
      title: 'Bürgermeldung (unbestätigt)',
      text: `Anwohner melden ${CITIZEN_WORDS[tile.crisis!]} bei Feld (${reported.col}, ${reported.row}).`,
      tile: reported,
    });
  }

  if (reports.length === 0) {
    reports.push({
      role: 'buma',
      source: 'buergermeldung',
      title: 'Bürgermeldungen',
      text: 'Keine neuen Bürgermeldungen eingegangen.',
      tile: null,
    });
  }
  return reports;
}

/** Einsatzleitung: exakte Rückmeldungen, aber nur rund um eingesetzte Einheiten */
export function unitReports(grid: HexGrid, hidden: Tile[], units: Unit[]): InfoDraft[] {
  const hiddenSet = new Set(hidden);
  const reported = new Set<Tile>();
  const reports: InfoDraft[] = [];

  for (const unit of units) {
    if (!unit.tile) continue;
    for (const tile of [unit.tile, ...grid.neighbors(unit.tile)]) {
      if (!hiddenSet.has(tile) || reported.has(tile)) continue;
      reported.add(tile);
      reports.push({
        role: 'einsatzleitung',
        source: 'einheitenmeldung',
        title: `Rückmeldung ${ROLES[unit.role].name} ${unit.number}`,
        text: `${CRISIS_NAMES[tile.crisis!]} bestätigt bei Feld (${tile.col}, ${tile.row}).`,
        tile,
      });
    }
  }

  if (reports.length > 0) return reports.slice(0, CONFIG.info.unitReports);

  // Keine Einheit in der Nähe: grober Hinweis der Leitstelle
  if (hidden.length > 0) {
    const tile = pick(hidden);
    return [{
      role: 'einsatzleitung',
      source: 'leitstelle',
      title: 'Leitstelle',
      text: `Bestätigtes neues Krisenfeld in Zeile ${tile.row}. Genaue Lage unbekannt.`,
      tile: null,
    }];
  }

  return [{
    role: 'einsatzleitung',
    source: 'einheitenmeldung',
    title: 'Einheiten',
    text: 'Keine Rückmeldungen über neue Krisenfelder.',
    tile: null,
  }];
}