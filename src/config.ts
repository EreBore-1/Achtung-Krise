import type { TileType } from './model/types';

export const CONFIG = {
  map: {
    cols: 14,
    rows: 10,
    forests: 3,
    maxForestSize: 8,
    settlements: 10,
  },
  time: {
    /** Echte Sekunden pro Spielstunde (5 → ein Spieltag dauert 120 Sekunden) */
    secondsPerHour: 5,
    /** Taste N (Test): so viele Spielstunden vorspulen */
    testSkipHours: 6,
  },
  briefing: {
    /** Dauer einer Besprechung in echten Sekunden. Die Spielzeit steht dabei still */
    seconds: 120,
    /** Mindestabstand zwischen zwei Besprechungen in Spielstunden */
    cooldownHours: 24,
    /** Spiel beginnt mit einer Besprechung um 0:00 Uhr (zählt als Besprechung von Tag 1) */
    startWithBriefing: true,
  },
  /** Nach so vielen Tagen endet das Spiel (gewonnen, falls nicht vorher verloren) */
  maxDays: 14,
  spread: {
    /** Alle wie viele Spielstunden ein Krisenfeld auf Nachbarfelder übergreift */
    hoursPerSpread: 12,
    /** Auf wie viele Nachbarfelder es dabei übergreift */
    perTile: 1,
  },
  /** Ab diesem Anteil an Krisenfeldern ist das Spiel verloren (0.7 = 70 %) */
  lossThreshold: 0.6,

  /** Verzögerte Sicht */
  vision: {
    /** Alle wie viele Spielstunden ein neues Lagebild erstellt wird */
    snapshotEveryHours: 6,
    /** Sichtweite der Einheiten: 0 = nur das eigene Feld, 1 = auch die direkten Nachbarfelder */
    unitSightRadius: 1,
    /** true = schon zu Spielbeginn gibt es ein Lagebild (die Startkrise ist sofort sichtbar) */
    snapshotAtStart: false,
  },

  units: {
    perRole: 3,
    /** Freischaltung in Spielstunden für Einheit 1, 2 und 3 jeder Rolle */
    unlockHours: [24, 48, 72],
    /** Bearbeitungsdauer in Spielstunden (Hälfte der Ausbreitungszeit) */
    processingHours: 6,
    /** Arbeitstempo koordinierter Einheiten (1.5 = 50 % schneller) */
    coordinationSpeed: 1.5,
    /** Wirkungsdauer der Koordination in Spielstunden */
    coordinationHours: 12,
  },
  resources: {
    /** Regel: Das Spiel beginnt mit der doppelten Anzahl an Ressourcen wie Spielende */
    startPerPlayer: 2,
    /** Kosten pro Bewegung (auch die erste Platzierung) */
    moveCost: 1,
    /** Einmalige Kosten beim Start der Bearbeitung eines Krisenfeldes */
    processingCost: 1,
    /** Alle wie viele Tage um 0:00 Uhr Nachschub kommt (2 = Tag 2, 4, 6 …) */
    resupplyEveryDays: 2,
    resupplyAmount: 4,
  },
  abilities: {
    /** Abklingzeit aller Fähigkeiten in Spielstunden */
    cooldownHours: 12,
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
  /** Rollenabhängige Meldungen über neue Krisenfelder */
  info: {
    /** BuMa: Wahrscheinlichkeit, dass Anwohner ein neues Krisenfeld melden */
    citizenChance: 0.6,
    /** BuMa: Wahrscheinlichkeit, dass die Meldung das richtige Feld nennt (sonst ein Nachbarfeld) */
    citizenAccuracy: 0.7,
    /** BuMa: Verzögerung in Spielstunden [frühestens, spätestens] */
    citizenDelayHours: [1, 4] as [number, number],
    /** Einsatzleitung: Wahrscheinlichkeit einer Leitstellen-Meldung je neuem Krisenfeld */
    leitstelleChance: 0.4,
    leitstelleDelayHours: [2, 5] as [number, number],
    /** Stabsleitung: Lagemeldung so viele Spielstunden nach jedem Lagebild */
    situationReportOffsetHours: 3,
  },
  /** Einschübe */
  events: {
    /** Wahrscheinlichkeit für einen Einschub pro Spieltag (0.5 = 50 %) */
    chancePerDay: 0.5,
    /** Frühester und spätester Zeitpunkt als Anteil des Tages (0.2 = ca. 5 Uhr) */
    earliest: 0.2,
    latest: 0.8,
    /** Ressourcenverlust beim Einschub "Materiallager beschädigt" */
    resourceLoss: 2,
    /** Dauer eines Einheitenausfalls in Spielstunden */
    outageHours: 12,
  },
};