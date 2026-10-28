import { CONFIG } from '../config';
import { generateMap } from './MapGenerator';
import { clearCrisis, crisisCount, spreadFrom, startInitialCrisis, startRandomCrisis } from './CrisisSystem';
import { GameStats, type BriefingEnd, type EndReason } from './GameStats';
import type { HexGrid } from './HexGrid';
import { CRISIS_NAMES, citizenReport, leitstelleReport, situationReport, type InfoDraft } from './InfoSystem';
import { ROLES, ROLE_ORDER } from './roles';
import { HOURS_PER_DAY, formatGameTime } from './time';
import type {
  ChecklistItem, CrisisType, GameResult, InfoMessage, Marker, MarkerType, Phase, RoleId, Scenario, Tile, Unit,
} from './types';

// Die Zeitformatierung liegt jetzt in time.ts. Sie wird hier weiter exportiert, damit bestehende Imports funktionieren
export { formatClock, formatGameTime } from './time';

/** null = Aktion erfolgreich, Text = Grund, warum die Aktion nicht möglich ist */
export type ActionError = string | null;

/** Warum ein Feld gerade bearbeitet wird oder nicht */
export type ProcessingStatus =
  | 'keine-krise'
  | 'keine-einheiten'
  | 'einheit-ausgefallen'
  | 'fehlende-rolle'
  | 'keine-ressourcen'
  | 'laeuft';

type EventKind = 'notruf' | 'material' | 'ausfall';

/** Eine Meldung, die zu einem späteren Zeitpunkt eingeht */
interface ScheduledReport {
  at: number;
  kind: 'buerger' | 'leitstelle';
  tile: Tile;
}

function randomBetween([min, max]: [number, number]): number {
  return min + Math.random() * (max - min);
}

/**
 * Steuert den Spielablauf in Echtzeit: Spieluhr, Besprechungen (Pause), Ausbreitung,
 * verzögerte Sicht, Einheiten, Ressourcen, Fähigkeiten, Meldungen, Einschübe,
 * Sieg und Niederlage. Enthält bewusst keinen Phaser-Code.
 */
export class GameSession {
  readonly grid: HexGrid;
  readonly scenario: Scenario;
  readonly units: Unit[] = [];
  /** Kennzahlen für Auswertung und Spielprotokoll */
  readonly stats: GameStats;

  /** Vergangene Spielstunden seit Spielbeginn (0 = Tag 1, 00:00 Uhr) */
  hours = 0;
  day = 1;
  phase: Phase = 'arbeit';
  /** Restzeit der laufenden Besprechung in echten Millisekunden */
  briefingLeftMs = 0;
  result: GameResult | null = null;

  /** Regel: Allen Spielenden steht ein gemeinsamer Ressourcenpool zur Verfügung */
  resources: number;
  /** Was heute um 0:00 Uhr passiert ist (für Hinweise in der Oberfläche) */
  resuppliedToday = 0;
  unlockedToday = 0;

  /** Alle Meldungen. Jede Meldung ist nur für eine Rolle sichtbar */
  readonly messages: InfoMessage[] = [];
  private nextMessageId = 1;
  private scheduledReports: ScheduledReport[] = [];
  private nextSituationReportAt = 0;

  /** Zählt die Einschübe, damit die Oberfläche neue erkennen kann */
  eventCount = 0;
  lastEventRole: RoleId | null = null;
  /** Spielstunde, zu der heute ein Einschub eintritt (null = heute keiner) */
  private eventAtHour: number | null = null;
  /** Spielstunde der letzten Besprechung */
  private lastBriefingAt = -Infinity;

  /** Lagebild: Stand der Krisen zum Zeitpunkt des letzten Lagebilds */
  private snapshot = new Map<Tile, CrisisType>();
  /** Spielstunde des letzten Lagebilds (null = noch keins) */
  lastSnapshotAt: number | null = null;
  /** Zählt die Lagebilder, damit die Oberfläche neue erkennen kann */
  snapshotCount = 0;
  private nextSnapshotHour = 0;

  /** Bearbeitungsfortschritt je Krisenfeld (0 bis 1) */
  private progress = new Map<Tile, number>();
  /** Ausbreitungsfortschritt je Krisenfeld (0 bis 1) */
  private spreadProgress = new Map<Tile, number>();
  /** Felder, deren Bearbeitung bereits bezahlt wurde */
  private paid = new Set<Tile>();
  /** Rollen, die dem Ende der Besprechung zugestimmt haben */
  private agreed = new Set<RoleId>();
  /** Ab welcher Spielstunde die Fähigkeit einer Rolle wieder bereit ist */
  private abilityReadyAt = new Map<RoleId, number>();
  /** Zusätzlicher Anteil bis zur Niederlage durch "Bevölkerung informieren" */
  private thresholdBonus = 0;
  private listeners: Array<() => void> = [];
  /** Lagebildkarte: höchstens eine Markierung pro Feld, bleibt erhalten */
  private markers = new Map<Tile, Marker>();
  /** Gemeinsame Checkliste aller Rollen */
  readonly checklist: ChecklistItem[] = [];
  private nextChecklistId = 1;

  constructor(scenario: Scenario) {
    this.scenario = scenario;
    this.grid = generateMap(CONFIG.map.cols, CONFIG.map.rows);
    // Regel: Das Spiel beginnt mit der doppelten Anzahl an Gemeinschafts-Ressourcen wie Spieler
    this.resources = CONFIG.resources.startPerPlayer * ROLE_ORDER.length;
    this.stats = new GameStats(scenario, this.grid.all().length, this.resources, () => this.hours);

    const startTile = startInitialCrisis(this.grid, scenario);
    if (startTile) this.stats.crisisCreated(startTile, 'start');
    this.createUnits();

    // Verzögerte Sicht: erstes Lagebild sofort oder nach einem Intervall
    this.nextSnapshotHour = CONFIG.vision.snapshotEveryHours;
    if (CONFIG.vision.snapshotAtStart) this.takeSnapshot(0);
    this.nextSituationReportAt = CONFIG.info.situationReportOffsetHours;

    // Regel: Alle Spielenden erhalten zu Beginn unterschiedliche, rollenabhängige Informationen
    if (startTile) {
      this.addMessages([
        situationReport(this.grid, [startTile], 'Spielbeginn'),
        citizenReport(this.grid, startTile),
        leitstelleReport(startTile),
      ]);
      this.stats.reported(startTile);
    }

    this.planEvent();
    if (CONFIG.briefing.startWithBriefing) this.beginBriefing();
  }

  /** Regel: Allen Spielenden stehen drei Einheiten zur Verfügung (nach und nach freigeschaltet) */
  private createUnits(): void {
    const unlock = CONFIG.units.unlockHours;
    for (const role of ROLE_ORDER) {
      for (let number = 1; number <= CONFIG.units.perRole; number++) {
        this.units.push({
          id: `${role}-${number}`,
          role,
          number,
          tile: null,
          availableAt: unlock[Math.min(number - 1, unlock.length - 1)] ?? 0,
          coordinated: false,
          coordinatedUntil: 0,
          disabled: false,
          disabledUntil: 0,
        });
      }
    }
  }

  /** Meldet einen Zuhörer an. Gibt eine Funktion zum Abmelden zurück */
  onChange(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  // ─── Zeit ─────────────────────────────────────────────────────

  /** Wird jeden Frame mit der vergangenen echten Zeit aufgerufen */
  update(deltaMs: number): void {
    if (this.phase === 'ende') return;
    this.stats.addRealTime(deltaMs);

    if (this.phase === 'besprechung') {
      // Spielzeit steht still, nur der Besprechungs-Timer läuft
      this.briefingLeftMs -= deltaMs;
      if (this.briefingLeftMs <= 0) this.finishBriefing('zeit');
      return;
    }
    this.advance(deltaMs / 1000 / CONFIG.time.secondsPerHour);
  }

  /** Taste N (Test): Besprechung beenden bzw. Spielzeit vorspulen */
  skipForward(): void {
    if (this.phase === 'besprechung') this.finishBriefing('test');
    else if (this.phase === 'arbeit') this.advance(CONFIG.time.testSkipHours);
  }

  private dayStartHour(day: number): number {
    return (day - 1) * HOURS_PER_DAY;
  }

  /** Lässt die Spielzeit in kleinen Schritten laufen, damit nichts übersprungen wird */
  private advance(hours: number): void {
    let remaining = hours;
    while (remaining > 1e-9 && this.phase === 'arbeit') {
      const nextDay = this.dayStartHour(this.day + 1);
      const step = Math.min(remaining, 0.25, nextDay - this.hours);
      this.tick(step);
      remaining -= step;

      if (this.phase === 'arbeit' && this.hours >= nextDay - 1e-9) {
        this.hours = nextDay;
        this.startNewDay();
      }
    }
  }

  private tick(dh: number): void {
    const before = this.hours;
    this.hours += dh;

    this.processCrises(dh);
    if (this.phase !== 'arbeit') return;

    this.advanceSpread(dh);
    if (this.phase !== 'arbeit') return;

    this.expireEffects(before);

    // Regel: Es können Einschübe auftreten
    if (this.eventAtHour !== null && this.hours >= this.eventAtHour) {
      this.eventAtHour = null;
      this.triggerEvent();
    }
    if (this.phase !== 'arbeit') return;

    this.checkDiscoveries();
    this.updateIntel();
  }

  /** Koordination, Ausfälle und Abklingzeiten laufen ab */
  private expireEffects(before: number): void {
    let changed = false;
    for (const unit of this.units) {
      if (unit.coordinated && this.hours >= unit.coordinatedUntil) {
        unit.coordinated = false;
        changed = true;
      }
      if (unit.disabled && this.hours >= unit.disabledUntil) {
        unit.disabled = false;
        changed = true;
      }
    }
    for (const readyAt of this.abilityReadyAt.values()) {
      if (readyAt > before && readyAt <= this.hours) changed = true;
    }
    if (changed) this.emit();
  }

  /** Tageswechsel um 0:00 Uhr: Spielende, Nachschub, neue Einheiten, Einschub planen */
  private startNewDay(): void {
    // Regel: Das Spiel ist gewonnen, wenn der vorgegebene Tag erreicht wurde
    if (this.day >= CONFIG.maxDays) {
      const lost = this.isLost();
      this.finish(lost ? 'verloren' : 'gewonnen', lost ? 'krisenschwelle' : 'zeitlimit');
      return;
    }

    this.day++;
    this.stats.logAction('neuer-tag', `Tag ${this.day}`);

    this.resuppliedToday = 0;
    if (this.day % CONFIG.resources.resupplyEveryDays === 0) {
      this.resources += CONFIG.resources.resupplyAmount;
      this.resuppliedToday = CONFIG.resources.resupplyAmount;
      this.stats.resourcesGained('nachschub', CONFIG.resources.resupplyAmount);
    }

    this.unlockedToday = this.units.filter((u) => Math.abs(u.availableAt - this.hours) < 1e-6).length;

    this.planEvent();
    this.emit();
  }

  /** Würfelt aus, ob und wann heute ein Einschub kommt */
  private planEvent(): void {
    this.eventAtHour = null;
    if (Math.random() >= CONFIG.events.chancePerDay) return;
    const { earliest, latest } = CONFIG.events;
    const share = earliest + Math.random() * (latest - earliest);
    this.eventAtHour = this.dayStartHour(this.day) + HOURS_PER_DAY * share;
  }

  private finish(result: GameResult, reason: EndReason): void {
    if (this.phase === 'ende') return;
    this.result = result;
    this.phase = 'ende';
    this.stats.finished(result, reason);
    this.emit();
  }

  /** An welchem Tag kommt der nächste Nachschub? */
  nextResupplyDay(): number {
    const every = CONFIG.resources.resupplyEveryDays;
    return Math.floor(this.day / every) * every + every;
  }

  // ─── Besprechung ──────────────────────────────────────────────

  nextBriefingAt(): number {
    return this.lastBriefingAt + CONFIG.briefing.cooldownHours;
  }

  canStartBriefing(): ActionError {
    if (this.phase === 'besprechung') return 'Es läuft bereits eine Besprechung.';
    if (this.phase !== 'arbeit') return 'Das Spiel ist beendet.';
    if (this.hours < this.nextBriefingAt()) {
      return `Die nächste Besprechung ist erst ab ${formatGameTime(this.nextBriefingAt())} möglich.`;
    }
    return null;
  }

  /** Regel: Eine Besprechung hält die Zeit an, höchstens einmal pro 24 Spielstunden */
  startBriefing(): ActionError {
    const error = this.canStartBriefing();
    if (error) return error;
    this.beginBriefing();
    return null;
  }

  private beginBriefing(): void {
    this.phase = 'besprechung';
    this.briefingLeftMs = CONFIG.briefing.seconds * 1000;
    this.lastBriefingAt = this.hours;
    this.agreed.clear();
    this.stats.briefingStarted();
    this.emit();
  }

  private finishBriefing(reason: BriefingEnd): void {
    if (this.phase !== 'besprechung') return;
    this.phase = 'arbeit';
    this.briefingLeftMs = 0;
    this.agreed.clear();
    this.stats.briefingEnded(reason);
    this.emit();
  }

  /** Regel: Die Besprechung endet, wenn alle Spielenden zustimmen */
  toggleAgreement(role: RoleId): void {
    if (this.phase !== 'besprechung') return;

    if (this.agreed.has(role)) this.agreed.delete(role);
    else this.agreed.add(role);

    if (this.agreed.size === ROLE_ORDER.length) this.finishBriefing('zustimmung');
    else this.emit();
  }

  hasAgreed(role: RoleId): boolean {
    return this.agreed.has(role);
  }

  agreementCount(): number {
    return this.agreed.size;
  }

  /** Regel: Die Stabsleitung kann die Besprechung beenden */
  endBriefing(role: RoleId): ActionError {
    if (role !== 'stabsleitung') return 'Nur die Stabsleitung kann die Besprechung beenden.';
    this.finishBriefing('stabsleitung');
    return null;
  }

  // ─── Sicht ────────────────────────────────────────────────────

  /** Sieht eine (nicht ausgefallene) Einheit dieses Feld gerade? */
  isLive(tile: Tile): boolean {
    const radius = CONFIG.vision.unitSightRadius;
    for (const unit of this.units) {
      if (!unit.tile || unit.disabled) continue;
      if (unit.tile === tile) return true;
      if (radius >= 1 && this.grid.neighbors(unit.tile).includes(tile)) return true;
    }
    return false;
  }

  /**
   * Welche Krise sehen die Spielenden auf diesem Feld?
   * Felder in Sichtweite von Einheiten sind aktuell, alle anderen zeigen das letzte Lagebild.
   * Am Spielende wird die tatsächliche Lage aufgedeckt.
   */
  visibleCrisis(tile: Tile): CrisisType | null {
    if (this.phase === 'ende' || this.isLive(tile)) return tile.crisis;
    return this.snapshot.get(tile) ?? null;
  }

  visibleCrisisCount(): number {
    return this.grid.all().filter((t) => this.visibleCrisis(t) !== null).length;
  }

  /** Statistik: Krisen, die eine Einheit gerade erstmals sieht, gelten als entdeckt */
  private checkDiscoveries(): void {
    for (const tile of this.stats.undiscovered()) {
      if (this.isLive(tile)) this.stats.discover(tile, 'einheit');
    }
  }

  // ─── Lagebild und Meldungen ───────────────────────────────────

  nextSnapshotAt(): number {
    return this.nextSnapshotHour;
  }

  private takeSnapshot(at: number): void {
    this.snapshot.clear();
    for (const tile of this.grid.all()) {
      if (tile.crisis) this.snapshot.set(tile, tile.crisis);
    }
    this.lastSnapshotAt = at;
    this.nextSnapshotHour = at + CONFIG.vision.snapshotEveryHours;
    this.snapshotCount++;

    for (const tile of this.snapshot.keys()) this.stats.discover(tile, 'lagebild');
    this.stats.logAction('lagebild', `${this.snapshot.size} Krisenfelder sichtbar`);
  }

  /** Krisenfelder, die das aktuelle Lagebild noch nicht (so) zeigt */
  private hiddenCrises(): Tile[] {
    return this.grid.all().filter((t) => t.crisis !== null && this.snapshot.get(t) !== t.crisis);
  }

  /** Neue Krisenfelder lösen (mit etwas Verzögerung) Meldungen aus */
  private onNewCrises(tiles: Tile[]): void {
    for (const tile of tiles) {
      if (Math.random() < CONFIG.info.citizenChance) {
        this.scheduledReports.push({
          at: this.hours + randomBetween(CONFIG.info.citizenDelayHours),
          kind: 'buerger',
          tile,
        });
      }
      if (Math.random() < CONFIG.info.leitstelleChance) {
        this.scheduledReports.push({
          at: this.hours + randomBetween(CONFIG.info.leitstelleDelayHours),
          kind: 'leitstelle',
          tile,
        });
      }
    }
  }

  /**
   * Regel: Spieler erhalten während des Spiels zusätzliche Informationen zur Lage.
   * Erstellt fällige Lagebilder, Lagemeldungen und verzögerte Meldungen.
   */
  private updateIntel(): void {
    let changed = false;

    if (this.hours >= this.nextSnapshotHour - 1e-9) {
      this.takeSnapshot(this.nextSnapshotHour);
      changed = true;
    }

    if (this.hours >= this.nextSituationReportAt - 1e-9) {
      const since =
        this.lastSnapshotAt === null ? 'Spielbeginn' : `dem Lagebild von ${formatGameTime(this.lastSnapshotAt)}`;
      this.addMessages([situationReport(this.grid, this.hiddenCrises(), since)]);
      this.nextSituationReportAt += CONFIG.vision.snapshotEveryHours;
      changed = true;
    }

    const due = this.scheduledReports.filter((r) => r.at <= this.hours);
    if (due.length > 0) {
      this.scheduledReports = this.scheduledReports.filter((r) => r.at > this.hours);
      for (const report of due) {
        const tile = report.tile;
        // Überholte Meldungen verwerfen: Krise vorbei oder bereits sichtbar
        if (!tile.crisis || this.visibleCrisis(tile) === tile.crisis) continue;
        this.addMessages([report.kind === 'buerger' ? citizenReport(this.grid, tile) : leitstelleReport(tile)]);
        this.stats.reported(tile);
        changed = true;
      }
    }

    if (changed) this.emit();
  }

  private addMessages(drafts: InfoDraft[]): void {
    for (const draft of drafts) {
      this.messages.push({ ...draft, id: this.nextMessageId++, hours: this.hours });
    }
  }

  /** Meldungen einer Rolle, neueste zuerst */
  messagesFor(role: RoleId): InfoMessage[] {
    return this.messages.filter((m) => m.role === role).reverse();
  }

  // ─── Einschübe ────────────────────────────────────────────────

  /** Regel: Einschübe lösen eine neue Krise aus */
  private triggerEvent(): void {
    const order: CrisisType[] =
      Math.random() < 0.5 ? ['waldbrand', 'ueberschwemmung'] : ['ueberschwemmung', 'waldbrand'];
    let tile: Tile | undefined;
    for (const crisis of order) {
      tile = startRandomCrisis(this.grid, crisis);
      if (tile) break;
    }
    if (tile) {
      this.stats.crisisCreated(tile, 'einschub');
      this.stats.reported(tile);
    }
    const where = tile
      ? `Neue Krise: ${CRISIS_NAMES[tile.crisis!]} bei Feld (${tile.col}, ${tile.row}).`
      : 'Es konnte keine neue Krise entstehen.';

    const deployed = this.units.filter((u) => u.tile && !u.disabled);
    const kinds: EventKind[] = ['notruf', 'material'];
    if (deployed.length > 0) kinds.push('ausfall');
    const kind = kinds[Math.floor(Math.random() * kinds.length)];

    let draft: InfoDraft;
    if (kind === 'material') {
      const loss = Math.min(this.resources, CONFIG.events.resourceLoss);
      this.resources -= loss;
      this.stats.resourcesLost(loss);
      draft = {
        role: 'stabsleitung',
        source: 'einschub',
        title: 'Einschub: Materiallager beschädigt',
        text: `Es gehen ${loss} Gemeinschafts-Ressourcen verloren. ${where}`,
        tile: tile ?? null,
      };
    } else if (kind === 'ausfall') {
      const unit = deployed[Math.floor(Math.random() * deployed.length)];
      unit.disabled = true;
      unit.disabledUntil = this.hours + CONFIG.events.outageHours;
      unit.coordinated = false;
      draft = {
        role: 'einsatzleitung',
        source: 'einschub',
        title: 'Einschub: Einheit fällt aus',
        text: `${ROLES[unit.role].name} ${unit.number} ist für ${CONFIG.events.outageHours} Std. nicht einsatzfähig. ${where}`,
        tile: tile ?? null,
      };
    } else {
      draft = {
        role: 'buma',
        source: 'einschub',
        title: 'Einschub: Notruf aus der Bevölkerung',
        text: where,
        tile: tile ?? null,
      };
    }

    this.addMessages([draft]);
    this.stats.eventTriggered(draft.title, draft.text);
    this.eventCount++;
    this.lastEventRole = draft.role;

    if (this.isLost()) this.finish('verloren', 'krisenschwelle');
    else this.emit();
  }

  // ─── Einheiten ────────────────────────────────────────────────

  unitsOf(role: RoleId): Unit[] {
    return this.units.filter((u) => u.role === role);
  }

  unitsOn(tile: Tile): Unit[] {
    return this.units.filter((u) => u.tile === tile);
  }

  /** Einheiten auf einem Feld, die nicht ausgefallen sind */
  activeUnitsOn(tile: Tile): Unit[] {
    return this.unitsOn(tile).filter((u) => !u.disabled);
  }

  /** Ist die Einheit bereits freigeschaltet? */
  isUnitAvailable(unit: Unit): boolean {
    return this.hours >= unit.availableAt - 1e-6;
  }

  /**
   * Regel: Einheiten können sich über die gesamte Karte bewegen.
   * Regel: Das Bewegen von Einheiten kostet eine Gemeinschafts-Ressource.
   */
  moveUnit(unit: Unit, actingRole: RoleId, target: Tile): ActionError {
    if (this.phase !== 'arbeit') return 'Einheiten können erst nach der Besprechung bewegt werden.';
    if (unit.role !== actingRole) return 'Du kannst nur Einheiten deiner eigenen Rolle bewegen.';
    if (!this.isUnitAvailable(unit)) return `Diese Einheit ist erst ab ${formatGameTime(unit.availableAt)} verfügbar.`;
    if (unit.disabled) return 'Diese Einheit ist ausgefallen.';
    if (unit.tile === target) return 'Die Einheit steht bereits auf diesem Feld.';

    const cost = CONFIG.resources.moveCost;
    if (this.resources < cost) return `Nicht genug Ressourcen: Bewegen kostet ${cost}.`;

    this.resources -= cost;
    unit.tile = target;
    this.stats.resourcesSpent('bewegung', cost);
    this.stats.unitMoved(unit.role, unit.number, target);
    this.emit();
    return null;
  }

  // ─── Bearbeitung ──────────────────────────────────────────────

  /** Regel: Bestimmte Krisenfelder benötigen Einheiten von mehreren Rollen */
  requiredRoles(tile: Tile): number {
    return CONFIG.multiRole.tileTypes.includes(tile.type) ? CONFIG.multiRole.requiredRoles : 1;
  }

  requirementMet(tile: Tile): boolean {
    const roles = new Set(this.activeUnitsOn(tile).map((u) => u.role));
    return roles.size >= this.requiredRoles(tile);
  }

  progressOf(tile: Tile): number {
    return this.progress.get(tile) ?? 0;
  }

  processingStatus(tile: Tile): ProcessingStatus {
    if (!tile.crisis) return 'keine-krise';
    const units = this.unitsOn(tile);
    if (units.length === 0) return 'keine-einheiten';
    if (units.every((u) => u.disabled)) return 'einheit-ausgefallen';
    if (!this.requirementMet(tile)) return 'fehlende-rolle';
    if (!this.paid.has(tile) && this.resources < CONFIG.resources.processingCost) return 'keine-ressourcen';
    return 'laeuft';
  }

  /**
   * Regel: Einheiten verbrauchen eine Gemeinschafts-Ressource zur Bearbeitung (einmalig beim Start).
   * Regel: Wurde ein Krisenfeld bearbeitet, wechselt der Zustand zu "Normal".
   */
  private processCrises(dh: number): void {
    const occupiedTiles = new Set(this.units.filter((u) => u.tile).map((u) => u.tile!));
    let changed = false;
    let resolvedAny = false;

    for (const tile of occupiedTiles) {
      if (this.processingStatus(tile) !== 'laeuft') continue;

      if (!this.paid.has(tile)) {
        this.resources -= CONFIG.resources.processingCost;
        this.paid.add(tile);
        this.stats.resourcesSpent('bearbeitung', CONFIG.resources.processingCost);
        this.stats.processingStarted(tile);
        changed = true;
      }

      const coordinated = this.activeUnitsOn(tile).some((u) => u.coordinated);
      const speed = coordinated ? CONFIG.units.coordinationSpeed : 1;
      const value = this.progressOf(tile) + (dh * speed) / CONFIG.units.processingHours;

      if (value >= 1) {
        this.stats.crisisResolved(tile);
        clearCrisis(tile);
        this.progress.delete(tile);
        this.paid.delete(tile);
        this.spreadProgress.delete(tile);
        changed = true;
        resolvedAny = true;
      } else {
        this.progress.set(tile, value);
      }
    }

    if (resolvedAny && crisisCount(this.grid) === 0) this.finish('gewonnen', 'alle-krisen-geloest');
    else if (changed) this.emit();
  }

  // ─── Ausbreitung ──────────────────────────────────────────────

  /** Ausbreitungsfortschritt eines Krisenfeldes (0 bis 1) */
  spreadProgressOf(tile: Tile): number {
    return tile.crisis ? this.spreadProgress.get(tile) ?? 0 : 0;
  }

  /** Spielstunden bis zur nächsten Ausbreitung dieses Feldes */
  hoursUntilSpread(tile: Tile): number {
    return (1 - this.spreadProgressOf(tile)) * CONFIG.spread.hoursPerSpread;
  }

  /** Regel: Die Krise breitet sich mit der Zeit aus (jedes Feld nach eigenem Fortschritt) */
  private advanceSpread(dh: number): void {
    const step = dh / CONFIG.spread.hoursPerSpread;
    const ready: Tile[] = [];

    for (const tile of this.grid.all()) {
      if (!tile.crisis) {
        this.spreadProgress.delete(tile);
        continue;
      }
      const value = (this.spreadProgress.get(tile) ?? 0) + step;
      if (value >= 1) {
        ready.push(tile);
        this.spreadProgress.set(tile, value - 1);
      } else {
        this.spreadProgress.set(tile, value);
      }
    }

    if (ready.length === 0) return;

    // Neu betroffene Felder beginnen bei 0 % und lösen später Meldungen aus
    const newTiles = spreadFrom(this.grid, ready);
    for (const tile of newTiles) {
      this.spreadProgress.set(tile, 0);
      this.stats.crisisCreated(tile, 'ausbreitung');
    }
    this.onNewCrises(newTiles);

    if (this.isLost()) this.finish('verloren', 'krisenschwelle');
    else this.emit();
  }

  // ─── Fähigkeiten ──────────────────────────────────────────────

  /** Verbleibende Abklingzeit in Spielstunden (0 = bereit) */
  abilityCooldownLeft(role: RoleId): number {
    return Math.max(0, (this.abilityReadyAt.get(role) ?? 0) - this.hours);
  }

  canUseAbility(role: RoleId): ActionError {
    if (!ROLES[role].abilityReady) return 'Diese Fähigkeit wird in einer späteren Etappe freigeschaltet.';
    if (this.phase !== 'arbeit') return 'Fähigkeiten können erst nach der Besprechung eingesetzt werden.';
    const left = this.abilityCooldownLeft(role);
    if (left > 0) return `Die Fähigkeit lädt noch ${Math.ceil(left)} Std.`;
    return null;
  }

  private markAbilityUsed(role: RoleId): void {
    this.abilityReadyAt.set(role, this.hours + CONFIG.abilities.cooldownHours);
  }

  /** Stabsleitung "Verstärkung anfordern": Informationen gegen Gemeinschafts-Ressourcen tauschen */
  exchangeInfo(messageId: number, role: RoleId): ActionError {
    if (role !== 'stabsleitung') return 'Nur die Stabsleitung kann Meldungen eintauschen.';
    const error = this.canUseAbility('stabsleitung');
    if (error) return error;

    const index = this.messages.findIndex((m) => m.id === messageId && m.role === 'stabsleitung');
    if (index === -1) return 'Meldung nicht gefunden.';

    const [message] = this.messages.splice(index, 1);
    this.markAbilityUsed('stabsleitung');
    this.resources += CONFIG.abilities.reinforcementAmount;
    this.stats.abilityUsed('stabsleitung', `Meldung „${message.title}" getauscht`);
    this.stats.resourcesGained('verstaerkung', CONFIG.abilities.reinforcementAmount);
    this.emit();
    return null;
  }

  /** BuMa: Es werden mehr Krisenfelder für eine Niederlage benötigt */
  informPopulation(): ActionError {
    const error = this.canUseAbility('buma');
    if (error) return error;

    this.markAbilityUsed('buma');
    this.thresholdBonus += CONFIG.abilities.informThresholdBonus;
    this.stats.abilityUsed('buma', `Niederlage ab ${Math.round(this.lossThreshold() * 100)} %`);
    this.emit();
    return null;
  }

  /** Einsatzleitung: Einheiten auf einem Feld arbeiten eine Zeit lang schneller */
  coordinate(tile: Tile): ActionError {
    const error = this.canUseAbility('einsatzleitung');
    if (error) return error;

    const units = this.activeUnitsOn(tile);
    if (units.length === 0) return 'Auf diesem Feld stehen keine einsatzfähigen Einheiten.';
    if (units.every((u) => u.coordinated)) return 'Diese Einheiten sind bereits koordiniert.';

    this.markAbilityUsed('einsatzleitung');
    for (const unit of units) {
      unit.coordinated = true;
      unit.coordinatedUntil = this.hours + CONFIG.units.coordinationHours;
    }
    this.stats.abilityUsed('einsatzleitung', `Feld (${tile.col}, ${tile.row}), ${units.length} Einheiten`);
    this.emit();
    return null;
  }

  // ─── Lagebildkarte und Checkliste ─────────────────────────────

  markerOn(tile: Tile): Marker | null {
    return this.markers.get(tile) ?? null;
  }

  /** Markieren nur in der Besprechung. Gleiche Markierung erneut = entfernen */
  toggleMarker(tile: Tile, type: MarkerType, role: RoleId): ActionError {
    if (this.phase !== 'besprechung') return 'Markierungen können nur in der Besprechung gesetzt werden.';

    if (this.markers.get(tile)?.type === type) {
      this.markers.delete(tile);
      this.stats.markerChanged(tile, type, role, false);
    } else {
      this.markers.set(tile, { type, role });
      this.stats.markerChanged(tile, type, role, true);
    }
    this.emit();
    return null;
  }

  addChecklistItem(text: string, role: RoleId): ActionError {
    if (this.phase !== 'besprechung') return 'Aufgaben können nur in der Besprechung angelegt werden.';

    const maxLength = 60;
    const cleaned = text.trim().slice(0, maxLength);
    if (cleaned.length === 0) return 'Die Aufgabe darf nicht leer sein.';

    this.checklist.push({ id: this.nextChecklistId++, text: cleaned, done: false, role });
    this.stats.checklistAdded(role, cleaned);
    this.emit();
    return null;
  }

  /** Abhaken ist jederzeit möglich */
  toggleChecklistItem(id: number): ActionError {
    if (this.phase === 'ende') return 'Das Spiel ist beendet.';

    const item = this.checklist.find((i) => i.id === id);
    if (!item) return 'Aufgabe nicht gefunden.';

    item.done = !item.done;
    this.stats.checklistToggled(item.done, item.text);
    this.emit();
    return null;
  }

  removeChecklistItem(id: number): ActionError {
    if (this.phase !== 'besprechung') return 'Aufgaben können nur in der Besprechung gelöscht werden.';

    const index = this.checklist.findIndex((i) => i.id === id);
    if (index === -1) return 'Aufgabe nicht gefunden.';

    this.checklist.splice(index, 1);
    this.emit();
    return null;
  }

  // ─── Sieg/Niederlage ──────────────────────────────────────────

  lossThreshold(): number {
    return CONFIG.lossThreshold + this.thresholdBonus;
  }

  crisisRatio(): number {
    return crisisCount(this.grid) / this.grid.all().length;
  }

  private isLost(): boolean {
    return this.crisisRatio() >= this.lossThreshold();
  }
}