import { CONFIG } from '../config';
import { generateMap } from './MapGenerator';
import { clearCrisis, crisisCount, spreadCrises, startInitialCrisis, startRandomCrisis } from './CrisisSystem';
import type { HexGrid } from './HexGrid';
import { CRISIS_NAMES, citizenReports, situationReport, unitReports, type InfoDraft } from './InfoSystem';
import { ROLES, ROLE_ORDER } from './roles';
import type {
  ChecklistItem, CrisisType, GameResult, InfoMessage, Marker, MarkerType, Phase, RoleId, Scenario, Tile, Unit,
} from './types';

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

/**
 * Steuert den Spielablauf: Tage, Phasen, Timer, Einheiten, Ressourcen, Fähigkeiten,
 * Informationen, Einschübe, Sieg und Niederlage. Enthält bewusst keinen Phaser-Code.
 */
export class GameSession {
  readonly grid: HexGrid;
  readonly scenario: Scenario;
  readonly units: Unit[] = [];

  day = 1;
  phase: Phase = 'besprechung';
  timeLeftMs = 0;
  result: GameResult | null = null;

  /** Regel: Allen Spielenden steht ein gemeinsamer Ressourcenpool zur Verfügung */
  resources: number;
  /** Menge des Nachschubs, der heute eingetroffen ist (0 = keiner) */
  resuppliedToday = 0;

  /** Alle Meldungen. Jede Meldung ist nur für eine Rolle sichtbar */
  readonly messages: InfoMessage[] = [];
  private nextMessageId = 1;
  /** Zählt die Einschübe, damit die Oberfläche neue erkennen kann */
  eventCount = 0;
  lastEventRole: RoleId | null = null;
  /** Restzeit der Arbeitsphase, bei der ein Einschub eintritt (null = heute keiner) */
  private eventAtMs: number | null = null;

  /** Lagebild: Krisen, die am Ende der letzten Arbeitsphase bekannt waren */
  private knownCrises = new Map<Tile, CrisisType>();
  /** Bearbeitungsfortschritt je Krisenfeld (0 bis 1) */
  private progress = new Map<Tile, number>();
  /** Felder, deren Bearbeitung bereits bezahlt wurde */
  private paid = new Set<Tile>();
  /** Rollen, die dem Ende der Besprechung zugestimmt haben */
  private agreed = new Set<RoleId>();
  /** Wie oft jede Rolle ihre Fähigkeit in dieser Arbeitsphase genutzt hat */
  private abilityUses = new Map<RoleId, number>();
  /** Zusätzlicher Anteil bis zur Niederlage durch "Bevölkerung informieren" */
  private thresholdBonus = 0;
  private listeners: Array<() => void> = [];
  /** Lagebildkarte: höchstens eine Markierung pro Feld, bleibt über die Tage erhalten */
  private markers = new Map<Tile, Marker>();
  /** Gemeinsame Checkliste aller Rollen */
  readonly checklist: ChecklistItem[] = [];
  private nextChecklistId = 1;

  constructor(scenario: Scenario) {
    this.scenario = scenario;
    this.grid = generateMap(CONFIG.map.cols, CONFIG.map.rows);
    // Regel: Das Spiel beginnt mit der doppelten Anzahl an Gemeinschafts-Ressourcen wie Spieler
    this.resources = CONFIG.resources.startPerPlayer * ROLE_ORDER.length;
    startInitialCrisis(this.grid, scenario);
    this.createUnits();
    this.startBriefing();
  }

  /** Regel: Allen Spielenden stehen drei Einheiten zur Verfügung */
  private createUnits(): void {
    for (const role of ROLE_ORDER) {
      for (let number = 1; number <= CONFIG.units.perRole; number++) {
        this.units.push({ id: `${role}-${number}`, role, number, tile: null, coordinated: false, disabled: false });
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

  /** Wird jeden Frame mit der vergangenen Zeit aufgerufen */
  update(deltaMs: number): void {
    if (this.phase === 'ende') return;
    if (this.phase === 'arbeit') this.processCrises(deltaMs);
    //if (this.phase === 'ende') return; // Die Bearbeitung kann das Spiel beendet haben

    this.timeLeftMs -= deltaMs;

    if (this.phase === 'arbeit' && this.eventAtMs !== null && this.timeLeftMs <= this.eventAtMs) {
      this.eventAtMs = null;
      this.triggerEvent();
    }

    if (this.timeLeftMs <= 0) this.nextPhase();
  }

  /** Beendet die aktuelle Phase sofort (Timer abgelaufen oder Test-Taste) */
  nextPhase(): void {
    if (this.phase === 'besprechung') this.startWork();
    else if (this.phase === 'arbeit') this.endWork();
  }

  // ─── Besprechung ──────────────────────────────────────────────

  /** Regel: Die Besprechung endet, wenn alle Spielenden zustimmen */
  toggleAgreement(role: RoleId): void {
    if (this.phase !== 'besprechung') return;

    if (this.agreed.has(role)) this.agreed.delete(role);
    else this.agreed.add(role);

    if (this.agreed.size === ROLE_ORDER.length) this.startWork();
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
    if (this.phase === 'besprechung') this.startWork();
    return null;
  }

  // ─── Phasenwechsel ────────────────────────────────────────────

  private startBriefing(): void {
    this.phase = 'besprechung';
    this.timeLeftMs = CONFIG.phases.briefingSeconds * 1000;
    this.agreed.clear();
    this.addMessages(this.briefingInfo());
    this.emit();
  }

  /** Regel: Zu Beginn der Arbeitsphase sehen alle den tatsächlichen Zustand */
  private startWork(): void {
    const workMs = CONFIG.phases.workSeconds * 1000;
    this.phase = 'arbeit';
    this.timeLeftMs = workMs;
    this.abilityUses.clear();

    // Regel: Während einer Arbeitsphase können Einschübe auftreten
    this.eventAtMs = null;
    if (Math.random() < CONFIG.events.chancePerWorkPhase) {
      const { earliest, latest } = CONFIG.events;
      const share = earliest + Math.random() * (latest - earliest);
      this.eventAtMs = workMs * (1 - share);
    }

    this.emit();
  }

  private endWork(): void {
    for (const unit of this.units) {
      unit.coordinated = false;
      unit.disabled = false;
    }
    this.eventAtMs = null;
    this.rememberSituation();

    if (this.isLost()) this.finish('verloren');
    else if (crisisCount(this.grid) === 0) this.finish('gewonnen');
    else if (this.day >= CONFIG.maxDays) this.finish('gewonnen');
    else this.startNewDay();
  }

  /** Regel: Zu Beginn jedes Tages wird der Zustand der Krisenfelder aktualisiert */
  private startNewDay(): void {
    this.day++;
    spreadCrises(this.grid);

    // Nachschub jeden x-ten Tag
    this.resuppliedToday = 0;
    if (this.day % CONFIG.resources.resupplyEveryDays === 0) {
      this.resources += CONFIG.resources.resupplyAmount;
      this.resuppliedToday = CONFIG.resources.resupplyAmount;
    }

    if (this.isLost()) this.finish('verloren');
    else this.startBriefing();
  }

  private finish(result: GameResult): void {
    this.result = result;
    this.phase = 'ende';
    this.timeLeftMs = 0;
    this.emit();
  }

  /** An welchem Tag kommt der nächste Nachschub? */
  nextResupplyDay(): number {
    const every = CONFIG.resources.resupplyEveryDays;
    return Math.floor(this.day / every) * every + every;
  }

  // ─── Lagebild ─────────────────────────────────────────────────

  private rememberSituation(): void {
    this.knownCrises.clear();
    for (const tile of this.grid.all()) {
      if (tile.crisis) this.knownCrises.set(tile, tile.crisis);
    }
  }

  /** Welche Krise sehen die Spielenden gerade auf diesem Feld? */
  visibleCrisis(tile: Tile): CrisisType | null {
    if (this.phase === 'besprechung') return this.knownCrises.get(tile) ?? null;
    return tile.crisis;
  }

  visibleCrisisCount(): number {
    return this.grid.all().filter((t) => this.visibleCrisis(t) !== null).length;
  }

  // ─── Informationen ────────────────────────────────────────────

  /**
   * Regel: Alle Spielenden erhalten unterschiedliche, rollenabhängige Informationen.
   * Regel: Spieler erhalten während des Spiels zusätzliche Informationen zur Lage.
   * Gemeldet werden die Krisenfelder, die seit dem letzten Lagebild neu sind.
   */
  private briefingInfo(): InfoDraft[] {
    const hidden = this.grid.all().filter((t) => t.crisis !== null && this.knownCrises.get(t) !== t.crisis);
    return [
      situationReport(this.grid, hidden),
      ...citizenReports(this.grid, hidden),
      ...unitReports(this.grid, hidden, this.units),
    ];
  }

  private addMessages(drafts: InfoDraft[]): void {
    for (const draft of drafts) {
      this.messages.push({ ...draft, id: this.nextMessageId++, day: this.day, phase: this.phase });
    }
  }

  /** Meldungen einer Rolle, neueste zuerst */
  messagesFor(role: RoleId): InfoMessage[] {
    return this.messages.filter((m) => m.role === role).reverse();
  }

  // ─── Einschübe ────────────────────────────────────────────────

  /** Regel: Einschübe lösen eine neue Krise aus */
  private triggerEvent(): void {
    // Zufällige Krisenart. Falls dafür kein Feld frei ist, die andere probieren
    const order: CrisisType[] =
      Math.random() < 0.5 ? ['waldbrand', 'ueberschwemmung'] : ['ueberschwemmung', 'waldbrand'];
    let tile: Tile | undefined;
    for (const crisis of order) {
      tile = startRandomCrisis(this.grid, crisis);
      if (tile) break;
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
      unit.coordinated = false;
      draft = {
        role: 'einsatzleitung',
        source: 'einschub',
        title: 'Einschub: Einheit fällt aus',
        text: `${ROLES[unit.role].name} ${unit.number} ist bis zum Ende der Arbeitsphase nicht einsatzfähig. ${where}`,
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
    this.eventCount++;
    this.lastEventRole = draft.role;
    this.emit();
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

  /**
   * Regel: Einheiten können sich über die gesamte Karte bewegen.
   * Regel: Das Bewegen von Einheiten kostet eine Gemeinschafts-Ressource.
   * Regel: Alle Spielaktionen können nur während der Arbeitsphase ausgeführt werden.
   */
  moveUnit(unit: Unit, actingRole: RoleId, target: Tile): ActionError {
    if (this.phase !== 'arbeit') return 'Einheiten können nur in der Arbeitsphase bewegt werden.';
    if (unit.role !== actingRole) return 'Du kannst nur Einheiten deiner eigenen Rolle bewegen.';
    if (unit.disabled) return 'Diese Einheit ist bis zum Ende der Arbeitsphase ausgefallen.';
    if (unit.tile === target) return 'Die Einheit steht bereits auf diesem Feld.';

    const cost = CONFIG.resources.moveCost;
    if (this.resources < cost) return `Nicht genug Ressourcen: Bewegen kostet ${cost}.`;

    this.resources -= cost;
    unit.tile = target;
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

  private processingDurationMs(): number {
    return CONFIG.phases.workSeconds * CONFIG.units.processingShare * 1000;
  }

  /**
   * Regel: Einheiten verbrauchen eine Gemeinschafts-Ressource zur Bearbeitung (einmalig beim Start).
   * Regel: Wurde ein Krisenfeld bearbeitet, wechselt der Zustand zu "Normal".
   */
  private processCrises(deltaMs: number): void {
    const occupiedTiles = new Set(this.units.filter((u) => u.tile).map((u) => u.tile!));
    let changed = false;
    let resolvedAny = false;

    for (const tile of occupiedTiles) {
      if (this.processingStatus(tile) !== 'laeuft') continue;

      // Bearbeitung startet: einmalig bezahlen
      if (!this.paid.has(tile)) {
        this.resources -= CONFIG.resources.processingCost;
        this.paid.add(tile);
        changed = true;
      }

      const coordinated = this.activeUnitsOn(tile).some((u) => u.coordinated);
      const speed = coordinated ? CONFIG.units.coordinationSpeed : 1;
      const value = this.progressOf(tile) + (deltaMs * speed) / this.processingDurationMs();

      if (value >= 1) {
        clearCrisis(tile);
        this.progress.delete(tile);
        this.paid.delete(tile);
        changed = true;
        resolvedAny = true;
      } else {
        this.progress.set(tile, value);
      }
    }

    if (resolvedAny && crisisCount(this.grid) === 0) this.finish('gewonnen');
    else if (changed) this.emit();
  }

  // ─── Fähigkeiten ──────────────────────────────────────────────

  abilityUsesLeft(role: RoleId): number {
    return CONFIG.abilities.usesPerWorkPhase - (this.abilityUses.get(role) ?? 0);
  }

  canUseAbility(role: RoleId): ActionError {
    if (!ROLES[role].abilityReady) return 'Diese Fähigkeit wird in einer späteren Etappe freigeschaltet.';
    if (this.phase !== 'arbeit') return 'Fähigkeiten können nur in der Arbeitsphase eingesetzt werden.';
    if (this.abilityUsesLeft(role) <= 0) return 'Die Fähigkeit wurde in dieser Arbeitsphase bereits genutzt.';
    return null;
  }

  private markAbilityUsed(role: RoleId): void {
    this.abilityUses.set(role, (this.abilityUses.get(role) ?? 0) + 1);
  }

  /** Stabsleitung "Verstärkung anfordern": Informationen gegen Gemeinschafts-Ressourcen tauschen */
  exchangeInfo(messageId: number, role: RoleId): ActionError {
    if (role !== 'stabsleitung') return 'Nur die Stabsleitung kann Meldungen eintauschen.';
    const error = this.canUseAbility('stabsleitung');
    if (error) return error;

    const index = this.messages.findIndex((m) => m.id === messageId && m.role === 'stabsleitung');
    if (index === -1) return 'Meldung nicht gefunden.';

    this.messages.splice(index, 1);
    this.markAbilityUsed('stabsleitung');
    this.resources += CONFIG.abilities.reinforcementAmount;
    this.emit();
    return null;
  }

  /** BuMa: Es werden mehr Krisenfelder für eine Niederlage benötigt */
  informPopulation(): ActionError {
    const error = this.canUseAbility('buma');
    if (error) return error;

    this.markAbilityUsed('buma');
    this.thresholdBonus += CONFIG.abilities.informThresholdBonus;
    this.emit();
    return null;
  }

  /** Einsatzleitung: Einheiten auf einem Feld arbeiten schneller */
  coordinate(tile: Tile): ActionError {
    const error = this.canUseAbility('einsatzleitung');
    if (error) return error;

    const units = this.activeUnitsOn(tile);
    if (units.length === 0) return 'Auf diesem Feld stehen keine einsatzfähigen Einheiten.';
    if (units.every((u) => u.coordinated)) return 'Diese Einheiten sind bereits koordiniert.';

    this.markAbilityUsed('einsatzleitung');
    for (const unit of units) unit.coordinated = true;
    this.emit();
    return null;
  }

  // ─── Lagebildkarte und Checkliste ─────────────────────────────

  markerOn(tile: Tile): Marker | null {
    return this.markers.get(tile) ?? null;
  }

  /**
   * Regel: In der Besprechungsphase können Markierungen auf der Karte gesetzt werden.
   * Gleiche Markierung erneut setzen = entfernen, andere Markierung = ersetzen.
   */
  toggleMarker(tile: Tile, type: MarkerType, role: RoleId): ActionError {
    if (this.phase !== 'besprechung') return 'Markierungen können nur in der Besprechung gesetzt werden.';

    if (this.markers.get(tile)?.type === type) this.markers.delete(tile);
    else this.markers.set(tile, { type, role });
    this.emit();
    return null;
  }

  /** Regel: In der Besprechungsphase kann eine Checkliste für Aufgaben angelegt werden */
  addChecklistItem(text: string, role: RoleId): ActionError {
    if (this.phase !== 'besprechung') return 'Aufgaben können nur in der Besprechung angelegt werden.';

    const maxLength = 60;
    const cleaned = text.trim().slice(0, maxLength);
    if (cleaned.length === 0) return 'Die Aufgabe darf nicht leer sein.';

    this.checklist.push({ id: this.nextChecklistId++, text: cleaned, done: false, role });
    this.emit();
    return null;
  }

  /** Abhaken ist auch in der Arbeitsphase möglich */
  toggleChecklistItem(id: number): ActionError {
    if (this.phase === 'ende') return 'Das Spiel ist beendet.';

    const item = this.checklist.find((i) => i.id === id);
    if (!item) return 'Aufgabe nicht gefunden.';

    item.done = !item.done;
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