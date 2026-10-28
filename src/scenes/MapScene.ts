import Phaser from 'phaser';
import type { EndReason } from '../model/GameStats';
import { CONFIG } from '../config';
import { GameSession, formatClock, formatGameTime } from '../model/GameSession';
import { ROLES, ROLE_ORDER } from '../model/roles';
import type {
  CrisisType, InfoSource, MarkerType, Phase, RoleId, Scenario, Tile, TileType, Unit,
} from '../model/types';

// ─── Layout ───────────────────────────────────────────────────
// Feste Werte (hier anpassen)
const PANEL_WIDTH = 360;
const PANEL_Y = 100;
/** Die Karte beginnt unterhalb der Kopfzeile */
const HEADER_HEIGHT = 120;
const CONTENT_WIDTH = PANEL_WIDTH - 32;
const CHECKLIST_ROW_HEIGHT = 23;
const CHECKLIST_MAX_CHARS = 34;
/** Höchstzahl gleichzeitig angezeigter Meldungen */
const MESSAGE_SLOTS = 8;

// Berechnete Werte: werden von computeLayout() an die Fenstergröße angepasst
let layoutWidth = 0;
let layoutHeight = 0;
let PANEL_X = 0;
let PANEL_HEIGHT = 0;
let CONTENT_X = 0;
let VIEW_TOP = 0;
let CHECKLIST_TOP = 0;
let CHECKLIST_ROWS = 0;
let AGREEMENT_Y = 0;
let HELP_LINE_Y = 0;
let MAP_X = 0;
let MAP_Y = 0;
let HEX_SIZE = 0;
let HEX_WIDTH = 0;

function computeLayout(width: number, height: number): void {
  layoutWidth = width;
  layoutHeight = height;

  // Panel am rechten Rand, so hoch wie möglich
  PANEL_X = width - PANEL_WIDTH - 16;
  PANEL_HEIGHT = height - PANEL_Y - 34;
  CONTENT_X = PANEL_X + 16;
  VIEW_TOP = PANEL_Y + 150;
  CHECKLIST_TOP = VIEW_TOP + 172;
  AGREEMENT_Y = PANEL_Y + PANEL_HEIGHT - 99;
  CHECKLIST_ROWS = Math.max(3, Math.floor((AGREEMENT_Y - 10 - CHECKLIST_TOP) / CHECKLIST_ROW_HEIGHT));
  HELP_LINE_Y = height - 24;

  // Hexgröße automatisch: Karte füllt den Platz links vom Panel und wird darin zentriert
  const areaX = 16;
  const areaY = HEADER_HEIGHT;
  const areaWidth = PANEL_X - 16 - areaX;
  const areaHeight = HELP_LINE_Y - 8 - areaY;
  const { cols, rows } = CONFIG.map;

  HEX_SIZE = Math.min(
    areaWidth / (Math.sqrt(3) * (cols + 0.5)),
    areaHeight / (1.5 * (rows - 1) + 2)
  );
  HEX_WIDTH = Math.sqrt(3) * HEX_SIZE;

  const mapWidth = HEX_WIDTH * (cols + 0.5);
  const mapHeight = HEX_SIZE * (1.5 * (rows - 1) + 2);
  MAP_X = areaX + (areaWidth - mapWidth) / 2;
  MAP_Y = areaY + (areaHeight - mapHeight) / 2;
}

// ─── Farben und Texte ─────────────────────────────────────────

const BUTTON_COLOR = '#3a6ea5';
const BUTTON_DISABLED = '#555566';
const BUTTON_ACTIVE = '#e67e22';
const TAB_COLOR = '#3d3d55';

const TILE_COLORS: Record<TileType, number> = {
  flachland: 0xa5c96b,
  fluss: 0x4a90d9,
  wald: 0x2e6b34,
  besiedelt: 0xc9a66b,
};

const TILE_NAMES: Record<TileType, string> = {
  flachland: 'Flachland',
  fluss: 'Fluss',
  wald: 'Wald',
  besiedelt: 'Besiedelt',
};

const CRISIS_COLORS: Record<CrisisType, number> = {
  waldbrand: 0xe8572a,
  ueberschwemmung: 0x1f3c88,
};

const CRISIS_ICONS: Record<CrisisType, string> = {
  waldbrand: '🔥',
  ueberschwemmung: '🌊',
};

const CRISIS_NAMES: Record<CrisisType, string> = {
  waldbrand: 'Waldbrand',
  ueberschwemmung: 'Überschwemmung',
};

const SCENARIO_NAMES: Record<Scenario, string> = {
  waldbrand: 'Waldbrand',
  hochwasser: 'Hochwasser',
};

const MARKER_INFO: Record<MarkerType, { icon: string; name: string }> = {
  gefahr: { icon: '⚠️', name: 'Gefahr' },
  prioritaet: { icon: '❗', name: 'Priorität' },
  einheit: { icon: '🎯', name: 'Einheit hierhin' },
  erledigt: { icon: '✅', name: 'Erledigt' },
};

const MARKER_ORDER: MarkerType[] = ['gefahr', 'prioritaet', 'einheit', 'erledigt'];
const END_REASONS: Record<EndReason, string> = {
  'alle-krisen-geloest': 'Alle Krisenfelder wurden bearbeitet.',
  zeitlimit: `Die Lage wurde ${CONFIG.maxDays} Tage lang unter Kontrolle gehalten.`,
  krisenschwelle: 'Zu viele Felder sind Krisenfelder: Die Niederlageschwelle wurde erreicht.',};
const SOURCE_INFO: Record<InfoSource, { icon: string; color: string }> = {
  lagemeldung: { icon: '📡', color: '#f9ca24' },
  buergermeldung: { icon: '🏘️', color: '#e056fd' },
  einheitenmeldung: { icon: '📻', color: '#22d3ee' },
  leitstelle: { icon: '☎️', color: '#22d3ee' },
  einschub: { icon: '⚡', color: '#ff9f43' },
};

function cssColor(color: number): string {
  return '#' + color.toString(16).padStart(6, '0');
}

/** Echte Restzeit, z. B. "1:47" */
function formatTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

type PanelView = 'einsatz' | 'lagebild' | 'meldungen';

const VIEW_ORDER: PanelView[] = ['einsatz', 'lagebild', 'meldungen'];
const VIEW_LABELS: Record<PanelView, string> = {
  einsatz: '🛠️ Einsatz',
  lagebild: '🗺️ Lagebild',
  meldungen: '📨 Meldungen',
};

/** Daten, die beim (Neu-)Start der Szene übergeben werden */
interface SceneData {
  scenario?: Scenario;
  /** Vorhandene Session weiterverwenden (z. B. nach Größenänderung des Fensters) */
  session?: GameSession;
  activeRole?: RoleId;
  panelView?: PanelView;
  seenMessages?: Map<RoleId, number>;
}

interface UnitToken {
  circle: Phaser.GameObjects.Arc;
  label: Phaser.GameObjects.Text;
}

interface ChecklistRow {
  label: Phaser.GameObjects.Text;
  remove: Phaser.GameObjects.Text;
  itemId: number | null;
}

interface MessageSlot {
  header: Phaser.GameObjects.Text;
  body: Phaser.GameObjects.Text;
  exchange: Phaser.GameObjects.Text;
  messageId: number | null;
  tile: Tile | null;
}

export class MapScene extends Phaser.Scene {
  private session!: GameSession;
  private restoredSession: GameSession | null = null;
  private scenario: Scenario = 'waldbrand';
  private activeRole: RoleId = 'stabsleitung';
  private selectedUnit: Unit | null = null;
  private coordinationMode = false;
  private markerTool: MarkerType | null = null;
  private panelView: PanelView = 'meldungen';
  private lastPhase: Phase | null = null;
  private lastDay: number | null = null;
  /** Höchste gelesene Meldungs-ID je Rolle */
  private seenMessages = new Map<RoleId, number>();
  private seenEventCount = 0;
  private seenSnapshotCount = 0;
  private announcedMessageId = 0;
  // Karte
  private hexes = new Map<Tile, Phaser.GameObjects.Polygon>();
  private icons = new Map<Tile, Phaser.GameObjects.Text>();
  private markerIcons = new Map<Tile, Phaser.GameObjects.Text>();
  private tokens = new Map<Unit, UnitToken>();
  private spreadGraphics!: Phaser.GameObjects.Graphics;
  private progressGraphics!: Phaser.GameObjects.Graphics;
  private highlightGraphics!: Phaser.GameObjects.Graphics;
  private sightGraphics!: Phaser.GameObjects.Graphics;
  private hoveredTile: Tile | null = null;

  // Kopfzeile
  private statusText!: Phaser.GameObjects.Text;
  private phaseText!: Phaser.GameObjects.Text;
  private infoText!: Phaser.GameObjects.Text;
  private messageText!: Phaser.GameObjects.Text;
  private messageTimer?: Phaser.Time.TimerEvent;
  private timerText!: Phaser.GameObjects.Text;
  private resourceText!: Phaser.GameObjects.Text;
  private crisisText!: Phaser.GameObjects.Text;

  // Panel: allgemein
  private roleTabs: Phaser.GameObjects.Text[] = [];
  private roleTitle!: Phaser.GameObjects.Text;
  private viewTabs = new Map<PanelView, Phaser.GameObjects.Text>();
  private agreementText!: Phaser.GameObjects.Text;
  private agreeButton!: Phaser.GameObjects.Text;
  private callBriefingButton!: Phaser.GameObjects.Text;
  private endBriefingButton!: Phaser.GameObjects.Text;

  // Panel: Ansicht "Einsatz"
  private einsatzView!: Phaser.GameObjects.Container;
  private abilityButton!: Phaser.GameObjects.Text;
  private abilityText!: Phaser.GameObjects.Text;
  private unitButtons: Phaser.GameObjects.Text[] = [];
  private hintText!: Phaser.GameObjects.Text;

  // Panel: Ansicht "Lagebild"
  private lagebildView!: Phaser.GameObjects.Container;
  private markerButtons: Phaser.GameObjects.Text[] = [];
  private markerHintText!: Phaser.GameObjects.Text;
  private addTaskButton!: Phaser.GameObjects.Text;
  private checklistRows: ChecklistRow[] = [];
  private checklistInfoText!: Phaser.GameObjects.Text;

  // Panel: Ansicht "Meldungen"
  private meldungenView!: Phaser.GameObjects.Container;
  private messagesTitle!: Phaser.GameObjects.Text;
  private messagesHint!: Phaser.GameObjects.Text;
  private messageSlots: MessageSlot[] = [];
  private messagesMoreText!: Phaser.GameObjects.Text;

  // Endbildschirm
  private endOverlay!: Phaser.GameObjects.Container;
  private endTitle!: Phaser.GameObjects.Text;
  private endSubtitle!: Phaser.GameObjects.Text;
  private endStats!: Phaser.GameObjects.Text;
  /** Taste K: Auswertung ausblenden, um die Karte anzusehen */
  private endOverlayHidden = false;

  constructor() {
    super('MapScene');
  }

  /** Wird vor create() aufgerufen, auch bei jedem Neustart. Alles zurücksetzen! */
  init(data: SceneData): void {
    this.scenario = data.scenario ?? 'waldbrand';
    this.restoredSession = data.session ?? null;
    this.activeRole = data.activeRole ?? 'stabsleitung';
    this.panelView = data.panelView ?? 'meldungen';
    this.seenMessages = data.seenMessages ?? new Map();
    // Bei wiederhergestellter Session nicht automatisch die Ansicht wechseln und keine alten Banner zeigen
    this.lastPhase = data.session ? data.session.phase : null;
    this.lastDay = data.session ? data.session.day : null;
    this.seenEventCount = data.session ? data.session.eventCount : 0;

    this.selectedUnit = null;
    this.coordinationMode = false;
    this.markerTool = null;
    this.hoveredTile = null;
    this.hexes.clear();
    this.icons.clear();
    this.markerIcons.clear();
    this.tokens.clear();
    this.viewTabs.clear();
    this.roleTabs = [];
    this.unitButtons = [];
    this.markerButtons = [];
    this.checklistRows = [];
    this.messageSlots = [];
    this.messageTimer = undefined;
    this.endOverlayHidden = false;
  }

  create(): void {
    computeLayout(this.scale.width, this.scale.height);
    this.session = this.restoredSession ?? new GameSession(this.scenario);
    if (this.lastDay === null) this.lastDay = this.session.day;
    // Beim (Neu-)Start keine alten Hinweise wiederholen
    this.seenSnapshotCount = this.session.snapshotCount;
    this.announcedMessageId = this.latestMessageId();

    for (const tile of this.session.grid.all()) {
      this.drawTile(tile);
    }
    this.sightGraphics = this.add.graphics().setDepth(1.5);
    this.spreadGraphics = this.add.graphics().setDepth(2.2);
    this.progressGraphics = this.add.graphics().setDepth(4);
    this.highlightGraphics = this.add.graphics().setDepth(5);
    this.createUnitTokens();

    this.createHeader();
    this.createPanel();
    this.createEndOverlay();
    this.createControls();

    // An- und Abmelden: Beim Neustart der Szene darf die alte Szene nicht weiter zuhören
    const unsubscribe = this.session.onChange(() => this.refresh());
    this.scale.on(Phaser.Scale.Events.RESIZE, this.onResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      unsubscribe();
      this.scale.off(Phaser.Scale.Events.RESIZE, this.onResize, this);
    });

    this.refresh();
  }

  /** Läuft jeden Frame */
 /** Läuft jeden Frame */
  update(_time: number, delta: number): void {
    // Lange Aussetzer (z. B. durch ein Eingabe- oder Rückfragefenster) nicht als Spielzeit zählen
    this.session.update(Math.min(delta, 250));
    this.updateLive();
    this.drawProgressBars();
    if (this.hoveredTile) this.updateInfo(this.hoveredTile);
  }

  /** Anzeigen, die sich mit der laufenden Zeit ändern */
  private updateLive(): void {
    const session = this.session;
    if (session.phase === 'ende') this.timerText.setText('');
    else this.timerText.setText(`${session.phase === 'besprechung' ? '⏸ ' : ''}${formatClock(session.hours)}`);

    this.updatePhaseText();
    this.refreshEinsatzView();
    this.updateBriefingControls();
  }

  /** Fenstergröße geändert: Oberfläche neu aufbauen, Spielstand behalten */
  private onResize(gameSize: Phaser.Structs.Size): void {
    if (gameSize.width === layoutWidth && gameSize.height === layoutHeight) return;
    const data: SceneData = {
      scenario: this.scenario,
      session: this.session,
      activeRole: this.activeRole,
      panelView: this.panelView,
      seenMessages: this.seenMessages,
    };
    this.scene.restart(data);
  }

  // ─── Aufbau: Kopfzeile ────────────────────────────────────────

  private createHeader(): void {
    const width = this.scale.width;
    // Linke Spalte: bricht um, bevor sie das Panel erreicht
    const leftWidth = PANEL_X - 32;

    this.statusText = this.add.text(16, 14, '', {
      fontSize: '18px',
      color: '#ffffff',
      fontStyle: 'bold',
      wordWrap: { width: leftWidth },
    });
    this.phaseText = this.add.text(16, 42, '', {
      fontSize: '16px',
      color: '#ffffff',
      wordWrap: { width: leftWidth },
    });
    this.infoText = this.add.text(16, 70, 'Fahre mit der Maus über ein Feld', {
      fontSize: '14px',
      color: '#cccccc',
      wordWrap: { width: leftWidth },
    });
    this.messageText = this.add.text(16, 94, '', {
      fontSize: '14px',
      color: '#7bed9f',
      wordWrap: { width: leftWidth },
    });

    // Rechte Spalte: über dem Panel, rechtsbündig
    this.timerText = this.add
      .text(width - 16, 6, '', { fontSize: '36px', color: '#ffffff', fontStyle: 'bold' })
      .setOrigin(1, 0);
    this.resourceText = this.add
      .text(width - 16, 52, '', {
        fontSize: '15px',
        color: '#ffd166',
        align: 'right',
        wordWrap: { width: PANEL_WIDTH },
      })
      .setOrigin(1, 0);
    this.crisisText = this.add
      .text(width - 16, 74, '', {
        fontSize: '14px',
        color: '#ffffff',
        align: 'right',
        wordWrap: { width: PANEL_WIDTH },
      })
      .setOrigin(1, 0);


     this.add.text(
      16,
      HELP_LINE_Y,
      '[1] [2] [3] Rolle    [L] Ansicht    [B] Besprechung    [Esc] Abbrechen    ' +
        `[N] +${CONFIG.time.testSkipHours} Std. (Test)    [P] Protokoll    [R] Neustart    [M] Menü    [F11] Vollbild`,
      { fontSize: '13px', color: '#aaaaaa' }
    );
  }

  // ─── Aufbau: Panel ────────────────────────────────────────────

  private createPanel(): void {
    this.add
      .rectangle(PANEL_X, PANEL_Y, PANEL_WIDTH, PANEL_HEIGHT, 0x2a2a3d)
      .setOrigin(0)
      .setStrokeStyle(1, 0x44445a);

    this.add.text(CONTENT_X, PANEL_Y + 10, 'Rolle wechseln: [1] [2] [3]    Ansicht: [L]    ● = neue Meldung', {
      fontSize: '12px',
      color: '#999999',
    });

    // Reiter für die Rollen (feste Breite, damit das ● nichts verschiebt)
    const tabWidth = (CONTENT_WIDTH - 12) / 3;
    ROLE_ORDER.forEach((role, index) => {
      const tab = this.add
        .text(CONTENT_X + index * (tabWidth + 6), PANEL_Y + 30, ROLES[role].name, {
          fontSize: '13px',
          color: '#ffffff',
          backgroundColor: TAB_COLOR,
          padding: { x: 6, y: 6 },
        })
        .setFixedSize(tabWidth, 0)
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => this.switchRole(role));
      this.roleTabs.push(tab);
    });

    this.roleTitle = this.add.text(CONTENT_X, PANEL_Y + 70, '', { fontSize: '22px', fontStyle: 'bold' });

    // Reiter für die Ansichten
    VIEW_ORDER.forEach((view, index) => {
      const tab = this.add
        .text(CONTENT_X + index * (tabWidth + 6), PANEL_Y + 104, VIEW_LABELS[view], {
          fontSize: '13px',
          color: '#ffffff',
          backgroundColor: TAB_COLOR,
          padding: { x: 6, y: 6 },
        })
        .setFixedSize(tabWidth, 0)
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => this.switchView(view));
      this.viewTabs.set(view, tab);
    });
    this.add.rectangle(CONTENT_X, PANEL_Y + 140, CONTENT_WIDTH, 1, 0x44445a).setOrigin(0);

    this.createEinsatzView();
    this.createLagebildView();
    this.createMeldungenView();

    // Besprechung: immer am unteren Rand des Panels
    this.agreementText = this.add.text(CONTENT_X, AGREEMENT_Y, '', {
      fontSize: '14px',
      color: '#ffffff',
      wordWrap: { width: CONTENT_WIDTH },
    });
    this.agreeButton = this.makeButton(CONTENT_X, AGREEMENT_Y + 22, 'Zustimmen', () =>
      this.session.toggleAgreement(this.activeRole)
    );
    // Gleiche Position wie "Zustimmen": Es ist immer nur einer der beiden Knöpfe sichtbar
    this.callBriefingButton = this.makeButton(CONTENT_X, AGREEMENT_Y + 22, '🗣️ Besprechung einberufen [B]', () =>
      this.onBriefingRequested()
    );
    this.endBriefingButton = this.makeButton(CONTENT_X, AGREEMENT_Y + 60, 'Besprechung beenden ▶', () => {
      const error = this.session.endBriefing(this.activeRole);
      if (error) this.showMessage(error, true);
    });
  }

  private createEinsatzView(): void {
    this.abilityButton = this.makeButton(CONTENT_X, VIEW_TOP, 'Fähigkeit', () => this.onAbilityClicked());
    this.abilityText = this.add.text(CONTENT_X, VIEW_TOP + 38, '', {
      fontSize: '13px',
      color: '#cccccc',
      wordWrap: { width: CONTENT_WIDTH },
    });

    const unitsTitle = this.add.text(CONTENT_X, VIEW_TOP + 108, 'Einheiten', {
      fontSize: '16px',
      color: '#ffffff',
      fontStyle: 'bold',
    });

    for (let i = 0; i < CONFIG.units.perRole; i++) {
      const button = this.makeButton(CONTENT_X, VIEW_TOP + 132 + i * 50, 'Einheit', () =>
        this.onUnitButtonClicked(i)
      );
      button.setFontSize(13).setWordWrapWidth(CONTENT_WIDTH - 30).setFixedSize(CONTENT_WIDTH, 0);
      this.unitButtons.push(button);
    }

    this.hintText = this.add.text(CONTENT_X, VIEW_TOP + 284, '', {
      fontSize: '13px',
      color: '#ffd166',
      wordWrap: { width: CONTENT_WIDTH },
    });

    this.einsatzView = this.add.container(0, 0, [
      this.abilityButton,
      this.abilityText,
      unitsTitle,
      ...this.unitButtons,
      this.hintText,
    ]);
  }

  private createLagebildView(): void {
    const markerTitle = this.add.text(CONTENT_X, VIEW_TOP, 'Markierungen', {
      fontSize: '16px',
      color: '#ffffff',
      fontStyle: 'bold',
    });

    // Werkzeuge im 2x2-Raster
    const buttonWidth = (CONTENT_WIDTH - 8) / 2;
    MARKER_ORDER.forEach((type, index) => {
      const x = CONTENT_X + (index % 2) * (buttonWidth + 8);
      const y = VIEW_TOP + 26 + Math.floor(index / 2) * 36;
      const info = MARKER_INFO[type];
      const button = this.makeButton(x, y, `${info.icon} ${info.name}`, () => this.selectMarkerTool(type));
      button.setFontSize(14).setFixedSize(buttonWidth, 0);
      this.markerButtons.push(button);
    });

    this.markerHintText = this.add.text(CONTENT_X, VIEW_TOP + 100, '', {
      fontSize: '13px',
      color: '#ffd166',
      wordWrap: { width: CONTENT_WIDTH },
    });

    const checklistTitle = this.add.text(CONTENT_X, VIEW_TOP + 144, 'Checkliste', {
      fontSize: '16px',
      color: '#ffffff',
      fontStyle: 'bold',
    });

    // "pointerup" statt "pointerdown", damit das Eingabefenster den Mausklick nicht "verschluckt"
    this.addTaskButton = this.add
      .text(CONTENT_X + CONTENT_WIDTH, VIEW_TOP + 140, '+ Aufgabe', {
        fontSize: '14px',
        color: '#ffffff',
        backgroundColor: BUTTON_COLOR,
        padding: { x: 10, y: 4 },
      })
      .setOrigin(1, 0)
      .setInteractive({ useHandCursor: true })
      .on('pointerup', () => this.onAddTask());

    for (let i = 0; i < CHECKLIST_ROWS; i++) {
      const y = CHECKLIST_TOP + i * CHECKLIST_ROW_HEIGHT;
      const label = this.add
        .text(CONTENT_X, y, '', { fontSize: '14px', color: '#ffffff' })
        .setInteractive({ useHandCursor: true });
      const remove = this.add
        .text(CONTENT_X + CONTENT_WIDTH, y, '✖', { fontSize: '14px', color: '#ff6b6b' })
        .setOrigin(1, 0)
        .setInteractive({ useHandCursor: true });

      const row: ChecklistRow = { label, remove, itemId: null };
      label.on('pointerdown', () => {
        if (row.itemId !== null) this.onToggleTask(row.itemId);
      });
      remove.on('pointerdown', () => {
        if (row.itemId !== null) this.onRemoveTask(row.itemId);
      });
      this.checklistRows.push(row);
    }

    this.checklistInfoText = this.add.text(CONTENT_X, CHECKLIST_TOP, '', {
      fontSize: '13px',
      color: '#999999',
    });

    this.lagebildView = this.add.container(0, 0, [
      markerTitle,
      ...this.markerButtons,
      this.markerHintText,
      checklistTitle,
      this.addTaskButton,
      ...this.checklistRows.flatMap((row) => [row.label, row.remove]),
      this.checklistInfoText,
    ]);
  }

  private createMeldungenView(): void {
    this.messagesTitle = this.add.text(CONTENT_X, VIEW_TOP, '', {
      fontSize: '16px',
      color: '#ffffff',
      fontStyle: 'bold',
    });
    this.messagesHint = this.add.text(CONTENT_X, VIEW_TOP + 24, '', {
      fontSize: '12px',
      color: '#999999',
      wordWrap: { width: CONTENT_WIDTH },
    });

    for (let i = 0; i < MESSAGE_SLOTS; i++) {
      const header = this.add.text(CONTENT_X, 0, '', {
        fontSize: '12px',
        color: '#cccccc',
        wordWrap: { width: CONTENT_WIDTH },
      });
      const body = this.add
        .text(CONTENT_X, 0, '', { fontSize: '13px', color: '#ffffff', wordWrap: { width: CONTENT_WIDTH } })
        .setInteractive({ useHandCursor: true });
      const exchange = this.add
        .text(CONTENT_X + CONTENT_WIDTH, 0, `⇄ +${CONFIG.abilities.reinforcementAmount}`, {
          fontSize: '13px',
          color: '#ffffff',
          backgroundColor: BUTTON_COLOR,
          padding: { x: 6, y: 3 },
        })
        .setOrigin(1, 0)
        .setInteractive({ useHandCursor: true });

      const slot: MessageSlot = { header, body, exchange, messageId: null, tile: null };
      body.on('pointerdown', () => {
        if (slot.tile) this.highlightTile(slot.tile);
      });
      exchange.on('pointerdown', () => {
        if (slot.messageId !== null) this.onExchange(slot.messageId);
      });
      this.messageSlots.push(slot);
    }

    this.messagesMoreText = this.add.text(CONTENT_X, 0, '', { fontSize: '13px', color: '#999999' });

    this.meldungenView = this.add.container(0, 0, [
      this.messagesTitle,
      this.messagesHint,
      ...this.messageSlots.flatMap((slot) => [slot.header, slot.body, slot.exchange]),
      this.messagesMoreText,
    ]);
  }

  private createEndOverlay(): void {
    const width = this.scale.width;
    const height = this.scale.height;
    const boxWidth = 580;
    const boxHeight = 430;
    const left = (width - boxWidth) / 2;
    const top = (height - boxHeight) / 2;

    // Halbtransparent, damit die aufgedeckte Lage erkennbar bleibt. Fängt Klicks auf die Karte ab
    const background = this.add.rectangle(0, 0, width, height, 0x000000, 0.5).setOrigin(0).setInteractive();
    const box = this.add
      .rectangle(left, top, boxWidth, boxHeight, 0x22223a, 0.96)
      .setOrigin(0)
      .setStrokeStyle(2, 0x55557a);

    this.endTitle = this.add
      .text(width / 2, top + 22, '', { fontSize: '52px', fontStyle: 'bold' })
      .setOrigin(0.5, 0);
    this.endSubtitle = this.add
      .text(width / 2, top + 88, '', {
        fontSize: '18px',
        color: '#ffffff',
        align: 'center',
        lineSpacing: 6,
        wordWrap: { width: boxWidth - 40 },
      })
      .setOrigin(0.5, 0);
    this.endStats = this.add.text(left + 36, top + 160, '', {
      fontSize: '16px',
      color: '#dddddd',
      lineSpacing: 12,
      wordWrap: { width: boxWidth - 72 },
    });

    // Knöpfe nebeneinander zentrieren
    const buttonY = top + boxHeight - 80;
    const buttons = [
      this.makeButton(0, buttonY, '📥 Spielprotokoll (JSON)', () => this.downloadReport()),
      this.makeButton(0, buttonY, '🔄 Nochmal [R]', () => this.scene.restart({ scenario: this.scenario })),
      this.makeButton(0, buttonY, '🏠 Hauptmenü [M]', () => this.goToMenu()),
    ];
    const gap = 10;
    const total = buttons.reduce((sum, b) => sum + b.width, 0) + gap * (buttons.length - 1);
    let x = width / 2 - total / 2;
    for (const button of buttons) {
      button.setX(x);
      x += button.width + gap;
    }

    const hint = this.add
      .text(width / 2, top + boxHeight - 30, '[K] Auswertung ausblenden und tatsächliche Lage auf der Karte ansehen', {
        fontSize: '13px',
        color: '#999999',
      })
      .setOrigin(0.5, 0);

    this.endOverlay = this.add.container(0, 0, [
      background,
      box,
      this.endTitle,
      this.endSubtitle,
      this.endStats,
      ...buttons,
      hint,
    ]);
    this.endOverlay.setDepth(10).setVisible(false);
  }

  private createControls(): void {
    const keyboard = this.input.keyboard!;
    keyboard.on('keydown-ONE', () => this.switchRole('stabsleitung'));
    keyboard.on('keydown-TWO', () => this.switchRole('buma'));
    keyboard.on('keydown-THREE', () => this.switchRole('einsatzleitung'));
    keyboard.on('keydown-L', () => {
      const next = VIEW_ORDER[(VIEW_ORDER.indexOf(this.panelView) + 1) % VIEW_ORDER.length];
      this.switchView(next);
    });
    keyboard.on('keydown-B', () => this.onBriefingRequested());
    keyboard.on('keydown-ESC', () => this.cancelSelection());
    keyboard.on('keydown-N', () => this.session.skipForward());
    keyboard.on('keydown-R', () => this.scene.restart({ scenario: this.scenario }));
    keyboard.on('keydown-M', () => this.goToMenu());
    keyboard.on('keydown-P', () => this.downloadReport());
    keyboard.on('keydown-K', () => {
      if (!this.session.result) return;
      this.endOverlayHidden = !this.endOverlayHidden;
      this.endOverlay.setVisible(!this.endOverlayHidden);
    });
  }

  private makeButton(x: number, y: number, label: string, onClick: () => void): Phaser.GameObjects.Text {
    return this.add
      .text(x, y, label, {
        fontSize: '15px',
        color: '#ffffff',
        backgroundColor: BUTTON_COLOR,
        padding: { x: 10, y: 6 },
      })
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', onClick);
  }

  // ─── Eingaben ─────────────────────────────────────────────────

  private switchRole(role: RoleId): void {
    this.activeRole = role;
    this.selectedUnit = null;
    this.coordinationMode = false;
    this.markerTool = null;
    this.refresh();
  }

  private switchView(view: PanelView): void {
    this.panelView = view;
    this.refresh();
  }

  private cancelSelection(): void {
    this.selectedUnit = null;
    this.coordinationMode = false;
    this.markerTool = null;
    this.refresh();
  }

  private onBriefingRequested(): void {
    const error = this.session.startBriefing();
    if (error) this.showMessage(error, true);
  }

  private onUnitButtonClicked(index: number): void {
    const unit = this.session.unitsOf(this.activeRole)[index];
    if (unit) this.selectUnit(unit);
  }

  private selectUnit(unit: Unit): void {
    if (this.session.phase !== 'arbeit') {
      this.showMessage('Einheiten können erst nach der Besprechung bewegt werden.', true);
      return;
    }
    if (!this.session.isUnitAvailable(unit)) {
      this.showMessage(`Einheit ${unit.number} ist erst ab ${formatGameTime(unit.availableAt)} verfügbar.`, true);
      return;
    }
    if (unit.disabled) {
      this.showMessage('Diese Einheit ist ausgefallen.', true);
      return;
    }
    this.coordinationMode = false;
    this.selectedUnit = this.selectedUnit === unit ? null : unit;
    this.refresh();
  }

  private onTokenClicked(unit: Unit): void {
    // In der Besprechung zählt ein Klick auf eine Einheit als Klick auf ihr Feld (zum Markieren)
    if (this.session.phase === 'besprechung') {
      if (unit.tile) this.onTileClicked(unit.tile);
      return;
    }
    if (!this.coordinationMode && unit.role === this.activeRole) this.selectUnit(unit);
    else if (unit.tile) this.onTileClicked(unit.tile);
  }

  private onTileClicked(tile: Tile): void {
    // Besprechung: Markieren
    if (this.session.phase === 'besprechung') {
      if (!this.markerTool) {
        this.showMessage('Wähle zuerst im Lagebild eine Markierung aus.', true);
        return;
      }
      const error = this.session.toggleMarker(tile, this.markerTool, this.activeRole);
      if (error) this.showMessage(error, true);
      return;
    }

    // Laufende Zeit: Koordination
    if (this.coordinationMode) {
      const error = this.session.coordinate(tile);
      if (error) {
        this.showMessage(error, true);
        return;
      }
      this.coordinationMode = false;
      this.showMessage(`Koordination aktiv: Die Einheiten arbeiten ${CONFIG.units.coordinationHours} Std. schneller.`);
      this.refresh();
      return;
    }

    // Laufende Zeit: Einheit bewegen
    if (this.selectedUnit) {
      const error = this.session.moveUnit(this.selectedUnit, this.activeRole, tile);
      if (error) {
        this.showMessage(error, true);
        return;
      }
      this.selectedUnit = null;
      this.refresh();
    }
  }

  private selectMarkerTool(type: MarkerType): void {
    if (this.session.phase !== 'besprechung') {
      this.showMessage('Markierungen können nur in der Besprechung gesetzt werden.', true);
      return;
    }
    this.markerTool = this.markerTool === type ? null : type;
    this.refresh();
  }

  private onAddTask(): void {
    if (this.session.phase !== 'besprechung') {
      this.showMessage('Aufgaben können nur in der Besprechung angelegt werden.', true);
      return;
    }
    const text = window.prompt(`Neue Aufgabe (${ROLES[this.activeRole].name}):`);
    if (text === null) return;

    const error = this.session.addChecklistItem(text, this.activeRole);
    if (error) this.showMessage(error, true);
  }

  private onToggleTask(id: number): void {
    const error = this.session.toggleChecklistItem(id);
    if (error) this.showMessage(error, true);
  }

  private onRemoveTask(id: number): void {
    const error = this.session.removeChecklistItem(id);
    if (error) this.showMessage(error, true);
  }

  private onExchange(messageId: number): void {
    const error = this.session.exchangeInfo(messageId, this.activeRole);
    if (error) this.showMessage(error, true);
    else this.showMessage(`Verstärkung angefordert: +${CONFIG.abilities.reinforcementAmount} Ressourcen. Die Meldung wurde abgegeben.`);
  }

  private onAbilityClicked(): void {
    const session = this.session;

    if (this.activeRole === 'stabsleitung') {
      const error = session.canUseAbility('stabsleitung');
      if (error) {
        this.showMessage(error, true);
        return;
      }
      if (session.messagesFor('stabsleitung').length === 0) {
        this.showMessage('Keine Meldung zum Eintauschen vorhanden.', true);
        return;
      }
      this.switchView('meldungen');
      this.showMessage('Wähle eine Meldung und klicke auf „⇄", um sie gegen Ressourcen zu tauschen.');
      return;
    }

    if (this.activeRole === 'buma') {
      const error = session.informPopulation();
      if (error) this.showMessage(error, true);
      else this.showMessage(`Bevölkerung informiert: Niederlage erst ab ${Math.round(session.lossThreshold() * 100)} %.`);
      return;
    }

    // Einsatzleitung: Erst Fähigkeit wählen, dann Zielfeld anklicken
    if (this.coordinationMode) {
      this.cancelSelection();
      return;
    }
    const error = session.canUseAbility('einsatzleitung');
    if (error) {
      this.showMessage(error, true);
      return;
    }
    this.selectedUnit = null;
    this.coordinationMode = true;
    this.refresh();
  }

  private showMessage(text: string, isError = false, durationMs = 4000): void {
    this.messageText.setText(text).setColor(isError ? '#ff6b6b' : '#7bed9f');
    this.messageTimer?.remove();
    this.messageTimer = this.time.delayedCall(durationMs, () => this.messageText.setText(''));
  }

  /** Lässt ein Feld kurz aufleuchten (z. B. beim Klick auf eine Meldung) */
  private highlightTile(tile: Tile): void {
    const { x, y } = this.tileToPixel(tile);
    const g = this.highlightGraphics;
    this.tweens.killTweensOf(g);
    g.clear().setAlpha(1);
    g.lineStyle(4, 0xffff00, 1).strokeCircle(x, y, HEX_SIZE * 0.95);
    this.tweens.add({
      targets: g,
      alpha: 0.15,
      duration: 350,
      yoyo: true,
      repeat: 3,
      onComplete: () => g.clear(),
    });
  }
/** Auswertungsbildschirm am Spielende befüllen */
  private updateEndOverlay(): void {
    const session = this.session;
    if (!session.result) {
      this.endOverlay.setVisible(false);
      return;
    }

    const s = session.stats.summary();
    const won = session.result === 'gewonnen';
    this.endTitle.setText(won ? 'GEWONNEN' : 'VERLOREN').setColor(won ? '#7bed9f' : '#ff6b6b');

    let duration = `nach ${s.days} ${s.days === 1 ? 'Tag' : 'Tagen'}`;
    if (s.hours > 0) duration += ` und ${s.hours} ${s.hours === 1 ? 'Stunde' : 'Stunden'}`;
    this.endSubtitle.setText(`${duration}\n${s.reason ? END_REASONS[s.reason] : ''}`);

    const lines = [
      `📦 Verbrauchte Ressourcen: ${s.resourcesSpent}  (Bewegung ${s.spentMove} · Bearbeitung ${s.spentProcessing})`,
    ];
    if (s.resourcesLost > 0) lines.push(`      zusätzlich ${s.resourcesLost} durch Einschübe verloren`);
    lines.push(
      `🔥 Höchststand an Krisenfeldern: ${s.peakCount} (${s.peakPercent} %) am ${formatGameTime(s.peakHours)}`,
      `✅ Gelöste Krisenfelder: ${s.resolved} von ${s.created} entstandenen`,
      `🗣️ Besprechungen: ${s.briefings} (zusammen ${formatTime(s.briefingSeconds * 1000)} Min.)`
    );
    this.endStats.setText(lines.join('\n'));

    this.endOverlay.setVisible(!this.endOverlayHidden);
  }

  /** Spielprotokoll als JSON-Datei herunterladen (auch während des Spiels möglich) */
  private downloadReport(): void {
    const json = JSON.stringify(this.session.stats.toJSON(), null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    const stamp =
      `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_` +
      `${pad(now.getHours())}-${pad(now.getMinutes())}`;

    const link = document.createElement('a');
    link.href = url;
    link.download = `achtung-krise_${stamp}_${this.session.scenario}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    this.showMessage('📥 Spielprotokoll gespeichert (Ordner „Downloads").');
  }

  private goToMenu(): void {
    if (this.session.phase !== 'ende' && !window.confirm('Laufendes Spiel abbrechen und zum Hauptmenü wechseln?')) {
      return;
    }
    this.scene.start('MenuScene', { scenario: this.scenario });
  }
  /** Höchste vergebene Meldungs-ID */
  private latestMessageId(): number {
    const messages = this.session.messages;
    return messages.length > 0 ? messages[messages.length - 1].id : 0;
  }

  /** Felder in Sichtweite von Einheiten sind aktuell: heller Rahmen */
  private drawSight(): void {
    const g = this.sightGraphics;
    g.clear();
    if (this.session.phase === 'ende') return;

    const points = this.hexPoints();
    g.lineStyle(Math.max(2, HEX_SIZE * 0.07), 0xffffff, 0.75);

    for (const tile of this.session.grid.all()) {
      if (!this.session.isLive(tile)) continue;
      const { x, y } = this.tileToPixel(tile);
      const left = x - HEX_WIDTH / 2;
      const top = y - HEX_SIZE;
      g.beginPath();
      g.moveTo(left + points[0], top + points[1]);
      for (let i = 2; i < points.length; i += 2) g.lineTo(left + points[i], top + points[i + 1]);
      g.closePath();
      g.strokePath();
    }
  }
  private unreadCount(role: RoleId): number {
    const seen = this.seenMessages.get(role) ?? 0;
    return this.session.messagesFor(role).filter((m) => m.id > seen).length;
  }

  // ─── Darstellung aktualisieren ────────────────────────────────

  private refresh(): void {
    const session = this.session;
    const inBriefing = session.phase === 'besprechung';

    // Bei einem Phasenwechsel automatisch die passende Panel-Ansicht zeigen
    if (session.phase !== this.lastPhase) {
      if (session.phase === 'besprechung') this.panelView = 'meldungen';
      else if (session.phase === 'arbeit') this.panelView = 'einsatz';
      this.lastPhase = session.phase;
    }

    // Auswahlen gelten nur in der passenden Phase
    if (session.phase !== 'arbeit') {
      this.selectedUnit = null;
      this.coordinationMode = false;
    }
    if (!inBriefing) this.markerTool = null;
    if (this.selectedUnit?.disabled) this.selectedUnit = null;

    // Neues Lagebild
    if (session.snapshotCount !== this.seenSnapshotCount) {
      this.seenSnapshotCount = session.snapshotCount;
      if (session.lastSnapshotAt !== null) {
        this.showMessage(`🗺️ Neues Lagebild (${formatClock(session.lastSnapshotAt)}): Die Karte zeigt jetzt diesen Stand.`, false, 5000);
      }
    }

    // Neue Meldungen während der laufenden Zeit (Einschübe haben ein eigenes Banner)
    const latest = this.latestMessageId();
    if (latest > this.announcedMessageId) {
      const fresh = session.messages.filter((m) => m.id > this.announcedMessageId && m.source !== 'einschub');
      this.announcedMessageId = latest;
      const roles = [...new Set(fresh.map((m) => ROLES[m.role].name))];
      if (roles.length > 0) this.showMessage(`📨 Neue Meldung für ${roles.join(', ')}`, false, 5000);
    }

    // Neuer Tag: Hinweis anzeigen
    if (this.lastDay !== null && session.day !== this.lastDay) {
      this.lastDay = session.day;
      const parts = [`🌅 Tag ${session.day} beginnt`];
      if (session.resuppliedToday > 0) parts.push(`📦 Nachschub +${session.resuppliedToday}`);
      if (session.unlockedToday > 0) parts.push(`🚒 ${session.unlockedToday} neue Einheiten verfügbar`);
      this.showMessage(parts.join('  ·  '), false, 6000);
    }

    // Neuer Einschub: Banner anzeigen (hat Vorrang vor allen anderen Hinweisen)
    if (session.eventCount !== this.seenEventCount) {
      this.seenEventCount = session.eventCount;
      if (session.lastEventRole) {
        this.showMessage(
          `⚡ EINSCHUB! Neue Meldung für ${ROLES[session.lastEventRole].name}. Unter 📨 Meldungen nachlesen.`,
          true,
          8000
        );
      }
    }

    // Karte
    for (const tile of session.grid.all()) {
      const hex = this.hexes.get(tile)!;
      const icon = this.icons.get(tile)!;
      const markerIcon = this.markerIcons.get(tile)!;
      const crisis = session.visibleCrisis(tile);
      const marker = session.markerOn(tile);

      hex.setFillStyle(crisis ? CRISIS_COLORS[crisis] : TILE_COLORS[tile.type]);
      icon.setText(crisis ? CRISIS_ICONS[crisis] : '');
      // In der Besprechung abgedunkelt: Die Zeit steht still
      hex.setAlpha(inBriefing ? 0.55 : 1);
      icon.setAlpha(inBriefing ? 0.7 : 1);

      if (marker) {
        markerIcon
          .setText(MARKER_INFO[marker.type].icon)
          .setBackgroundColor(cssColor(ROLES[marker.role].color))
          .setVisible(true);
      } else {
        markerIcon.setVisible(false);
      }
    }

    this.layoutUnitTokens();
    this.drawSight();
    this.drawProgressBars();

    // Kopfzeile links: Tag, Szenario und Stand des Lagebilds
    const snapshotInfo = session.lastSnapshotAt === null ? 'noch keins' : formatClock(session.lastSnapshotAt);
    this.statusText.setText(
      `Tag ${session.day}/${CONFIG.maxDays}  |  Szenario: ${SCENARIO_NAMES[session.scenario]}  |  ` +
        `🗺️ Lagebild ${snapshotInfo} · nächstes ${formatClock(session.nextSnapshotAt())}`
    );
    this.updatePhaseText();

    // Kopfzeile rechts: Ressourcen und bekannter Krisenstand
    const total = session.grid.all().length;
    const count = session.visibleCrisisCount();
    const percent = Math.round((count / total) * 100);
    const threshold = Math.round(session.lossThreshold() * 100);
    this.resourceText.setText(
      `📦 ${session.resources} Ressourcen  ·  Nachschub: Tag ${session.nextResupplyDay()}`
    );
    this.crisisText.setText(
      `${session.phase === 'ende' ? 'Krisen' : 'Bekannte Krisen'}: ${count}/${total} (${percent} %) · Niederlage ab ${threshold} %`
    );

    this.refreshPanel();

this.updateEndOverlay();

    if (this.hoveredTile) this.updateInfo(this.hoveredTile);
  }
  private updatePhaseText(): void {
    const session = this.session;
    if (session.phase === 'besprechung') {
      this.phaseText
        .setText(
          `⏸ BESPRECHUNG: Zeit angehalten (noch ${formatTime(session.briefingLeftMs)}). Meldungen teilen, Lagebild erstellen!`
        )
        .setColor('#ffd166');
    } else if (session.phase === 'arbeit') {
      const next =
        session.canStartBriefing() === null
          ? 'Besprechung jetzt möglich [B]'
          : `Nächste Besprechung ab ${formatGameTime(session.nextBriefingAt())}`;
      this.phaseText.setText(`▶ EINSATZ LÄUFT  |  ${next}`).setColor('#7bed9f');
    } else {
      this.phaseText.setText('Spiel beendet').setColor('#ffffff');
    }
  }

  private refreshPanel(): void {
    const role = ROLES[this.activeRole];

    this.roleTitle.setText(role.name).setColor(cssColor(role.color));

    this.einsatzView.setVisible(this.panelView === 'einsatz');
    this.lagebildView.setVisible(this.panelView === 'lagebild');
    this.meldungenView.setVisible(this.panelView === 'meldungen');

    this.refreshEinsatzView();
    this.refreshLagebildView();
    this.refreshMeldungenView(); // markiert Meldungen als gelesen, deshalb vor den Reitern

    // Rollen-Reiter: aktive Rolle in ihrer Farbe, ● bei ungelesenen Meldungen
    this.roleTabs.forEach((tab, index) => {
      const tabRole = ROLES[ROLE_ORDER[index]];
      const active = tabRole.id === this.activeRole;
      const unread = this.unreadCount(tabRole.id) > 0;
      tab.setText(`${tabRole.name}${unread ? ' ●' : ''}`);
      tab.setBackgroundColor(active ? cssColor(tabRole.color) : TAB_COLOR);
      tab.setColor(active ? '#111111' : unread ? '#ffd166' : '#ffffff');
    });

    // Ansichts-Reiter
    this.viewTabs.forEach((tab, view) => {
      const active = view === this.panelView;
      const unread = view === 'meldungen' && this.unreadCount(this.activeRole) > 0;
      tab.setText(`${VIEW_LABELS[view]}${unread ? ' ●' : ''}`);
      tab.setBackgroundColor(active ? '#dddddd' : TAB_COLOR).setColor(active ? '#111111' : unread ? '#ffd166' : '#ffffff');
    });

    this.updateBriefingControls();
  }

  /** Unterer Panelbereich: Besprechung einberufen bzw. zustimmen und beenden */
  private updateBriefingControls(): void {
    const session = this.session;
    const inBriefing = session.phase === 'besprechung';
    const running = session.phase === 'arbeit';

    this.agreementText.setVisible(inBriefing || running);
    this.agreeButton.setVisible(inBriefing);
    this.endBriefingButton.setVisible(inBriefing && this.activeRole === 'stabsleitung');
    this.callBriefingButton.setVisible(running);

    if (inBriefing) {
      const agreed = session.hasAgreed(this.activeRole);
      this.agreementText.setText(
        `Besprechung endet in ${formatTime(session.briefingLeftMs)}  ·  Zustimmung: ${session.agreementCount()}/${ROLE_ORDER.length}`
      );
      this.agreeButton
        .setText(agreed ? '✔ Zugestimmt (zurückziehen)' : 'Besprechung beenden: Zustimmen')
        .setBackgroundColor(agreed ? '#2e8b57' : BUTTON_COLOR);
    } else if (running) {
      const available = session.canStartBriefing() === null;
      this.agreementText.setText(
        available
          ? `Besprechung verfügbar (1x pro ${CONFIG.briefing.cooldownHours} Std., hält die Zeit an)`
          : `Nächste Besprechung ab ${formatGameTime(session.nextBriefingAt())}`
      );
      this.callBriefingButton.setBackgroundColor(available ? BUTTON_COLOR : BUTTON_DISABLED);
    }
  }

  private refreshEinsatzView(): void {
    const session = this.session;
    const role = ROLES[this.activeRole];

    const left = session.abilityCooldownLeft(this.activeRole);
    const state = !role.abilityReady ? '(folgt)' : left > 0 ? `(⏳ ${Math.ceil(left)} Std.)` : '(bereit)';
    const usable = session.canUseAbility(this.activeRole) === null;
    const color = this.coordinationMode ? BUTTON_ACTIVE : usable ? BUTTON_COLOR : BUTTON_DISABLED;
    this.abilityButton.setText(`⭐ ${role.abilityName} ${state}`).setBackgroundColor(color);
    this.abilityText.setText(role.abilityDescription);

    this.updateUnitButtons();

    const moveCost = CONFIG.resources.moveCost;
    const processingCost = CONFIG.resources.processingCost;
    let hint = '';
    if (session.phase === 'besprechung')
      hint = 'Zeit angehalten: Einheiten und Fähigkeiten erst nach der Besprechung. Meldungen und Lagebild über [L].';
    else if (this.coordinationMode) hint = 'Koordination: Klicke auf ein Feld mit Einheiten.  [Esc] Abbrechen';
    else if (this.selectedUnit)
      hint = `Einheit ${this.selectedUnit.number} gewählt: Klicke auf das Zielfeld (kostet ${moveCost}).  [Esc] Abbrechen`;
    else if (session.phase === 'arbeit')
      hint =
        `Einheit wählen, dann Feld anklicken. Bewegen kostet ${moveCost}, Bearbeitungsstart ${processingCost}. ` +
        `Eine Bearbeitung dauert ${CONFIG.units.processingHours} Std.`;
    this.hintText.setText(hint);
  }

  private refreshLagebildView(): void {
    const session = this.session;
    const inBriefing = session.phase === 'besprechung';

    this.markerButtons.forEach((button, index) => {
      const active = this.markerTool === MARKER_ORDER[index];
      button.setBackgroundColor(active ? BUTTON_ACTIVE : inBriefing ? BUTTON_COLOR : BUTTON_DISABLED);
    });

    let markerHint: string;
    if (!inBriefing) markerHint = 'Markierungen sind nur in der Besprechung änderbar. Sie bleiben als Plan sichtbar.';
    else if (this.markerTool)
      markerHint = `${MARKER_INFO[this.markerTool].name}: Klicke auf Felder. Gleiche Markierung erneut = entfernen.  [Esc] Fertig`;
    else markerHint = 'Wähle eine Markierung und klicke auf ein Feld. Alle Rollen sehen alle Markierungen.';
    this.markerHintText.setText(markerHint);

    // Checkliste: offene Aufgaben zuerst, erledigte danach
    const items = [...session.checklist.filter((i) => !i.done), ...session.checklist.filter((i) => i.done)];

    this.checklistRows.forEach((row, index) => {
      const item = items[index];
      row.itemId = item ? item.id : null;
      row.label.setVisible(item !== undefined);
      row.remove.setVisible(item !== undefined && inBriefing);
      if (!item) return;

      const text =
        item.text.length > CHECKLIST_MAX_CHARS ? item.text.slice(0, CHECKLIST_MAX_CHARS - 1) + '…' : item.text;
      row.label
        .setText(`${item.done ? '☑' : '☐'} ${text}`)
        .setColor(item.done ? '#777777' : cssColor(ROLES[item.role].color));
    });

    const shown = Math.min(items.length, CHECKLIST_ROWS);
    const hidden = items.length - CHECKLIST_ROWS;
    let info = '';
    if (items.length === 0) info = inBriefing ? 'Noch keine Aufgaben. Mit „+ Aufgabe" anlegen.' : 'Keine Aufgaben angelegt.';
    else if (hidden > 0) info = `… und ${hidden} weitere`;
    this.checklistInfoText.setText(info).setY(CHECKLIST_TOP + shown * CHECKLIST_ROW_HEIGHT);

    this.addTaskButton.setBackgroundColor(inBriefing ? BUTTON_COLOR : BUTTON_DISABLED);
  }

  private refreshMeldungenView(): void {
    const session = this.session;
    const role = this.activeRole;
    const isStab = role === 'stabsleitung';
    const messages = session.messagesFor(role); // neueste zuerst
    const seenBefore = this.seenMessages.get(role) ?? 0;
    const canExchange = isStab && session.canUseAbility('stabsleitung') === null;
    const bottom = AGREEMENT_Y - 10;

    this.messagesTitle.setText(`Meldungen für ${ROLES[role].name} (${messages.length})`);
    let hint = 'Nur deine Rolle sieht diese Meldungen: Teilt euer Wissen! 📍 anklicken zeigt das Feld.';
    if (isStab) {
      hint +=
        ` ⇄ tauscht eine Meldung gegen +${CONFIG.abilities.reinforcementAmount} Ressourcen ` +
        `(bei laufender Zeit, Abklingzeit ${CONFIG.abilities.cooldownHours} Std.). Die Meldung ist danach weg.`;
    }
    this.messagesHint.setText(hint);

    let y = this.messagesHint.y + this.messagesHint.height + 10;
    let shown = 0;
    let stopped = false;

    this.messageSlots.forEach((slot, index) => {
      const message = messages[index];
      const hide = () => {
        slot.header.setVisible(false);
        slot.body.setVisible(false);
        slot.exchange.setVisible(false);
        slot.messageId = null;
        slot.tile = null;
      };
      if (!message || stopped) {
        hide();
        return;
      }

      const source = SOURCE_INFO[message.source];
      const isNew = message.id > seenBefore;
      slot.header
        .setText(`${isNew ? '● NEU  ' : ''}${source.icon} ${message.title}  ·  ${formatGameTime(message.hours)}`)
        .setColor(source.color)
        .setY(y)
        .setVisible(true);
      slot.body
        .setWordWrapWidth(isStab ? CONTENT_WIDTH - 64 : CONTENT_WIDTH)
        .setText(`${message.tile ? '📍 ' : ''}${message.text}`)
        .setY(y + slot.header.height + 2)
        .setVisible(true);

      const end = slot.body.y + slot.body.height;
      if (end > bottom && shown > 0) {
        hide();
        stopped = true;
        return;
      }

      slot.exchange
        .setY(slot.body.y)
        .setVisible(isStab)
        .setBackgroundColor(canExchange ? BUTTON_COLOR : BUTTON_DISABLED);
      slot.messageId = message.id;
      slot.tile = message.tile;
      y = end + 12;
      shown++;
    });

    const hidden = messages.length - shown;
    let more = '';
    if (messages.length === 0) more = 'Noch keine Meldungen.';
    else if (hidden > 0) more = `… und ${hidden} ältere ${hidden === 1 ? 'Meldung' : 'Meldungen'}`;
    this.messagesMoreText.setText(more).setY(y);

    // Angezeigte Meldungen gelten als gelesen
    if (this.panelView === 'meldungen' && messages.length > 0) {
      this.seenMessages.set(role, Math.max(seenBefore, messages[0].id));
    }
  }

  private updateUnitButtons(): void {
    const units = this.session.unitsOf(this.activeRole);
    this.unitButtons.forEach((button, index) => {
      const unit = units[index];
      const selected = unit === this.selectedUnit;
      const locked = !this.session.isUnitAvailable(unit);
      let background = TAB_COLOR;
      if (selected) background = cssColor(ROLES[unit.role].color);
      else if (unit.disabled) background = '#5a2e2e';
      else if (locked) background = '#26263a';

      button
        .setText(this.unitLabel(unit))
        .setBackgroundColor(background)
        .setColor(selected ? '#111111' : locked ? '#888888' : '#ffffff');
    });
  }

  private unitLabel(unit: Unit): string {
    const session = this.session;
    const name = `Einheit ${unit.number}`;
    if (!session.isUnitAvailable(unit)) return `${name}  🔒\nverfügbar ab ${formatGameTime(unit.availableAt)}`;
    if (!unit.tile) return `${name}\nim Bereitstellungsraum, einsatzbereit`;

    const tile = unit.tile;
    let status: string;

    if (unit.disabled) {
      status = `❌ ausgefallen, noch ${Math.ceil(unit.disabledUntil - session.hours)} Std.`;
    } else if (session.phase === 'besprechung') {
      status = 'Zeit angehalten (Besprechung)';
    } else {
      switch (session.processingStatus(tile)) {
        case 'fehlende-rolle':
          status = 'wartet auf Einheit einer weiteren Rolle';
          break;
        case 'keine-ressourcen':
          status = 'wartet auf Ressource';
          break;
        case 'laeuft':
          status = `bearbeitet ${CRISIS_NAMES[tile.crisis!]}: ${Math.floor(session.progressOf(tile) * 100)} %`;
          break;
        default:
          status = 'einsatzbereit';
      }
    }
    if (unit.coordinated) status += `  ⚡ ${Math.ceil(unit.coordinatedUntil - session.hours)} Std.`;

    return `${name}  ·  Feld (${tile.col}, ${tile.row})\n${status}`;
  }

  private updateInfo(tile: Tile): void {
    const session = this.session;
    const crisis = session.visibleCrisis(tile);
    const live = session.isLive(tile);
    let text =
      `Feld (${tile.col}, ${tile.row})  |  ${TILE_NAMES[tile.type]}  |  ` +
      `Krise: ${crisis ? CRISIS_NAMES[crisis] : 'keine'}`;

    // Woher stammt die Information?
    if (session.phase !== 'ende') {
      const stand = session.lastSnapshotAt === null ? 'kein Lagebild' : `Stand ${formatClock(session.lastSnapshotAt)}`;
      text += live ? '  |  👁️ aktuell' : `  |  🗺️ ${stand}`;
    }

    if (crisis) {
      const required = session.requiredRoles(tile);
      text += `  |  Benötigt ${required} ${required === 1 ? 'Rolle' : 'Rollen'}`;
      // Die Ausbreitung ist nur bei Feldern in Sichtweite bekannt
      if (live && tile.crisis) text += `  |  Ausbreitung in ${Math.ceil(session.hoursUntilSpread(tile))} Std.`;
      const progress = session.progressOf(tile);
      if (progress > 0) text += `  |  Bearbeitung ${Math.floor(progress * 100)} %`;
    }

    const unitCount = session.unitsOn(tile).length;
    if (unitCount > 0) text += `  |  Einheiten: ${unitCount}`;

    const marker = session.markerOn(tile);
    if (marker) {
      const info = MARKER_INFO[marker.type];
      text += `  |  ${info.icon} ${info.name} (${ROLES[marker.role].name})`;
    }

    this.infoText.setText(text);
  }

  // ─── Einheiten, Ausbreitung und Fortschritt zeichnen ──────────

  private createUnitTokens(): void {
    for (const unit of this.session.units) {
      const circle = this.add
        .circle(0, 0, HEX_SIZE * 0.26, ROLES[unit.role].color)
        .setStrokeStyle(2, 0x000000)
        .setDepth(3)
        .setVisible(false)
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => this.onTokenClicked(unit));

      const label = this.add
        .text(0, 0, String(unit.number), {
          fontSize: `${Math.round(HEX_SIZE * 0.32)}px`,
          color: '#000000',
          fontStyle: 'bold',
        })
        .setOrigin(0.5)
        .setDepth(3)
        .setVisible(false);

      this.tokens.set(unit, { circle, label });
    }
  }

  /** Verteilt die Einheiten eines Feldes im Kreis um den Mittelpunkt */
  private layoutUnitTokens(): void {
    const byTile = new Map<Tile, Unit[]>();
    for (const unit of this.session.units) {
      if (!unit.tile) continue;
      const group = byTile.get(unit.tile) ?? [];
      group.push(unit);
      byTile.set(unit.tile, group);
    }

    for (const unit of this.session.units) {
      const { circle, label } = this.tokens.get(unit)!;
      if (!unit.tile) {
        circle.setVisible(false);
        label.setVisible(false);
        continue;
      }

      const group = byTile.get(unit.tile)!;
      const angle = Math.PI / 4 + (group.indexOf(unit) * 2 * Math.PI) / group.length;
      const center = this.tileToPixel(unit.tile);
      const distance = HEX_SIZE * 0.45;
      const x = center.x + distance * Math.cos(angle);
      const y = center.y + distance * Math.sin(angle);

      const selected = unit === this.selectedUnit;
      const alpha = unit.disabled ? 0.35 : 1;
      circle
        .setPosition(x, y)
        .setVisible(true)
        .setAlpha(alpha)
        .setStrokeStyle(selected ? 3 : 2, selected ? 0xffffff : 0x000000);
      label.setPosition(x, y).setVisible(true).setAlpha(alpha);
    }
  }

  /**
   * Ausbreitungsring um jedes Krisensymbol (gelb, kurz vor der Ausbreitung rot)
   * und Bearbeitungsbalken am unteren Feldrand (rot = blockiert)
   */
  /**
   * Ausbreitungsring um Krisensymbole in Sichtweite (gelb, kurz vor der Ausbreitung rot)
   * und Bearbeitungsbalken am unteren Feldrand (rot = blockiert)
   */
  private drawProgressBars(): void {
    const g = this.progressGraphics;
    const sg = this.spreadGraphics;
    g.clear();
    sg.clear();

    const radius = HEX_SIZE * 0.42;
    const ringWidth = Math.max(2, HEX_SIZE * 0.08);

    for (const tile of this.session.grid.all()) {
      if (!this.session.visibleCrisis(tile)) continue;
      const { x, y } = this.tileToPixel(tile);

      // Ausbreitung: nur bekannt, wenn eine Einheit das Feld sieht
      if (tile.crisis && this.session.isLive(tile)) {
        const spread = this.session.spreadProgressOf(tile);
        sg.lineStyle(ringWidth, 0x000000, 0.35).strokeCircle(x, y, radius);
        if (spread > 0) {
          sg.lineStyle(ringWidth, spread > 0.75 ? 0xff4d4d : 0xffd166, 1);
          sg.beginPath();
          sg.arc(x, y, radius, -Math.PI / 2, -Math.PI / 2 + spread * Math.PI * 2);
          sg.strokePath();
        }
      }

      // Bearbeitung
      const status = this.session.processingStatus(tile);
      if (status === 'keine-krise' || status === 'keine-einheiten') continue;

      const width = HEX_SIZE * 0.7;
      const height = Math.max(5, HEX_SIZE * 0.12);
      const left = x - width / 2;
      const top = y + HEX_SIZE * 0.58;
      const blocked = status !== 'laeuft';

      g.fillStyle(0x000000, 0.8).fillRect(left - 1, top - 1, width + 2, height + 2);
      g.fillStyle(blocked ? 0xb33939 : 0x333333).fillRect(left, top, width, height);
      g.fillStyle(0x7bed9f).fillRect(left, top, width * this.session.progressOf(tile), height);
    }
  }

  // ─── Hex-Geometrie ────────────────────────────────────────────

  private tileToPixel(tile: Tile): { x: number; y: number } {
    const rowShift = tile.row % 2 === 1 ? 0.5 : 0;
    return {
      x: MAP_X + HEX_WIDTH * (tile.col + rowShift) + HEX_WIDTH / 2,
      y: MAP_Y + HEX_SIZE * 1.5 * tile.row + HEX_SIZE,
    };
  }

  private hexPoints(): number[] {
    const points: number[] = [];
    for (let i = 0; i < 6; i++) {
      const angle = Phaser.Math.DegToRad(60 * i - 30);
      points.push(HEX_WIDTH / 2 + HEX_SIZE * Math.cos(angle));
      points.push(HEX_SIZE + HEX_SIZE * Math.sin(angle));
    }
    return points;
  }

  private drawTile(tile: Tile): void {
    const { x, y } = this.tileToPixel(tile);
    const points = this.hexPoints();

    const hex = this.add.polygon(x, y, points, TILE_COLORS[tile.type]);
    hex.setStrokeStyle(1, 0x000000, 0.5);
    hex.setInteractive(new Phaser.Geom.Polygon(points), Phaser.Geom.Polygon.Contains);

    const icon = this.add
      .text(x, y, '', { fontSize: `${Math.round(HEX_SIZE * 0.65)}px` })
      .setOrigin(0.5)
      .setDepth(2);

    // Markierung am oberen Feldrand, Hintergrund in der Farbe der markierenden Rolle
    const markerIcon = this.add
      .text(x, y - HEX_SIZE * 0.52, '', {
        fontSize: `${Math.round(HEX_SIZE * 0.6)}px`,
        padding: { x: 3, y: 2 },
      })
      .setOrigin(0.5)
      .setDepth(2.5)
      .setVisible(false);

    hex.on('pointerover', () => {
      hex.setStrokeStyle(3, 0xffffff);
      hex.setDepth(1);
      this.hoveredTile = tile;
      this.updateInfo(tile);
    });

    hex.on('pointerout', () => {
      hex.setStrokeStyle(1, 0x000000, 0.5);
      hex.setDepth(0);
      this.hoveredTile = null;
    });

    hex.on('pointerdown', () => this.onTileClicked(tile));

    this.hexes.set(tile, hex);
    this.icons.set(tile, icon);
    this.markerIcons.set(tile, markerIcon);
  }
}