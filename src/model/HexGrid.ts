import type { Tile } from './types';

// Nachbar-Richtungen für "spitze" Hexagone (Spitze oben).
// Jede zweite Zeile ist eingerückt, deshalb unterscheiden sich gerade und ungerade Zeilen.
const NEIGHBORS_EVEN_ROW = [[+1, 0], [0, -1], [-1, -1], [-1, 0], [-1, +1], [0, +1]];
const NEIGHBORS_ODD_ROW = [[+1, 0], [+1, -1], [0, -1], [-1, 0], [0, +1], [+1, +1]];

export class HexGrid {
  readonly cols: number;
  readonly rows: number;
  private tiles: Tile[][] = [];

  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;

    for (let row = 0; row < rows; row++) {
      const line: Tile[] = [];
      for (let col = 0; col < cols; col++) {
      line.push({ col, row, type: 'flachland', state: 'normal', crisis: null });      }
      this.tiles.push(line);
    }
  }

  inBounds(col: number, row: number): boolean {
    return col >= 0 && col < this.cols && row >= 0 && row < this.rows;
  }

  get(col: number, row: number): Tile | undefined {
    return this.inBounds(col, row) ? this.tiles[row][col] : undefined;
  }

  all(): Tile[] {
    return this.tiles.flat();
  }

  neighbors(tile: Tile): Tile[] {
    const directions = tile.row % 2 === 0 ? NEIGHBORS_EVEN_ROW : NEIGHBORS_ODD_ROW;
    const result: Tile[] = [];

    for (const [dc, dr] of directions) {
      const neighbor = this.get(tile.col + dc, tile.row + dr);
      if (neighbor) result.push(neighbor);
    }
    return result;
  }
}