import { HexGrid } from './HexGrid';
import type { Tile } from './types';
import { CONFIG } from '../config';

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export function generateMap(cols: number, rows: number): HexGrid {
  const grid = new HexGrid(cols, rows);
  createRiver(grid);
  createForests(grid, CONFIG.map.forests, CONFIG.map.maxForestSize);
  createSettlements(grid, CONFIG.map.settlements);
  return grid;
}

/** Fluss: läuft von der obersten zur untersten Zeile */
function createRiver(grid: HexGrid): void {
  const startCol = randomInt(Math.floor(grid.cols * 0.3), Math.floor(grid.cols * 0.7));
  let current = grid.get(startCol, 0)!;
  current.type = 'fluss';

  while (current.row < grid.rows - 1) {
    const row = current.row;
    const below = grid.neighbors(current).filter((n) => n.row === row + 1);
    current = pick(below);
    current.type = 'fluss';
  }
}

/** Wälder: wachsen von einem Startfeld aus in benachbarte Felder */
function createForests(grid: HexGrid, count: number, maxSize: number): void {
  for (let i = 0; i < count; i++) {
    const candidates = grid.all().filter((t) => t.type === 'flachland');
    if (candidates.length === 0) return;

    const seed = pick(candidates);
    seed.type = 'wald';

    const forest: Tile[] = [seed];
    const targetSize = randomInt(Math.ceil(maxSize / 2), maxSize);
    let attempts = 0;

    while (forest.length < targetSize && attempts < 50) {
      attempts++;
      const options = grid.neighbors(pick(forest)).filter((n) => n.type === 'flachland');
      if (options.length === 0) continue;

      const next = pick(options);
      next.type = 'wald';
      forest.push(next);
    }
  }
}

/** Siedlungen: auf Flachland, nicht direkt nebeneinander */
function createSettlements(grid: HexGrid, count: number): void {
  let placed = 0;
  let attempts = 0;

  while (placed < count && attempts < 200) {
    attempts++;
    const tile = pick(grid.all());
    if (tile.type !== 'flachland') continue;
    if (grid.neighbors(tile).some((n) => n.type === 'besiedelt')) continue;

    tile.type = 'besiedelt';
    placed++;
  }
}