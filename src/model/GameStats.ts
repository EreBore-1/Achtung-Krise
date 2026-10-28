import { CONFIG } from '../config';
import { ROLES, ROLE_ORDER } from './roles';
import { HOURS_PER_DAY, formatGameTime } from './time';
import type { CrisisType, GameResult, MarkerType, RoleId, Scenario, Tile, TileType } from './types';

export type CrisisCause = 'start' | 'ausbreitung' | 'einschub';
export type DiscoveryVia = 'lagebild' | 'einheit';
export type BriefingEnd = 'zustimmung' | 'stabsleitung' | 'zeit' | 'test';
export type EndReason = 'alle-krisen-geloest' | 'zeitlimit' | 'krisenschwelle';
export type ResourceUse = 'bewegung' | 'bearbeitung';
export type ResourceGain = 'nachschub' | 'verstaerkung';

/** Lebenslauf eines einzelnen Krisenfeldes. Alle Zeiten in Spielstunden seit Spielbeginn */
interface CrisisRecord {
  id: number;
  feld: string;
  spalte: number;
  zeile: number;
  feldtyp: TileType;
  krise: CrisisType;
  ursache: CrisisCause;
  entstandenStd: number;
  gemeldetStd: number | null;
  entdecktStd: number | null;
  entdecktDurch: DiscoveryVia | null;
  bearbeitungBegonnenStd: number | null;
  beendetStd: number | null;
  /** 'ersetzt' = z. B. ein Waldbrand wurde durch Hochwasser gelöscht */
  beendetDurch: 'bearbeitet' | 'ersetzt' | null;
}

interface BriefingRecord {
  beginn: string;
  beginnStd: number;
  dauerSekunden: number;
  beendetDurch: BriefingEnd;
}

interface LogEntry {
  spielzeit: string;
  spielzeitStd: number;
  echtzeitSekunden: number;
  typ: string;
  details: string;
}

/** Grobe Kennzahlen für den Auswertungsbildschirm */
export interface StatsSummary {
  result: GameResult | null;
  reason: EndReason | null;
  days: number;
  hours: number;
  resourcesSpent: number;
  spentMove: number;
  spentProcessing: number;
  resourcesLost: number;
  peakCount: number;
  peakPercent: number;
  peakHours: number;
  created: number;
  resolved: number;
  briefings: number;
  briefingSeconds: number;
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function zeroByRole(): Record<RoleId, number> {
  return { stabsleitung: 0, buma: 0, einsatzleitung: 0 };
}

/** Mittelwert, Median, Minimum und Maximum einer Liste von Zeitspannen */
function describe(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return {
    anzahl: values.length,
    mittelwertStd: round(values.reduce((sum, v) => sum + v, 0) / values.length),
    medianStd: round(median),
    minStd: round(sorted[0]),
    maxStd: round(sorted[sorted.length - 1]),
  };
}

function localTimestamp(date: Date): string {
  const pad = (n: number) => n.toString().padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

/**
 * Sammelt Kennzahlen für Auswertung und Spielprotokoll.
 * Enthält bewusst keinen Phaser-Code.
 */
export class GameStats {
  private readonly now: () => number;
  private readonly scenario: Scenario;
  private readonly totalTiles: number;
  private readonly startedAt = new Date();
  private realMs = 0;

  private readonly crises: CrisisRecord[] = [];
  /** Aktuell bestehendes Krisenfeld je Feld */
  private readonly active = new Map<Tile, CrisisRecord>();
  private nextCrisisId = 1;
  private peak = { count: 0, hours: 0 };

  private readonly resourcesStart: number;
  private readonly gained: Record<ResourceGain, number> = { nachschub: 0, verstaerkung: 0 };
  private readonly spent: Record<ResourceUse, number> = { bewegung: 0, bearbeitung: 0 };
  private lost = 0;

  private readonly briefings: BriefingRecord[] = [];
  private briefingStart: { hours: number; realMs: number } | null = null;

  private readonly markers = {
    gesetzt: 0,
    entfernt: 0,
    nachTyp: { gefahr: 0, prioritaet: 0, einheit: 0, erledigt: 0 } as Record<MarkerType, number>,
    nachRolle: zeroByRole(),
  };
  private readonly checklist = { angelegt: 0, abgehakt: 0 };
  private readonly abilities: Array<{
    rolle: RoleId;
    faehigkeit: string;
    spielzeit: string;
    spielzeitStd: number;
    details: string;
  }> = [];
  private readonly moves = zeroByRole();
  private readonly events: Array<{ spielzeit: string; spielzeitStd: number; titel: string; text: string }> = [];
  private readonly log: LogEntry[] = [];

  private result: GameResult | null = null;
  private endReason: EndReason | null = null;
  private endHours: number | null = null;

  /** @param now liefert die aktuelle Spielzeit in Stunden */
  constructor(scenario: Scenario, totalTiles: number, resourcesStart: number, now: () => number) {
    this.scenario = scenario;
    this.totalTiles = totalTiles;
    this.resourcesStart = resourcesStart;
    this.now = now;
    this.logAction('spielstart', `Szenario: ${scenario}`);
  }

  // ─── Erfassen ─────────────────────────────────────────────────

  addRealTime(ms: number): void {
    this.realMs += ms;
  }

  logAction(typ: string, details: string): void {
    const hours = this.now();
    this.log.push({
      spielzeit: formatGameTime(hours),
      spielzeitStd: round(hours),
      echtzeitSekunden: round(this.realMs / 1000, 1),
      typ,
      details,
    });
  }

  crisisCreated(tile: Tile, cause: CrisisCause): void {
    if (!tile.crisis) return;
    const hours = round(this.now());

    // Bestand auf dem Feld schon eine Krise, wurde sie ersetzt (Hochwasser löscht Waldbrand)
    const previous = this.active.get(tile);
    if (previous) {
      previous.beendetStd = hours;
      previous.beendetDurch = 'ersetzt';
    }

    const record: CrisisRecord = {
      id: this.nextCrisisId++,
      feld: `(${tile.col}, ${tile.row})`,
      spalte: tile.col,
      zeile: tile.row,
      feldtyp: tile.type,
      krise: tile.crisis,
      ursache: cause,
      entstandenStd: hours,
      gemeldetStd: null,
      entdecktStd: null,
      entdecktDurch: null,
      bearbeitungBegonnenStd: null,
      beendetStd: null,
      beendetDurch: null,
    };
    this.crises.push(record);
    this.active.set(tile, record);

    if (this.active.size > this.peak.count) this.peak = { count: this.active.size, hours: this.now() };
    this.logAction('krise-entstanden', `${tile.crisis} bei Feld ${record.feld} (${cause})`);
  }

  reported(tile: Tile): void {
    const record = this.active.get(tile);
    if (record && record.gemeldetStd === null) record.gemeldetStd = round(this.now());
  }

  discover(tile: Tile, via: DiscoveryVia): void {
    const record = this.active.get(tile);
    if (!record || record.entdecktStd !== null) return;
    record.entdecktStd = round(this.now());
    record.entdecktDurch = via;
    this.logAction('krise-entdeckt', `Feld ${record.feld} durch ${via}`);
  }

  /** Bestehende Krisenfelder, die noch nie auf der Karte sichtbar waren */
  undiscovered(): Tile[] {
    return [...this.active].filter(([, record]) => record.entdecktStd === null).map(([tile]) => tile);
  }

  processingStarted(tile: Tile): void {
    const record = this.active.get(tile);
    if (!record || record.bearbeitungBegonnenStd !== null) return;
    record.bearbeitungBegonnenStd = round(this.now());
    this.logAction('bearbeitung-begonnen', `Feld ${record.feld}`);
  }

  crisisResolved(tile: Tile): void {
    const record = this.active.get(tile);
    if (!record) return;
    record.beendetStd = round(this.now());
    record.beendetDurch = 'bearbeitet';
    this.active.delete(tile);
    this.logAction('krise-geloest', `Feld ${record.feld}`);
  }

  resourcesSpent(kind: ResourceUse, amount: number): void {
    this.spent[kind] += amount;
  }

  resourcesGained(kind: ResourceGain, amount: number): void {
    this.gained[kind] += amount;
    this.logAction('ressourcen-erhalten', `+${amount} (${kind})`);
  }

  resourcesLost(amount: number): void {
    this.lost += amount;
  }

  unitMoved(role: RoleId, number: number, tile: Tile): void {
    this.moves[role]++;
    this.logAction('einheit-bewegt', `${ROLES[role].name} ${number} → Feld (${tile.col}, ${tile.row})`);
  }

  briefingStarted(): void {
    this.briefingStart = { hours: this.now(), realMs: this.realMs };
    this.logAction('besprechung-begonnen', '');
  }

  briefingEnded(reason: BriefingEnd): void {
    if (!this.briefingStart) return;
    const seconds = round((this.realMs - this.briefingStart.realMs) / 1000, 1);
    this.briefings.push({
      beginn: formatGameTime(this.briefingStart.hours),
      beginnStd: round(this.briefingStart.hours),
      dauerSekunden: seconds,
      beendetDurch: reason,
    });
    this.briefingStart = null;
    this.logAction('besprechung-beendet', `nach ${seconds} Sek. durch ${reason}`);
  }

  markerChanged(tile: Tile, type: MarkerType, role: RoleId, added: boolean): void {
    if (added) {
      this.markers.gesetzt++;
      this.markers.nachTyp[type]++;
      this.markers.nachRolle[role]++;
    } else {
      this.markers.entfernt++;
    }
    this.logAction(
      added ? 'markierung-gesetzt' : 'markierung-entfernt',
      `${type} auf Feld (${tile.col}, ${tile.row}) durch ${ROLES[role].name}`
    );
  }

  checklistAdded(role: RoleId, text: string): void {
    this.checklist.angelegt++;
    this.logAction('aufgabe-angelegt', `${ROLES[role].name}: ${text}`);
  }

  checklistToggled(done: boolean, text: string): void {
    if (done) this.checklist.abgehakt++;
    this.logAction(done ? 'aufgabe-erledigt' : 'aufgabe-wieder-offen', text);
  }

  abilityUsed(role: RoleId, details: string): void {
    const hours = this.now();
    this.abilities.push({
      rolle: role,
      faehigkeit: ROLES[role].abilityName,
      spielzeit: formatGameTime(hours),
      spielzeitStd: round(hours),
      details,
    });
    this.logAction('faehigkeit', `${ROLES[role].name}: ${ROLES[role].abilityName} (${details})`);
  }

  eventTriggered(title: string, text: string): void {
    const hours = this.now();
    this.events.push({ spielzeit: formatGameTime(hours), spielzeitStd: round(hours), titel: title, text });
    this.logAction('einschub', `${title}: ${text}`);
  }

  finished(result: GameResult, reason: EndReason): void {
    this.result = result;
    this.endReason = reason;
    this.endHours = this.now();
    this.logAction('spielende', `${result} (${reason})`);
  }

  // ─── Auswerten ────────────────────────────────────────────────

  private currentResources(): number {
    return (
      this.resourcesStart +
      this.gained.nachschub +
      this.gained.verstaerkung -
      this.spent.bewegung -
      this.spent.bearbeitung -
      this.lost
    );
  }

  private briefingSeconds(): number {
    return round(this.briefings.reduce((sum, b) => sum + b.dauerSekunden, 0), 1);
  }

  summary(): StatsSummary {
    const hours = this.endHours ?? this.now();
    return {
      result: this.result,
      reason: this.endReason,
      days: Math.floor(hours / HOURS_PER_DAY),
      hours: Math.floor(hours % HOURS_PER_DAY),
      resourcesSpent: this.spent.bewegung + this.spent.bearbeitung,
      spentMove: this.spent.bewegung,
      spentProcessing: this.spent.bearbeitung,
      resourcesLost: this.lost,
      peakCount: this.peak.count,
      peakPercent: Math.round((this.peak.count / this.totalTiles) * 100),
      peakHours: this.peak.hours,
      created: this.crises.length,
      resolved: this.crises.filter((c) => c.beendetDurch === 'bearbeitet').length,
      briefings: this.briefings.length,
      briefingSeconds: this.briefingSeconds(),
    };
  }

  /** Vollständiges Spielprotokoll für die Auswertung (wird als JSON gespeichert) */
  toJSON(): Record<string, unknown> {
    const summary = this.summary();
    const hours = this.endHours ?? this.now();

    const between = (from: number | null, to: number | null) => (from !== null && to !== null ? to - from : null);
    const times = (pick: (c: CrisisRecord) => number | null) =>
      describe(this.crises.map(pick).filter((v): v is number => v !== null));

    const byCause: Record<CrisisCause, number> = { start: 0, ausbreitung: 0, einschub: 0 };
    for (const c of this.crises) byCause[c.ursache]++;

    const briefingEnds: Record<BriefingEnd, number> = { zustimmung: 0, stabsleitung: 0, zeit: 0, test: 0 };
    for (const b of this.briefings) briefingEnds[b.beendetDurch]++;

    const abilitiesByRole = zeroByRole();
    for (const a of this.abilities) abilitiesByRole[a.rolle]++;

    return {
      meta: {
        spiel: 'Achtung Krise',
        version: 'Iteration 2',
        szenario: this.scenario,
        gestartet: localTimestamp(this.startedAt),
        exportiert: localTimestamp(new Date()),
        rollen: ROLE_ORDER.map((r) => ROLES[r].name),
        felderGesamt: this.totalTiles,
      },
      ergebnis: {
        ergebnis: this.result ?? 'laufend',
        endgrund: this.endReason,
        dauer: {
          tage: summary.days,
          stunden: summary.hours,
          spielstundenGesamt: round(hours),
          text: `${summary.days} Tage, ${summary.hours} Stunden`,
        },
        echtzeitSekunden: round(this.realMs / 1000, 1),
        tageMaximal: CONFIG.maxDays,
      },
      krisenfelder: {
        entstanden: this.crises.length,
        nachUrsache: byCause,
        geloest: summary.resolved,
        ersetzt: this.crises.filter((c) => c.beendetDurch === 'ersetzt').length,
        offenAmEnde: this.active.size,
        hoechststand: {
          anzahl: this.peak.count,
          anteilProzent: summary.peakPercent,
          zeitpunkt: formatGameTime(this.peak.hours),
          zeitpunktStd: round(this.peak.hours),
        },
      },
      ressourcen: {
        start: this.resourcesStart,
        erhalten: { ...this.gained, gesamt: this.gained.nachschub + this.gained.verstaerkung },
        verbraucht: { ...this.spent, gesamt: summary.resourcesSpent },
        verlorenDurchEinschuebe: this.lost,
        amEnde: this.currentResources(),
      },
      besprechungen: {
        anzahl: this.briefings.length,
        gesamtdauerSekunden: summary.briefingSeconds,
        durchschnittSekunden: this.briefings.length > 0 ? round(summary.briefingSeconds / this.briefings.length, 1) : null,
        beendetDurch: briefingEnds,
        liste: this.briefings,
      },
      markierungen: this.markers,
      checkliste: this.checklist,
      faehigkeiten: {
        anzahl: this.abilities.length,
        nachRolle: abilitiesByRole,
        liste: this.abilities,
      },
      einheiten: {
        bewegungenNachRolle: this.moves,
        bewegungenGesamt: this.moves.stabsleitung + this.moves.buma + this.moves.einsatzleitung,
      },
      einschuebe: {
        anzahl: this.events.length,
        liste: this.events,
      },
      reaktionszeiten: {
        hinweis:
          'Alle Werte in Spielstunden. Gemeldet = erste Meldung zum Feld, ' +
          'entdeckt = erstmals auf der Karte sichtbar (Lagebild oder Sicht einer Einheit), ' +
          'Bearbeitungsbeginn = Ressource für die Bearbeitung bezahlt.',
        entstehungBisErsteMeldung: times((c) => between(c.entstandenStd, c.gemeldetStd)),
        entstehungBisEntdeckung: times((c) => between(c.entstandenStd, c.entdecktStd)),
        entdeckungBisBearbeitungsbeginn: times((c) => between(c.entdecktStd, c.bearbeitungBegonnenStd)),
        entstehungBisBearbeitungsbeginn: times((c) => between(c.entstandenStd, c.bearbeitungBegonnenStd)),
        entstehungBisLoesung: times((c) => (c.beendetDurch === 'bearbeitet' ? between(c.entstandenStd, c.beendetStd) : null)),
        entdecktDurchLagebild: this.crises.filter((c) => c.entdecktDurch === 'lagebild').length,
        entdecktDurchEinheit: this.crises.filter((c) => c.entdecktDurch === 'einheit').length,
        nieEntdeckt: this.crises.filter((c) => c.entdecktStd === null).length,
        nieGemeldet: this.crises.filter((c) => c.gemeldetStd === null).length,
      },
      krisen: this.crises,
      protokoll: this.log,
      konfiguration: CONFIG,
    };
  }
}