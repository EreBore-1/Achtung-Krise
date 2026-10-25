import type { TileType } from './model/types';

export const CONFIG = {
  map: {
    cols: 14,
    rows: 10,
    forests: 3,
    maxForestSize: 8,
    settlements: 10,
  },
  /** Phasendauern in Sekunden (im echten Spiel jeweils 15 Minuten = 900) */
  phases: {
    briefingSeconds: 120,
    workSeconds: 120,
  },
  /** Nach diesem Tag ist das Spiel gewonnen. Zum Testen bewusst hoch */
  maxDays: 30,
  /** Auf wie viele Nachbarfelder sich ein Krisenfeld pro Tag ausbreitet */
  spreadPerTile: 3,
  /** Ab diesem Anteil an Krisenfeldern ist das Spiel verloren (0.7 = 70 %) */
  lossThreshold: 0.7,

  units: {
    perRole: 3,
    /** Bearbeitungszeit als Anteil der Arbeitsphase (1.0 = ganze Phase wie im Originalkonzept) */
    processingShare: 0.5,
    /** Arbeitstempo koordinierter Einheiten (1.5 = 50 % schneller) */
    coordinationSpeed: 1.5,
  },
  resources: {
    /** Regel: Das Spiel beginnt mit der doppelten Anzahl an Ressourcen wie Spielende */
    startPerPlayer: 2,
    /** Kosten pro Bewegung (auch die erste Platzierung) */
    moveCost: 1,
    /** Einmalige Kosten beim Start der Bearbeitung eines Krisenfeldes */
    processingCost: 1,
    /** Alle wie viele Tage Nachschub kommt (2 = Tag 2, 4, 6 …) */
    resupplyEveryDays: 2,
    resupplyAmount: 5,
  },
  abilities: {
    usesPerWorkPhase: 1,
    /** "Bevölkerung informieren": so viel später tritt die Niederlage ein (0.02 = 2 %) */
    informThresholdBonus: 0.02,
    /** "Verstärkung anfordern": so viele Ressourcen gibt es pro eingetauschter Meldung */
    reinforcementAmount: 2,
  },
  /** Krisen auf diesen Feldtypen brauchen Einheiten mehrerer Rollen */
  multiRole: {
    tileTypes: ['besiedelt'] as TileType[],
    requiredRoles: 2,
  },
  /** Rollenabhängige Informationen zu Beginn jeder Besprechung */
  info: {
    /** Anzahl Bürgermeldungen pro Besprechung (BuMa) */
    citizenReports: 2,
    /** Wahrscheinlichkeit, dass eine Bürgermeldung das richtige Feld nennt (sonst ein Nachbarfeld) */
    citizenAccuracy: 0.7,
    /** Höchstzahl an Rückmeldungen der Einheiten pro Besprechung (Einsatzleitung) */
    unitReports: 3,
  },
  /** Einschübe während der Arbeitsphase */
  events: {
    /** Wahrscheinlichkeit für einen Einschub pro Arbeitsphase (0.5 = 50 %) */
    chancePerWorkPhase: 0.5,
    /** Frühester und spätester Zeitpunkt als Anteil der Arbeitsphase */
    earliest: 0.2,
    latest: 0.8,
    /** Ressourcenverlust beim Einschub "Materiallager beschädigt" */
    resourceLoss: 2,
  },
};