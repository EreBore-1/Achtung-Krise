export type TileType = 'flachland' | 'fluss' | 'wald' | 'besiedelt';

export type TileState = 'normal' | 'krise';

export type CrisisType = 'waldbrand' | 'ueberschwemmung';

export type Scenario = 'waldbrand' | 'hochwasser';

export type Phase = 'besprechung' | 'arbeit' | 'ende';

export type GameResult = 'gewonnen' | 'verloren';

export type RoleId = 'stabsleitung' | 'buma' | 'einsatzleitung';

export interface Tile {
  col: number;
  row: number;
  type: TileType;
  state: TileState;
  crisis: CrisisType | null; // null = keine Krise
}

export interface Unit {
  id: string;           // z. B. "buma-2"
  role: RoleId;
  number: number;       // 1 bis 3 innerhalb der Rolle
  tile: Tile | null;    // null = im Bereitstellungsraum
  coordinated: boolean; // durch "Koordination" beschleunigt
  disabled: boolean;    // durch einen Einschub ausgefallen
}

export type MarkerType = 'gefahr' | 'prioritaet' | 'einheit' | 'erledigt';

export interface Marker {
  type: MarkerType;
  role: RoleId; // wer die Markierung gesetzt hat
}

export interface ChecklistItem {
  id: number;
  text: string;
  done: boolean;
  role: RoleId; // wer die Aufgabe angelegt hat
}

export type InfoSource = 'lagemeldung' | 'buergermeldung' | 'einheitenmeldung' | 'leitstelle' | 'einschub';

/** Eine Information, die nur eine Rolle erhält */
export interface InfoMessage {
  id: number;
  role: RoleId;      // wer die Meldung sieht
  day: number;
  phase: Phase;      // wann sie eingegangen ist
  source: InfoSource;
  title: string;
  text: string;
  tile: Tile | null; // betroffenes Feld, falls die Meldung eines nennt
}