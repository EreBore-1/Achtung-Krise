import { CONFIG } from '../config';
import type { HexGrid } from './HexGrid';
import type { CrisisType, Scenario, Tile } from './types';

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Setzt eine Krise und hält den Zustand synchron */
export function setCrisis(tile: Tile, crisis: CrisisType): void {
  tile.crisis = crisis;
  tile.state = 'krise';
}

/** Entfernt eine Krise, z. B. nach erfolgreicher Bearbeitung */
export function clearCrisis(tile: Tile): void {
  tile.crisis = null;
  tile.state = 'normal';
}

/**
 * Regel: Ein Waldbrand kann nur in einem Waldfeld beginnen.
 * Regel: Eine Überschwemmung kann nur in einem Flussfeld beginnen.
 */
export function canStartOn(tile: Tile, crisis: CrisisType): boolean {
  if (tile.crisis !== null) return false;
  return crisis === 'waldbrand' ? tile.type === 'wald' : tile.type === 'fluss';
}

function isNearSettlement(grid: HexGrid, tile: Tile): boolean {
  return tile.type === 'besiedelt' || grid.neighbors(tile).some((n) => n.type === 'besiedelt');
}

/**
 * Regel: Zu Spielbeginn wird ein zufälliges Feld gewählt,
 * das mindestens ein Feld von einer Siedlung entfernt ist.
 */
export function startInitialCrisis(grid: HexGrid, scenario: Scenario): Tile | undefined {
  const crisis: CrisisType = scenario === 'waldbrand' ? 'waldbrand' : 'ueberschwemmung';
  const possible = grid.all().filter((t) => canStartOn(t, crisis));
  const preferred = possible.filter((t) => !isNearSettlement(grid, t));

  const candidates = preferred.length > 0 ? preferred : possible;
  const tile = shuffle(candidates)[0];
  if (tile) setCrisis(tile, crisis);
  return tile;
}

/** Darf sich eine Krise auf dieses Nachbarfeld ausbreiten? */
function canSpreadTo(grid: HexGrid, target: Tile, crisis: CrisisType): boolean {
  if (crisis === 'waldbrand') {
    // Regel: Ein Waldbrand kann sich nicht auf ein Fluss-Feld ausbreiten.
    // Regel: Felder mit einer Überschwemmung können nicht brennen.
    return target.crisis === null && target.type !== 'fluss';
  }

  // Überschwemmung
  if (target.crisis === 'ueberschwemmung') return false;
  // Regel: Überschwemmungen breiten sich nur in Felder am Fluss aus.
  return target.type === 'fluss' || grid.neighbors(target).some((n) => n.type === 'fluss');
}

/**
 * Regel: Die Krise breitet sich mit der Zeit aus.
 * Die übergebenen Felder greifen auf je CONFIG.spread.perTile Nachbarfelder über.
 * Gibt alle Felder zurück, deren Krise sich dadurch geändert hat.
 */
export function spreadFrom(grid: HexGrid, sources: Tile[]): Tile[] {
  const newFloods = new Set<Tile>();
  const newFires = new Set<Tile>();

  for (const source of sources) {
    const crisis = source.crisis;
    if (!crisis) continue;

    const options = grid.neighbors(source).filter((n) => canSpreadTo(grid, n, crisis));
    const targets = shuffle(options).slice(0, CONFIG.spread.perTile);

    for (const target of targets) {
      if (crisis === 'waldbrand') newFires.add(target);
      else newFloods.add(target);
    }
  }

  const changed: Tile[] = [];

  // Wasser zuerst: Regel "Felder mit einem Waldbrand können von einem Hochwasser gelöscht werden"
  for (const tile of newFloods) {
    setCrisis(tile, 'ueberschwemmung');
    changed.push(tile);
  }

  for (const tile of newFires) {
    if (tile.crisis === null) {
      setCrisis(tile, 'waldbrand');
      changed.push(tile);
    }
  }

  return changed;
}

/** Regel: Einschübe lösen eine neue Krise aus (an einem zufälligen erlaubten Feld) */
export function startRandomCrisis(grid: HexGrid, crisis: CrisisType): Tile | undefined {
  const candidates = grid.all().filter((t) => canStartOn(t, crisis));
  const tile = shuffle(candidates)[0];
  if (tile) setCrisis(tile, crisis);
  return tile;
}

export function crisisCount(grid: HexGrid): number {
  return grid.all().filter((t) => t.crisis !== null).length;
}