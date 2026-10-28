import Phaser from 'phaser';
import { CONFIG } from '../config';
import type { Scenario } from '../model/types';

interface ScenarioInfo {
  id: Scenario;
  icon: string;
  name: string;
  description: string;
  color: number;
}

const SCENARIOS: ScenarioInfo[] = [
  {
    id: 'waldbrand',
    icon: '🔥',
    name: 'Waldbrand',
    description: 'Ein Feuer bricht in einem Waldgebiet aus und greift auf das Umland über. Flüsse halten es auf.',
    color: 0xe8572a,
  },
  {
    id: 'hochwasser',
    icon: '🌊',
    name: 'Hochwasser',
    description: 'Ein Fluss tritt über die Ufer. Das Wasser bedroht alle Felder entlang des Flusslaufs.',
    color: 0x4a90d9,
  },
];

const BUTTON_COLOR = '#3a6ea5';
const BUTTON_HOVER = '#4f8fd1';
const CARD_WIDTH = 320;
const CARD_HEIGHT = 170;

interface ScenarioCard {
  box: Phaser.GameObjects.Rectangle;
  info: ScenarioInfo;
}

export class MenuScene extends Phaser.Scene {
  private selected: Scenario = 'waldbrand';
  private cards: ScenarioCard[] = [];
  private messageText!: Phaser.GameObjects.Text;
  private messageTimer?: Phaser.Time.TimerEvent;

  constructor() {
    super('MenuScene');
  }

  init(data: { scenario?: Scenario }): void {
    if (data.scenario) this.selected = data.scenario;
    this.cards = [];
    this.messageTimer = undefined;
  }

  create(): void {
    const { width, height } = this.scale;
    const cx = width / 2;
    const cy = height / 2;

    // Titel
    this.add
      .text(cx, cy - 280, 'ACHTUNG KRISE', { fontSize: '64px', fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(0.5);
    this.add
      .text(cx, cy - 225, 'Kooperatives Krisenmanagement  ·  Prototyp, Iteration 2', {
        fontSize: '18px',
        color: '#aaaaaa',
      })
      .setOrigin(0.5);

    // Szenario-Auswahl
    this.add
      .text(cx, cy - 170, 'Szenario wählen  [1] [2]', { fontSize: '18px', color: '#ffd166', fontStyle: 'bold' })
      .setOrigin(0.5);

    const gap = 30;
    SCENARIOS.forEach((info, index) => {
      const x = cx - CARD_WIDTH - gap / 2 + index * (CARD_WIDTH + gap);
      const y = cy - 140;
      const box = this.add
        .rectangle(x, y, CARD_WIDTH, CARD_HEIGHT, 0x2a2a3d)
        .setOrigin(0)
        .setInteractive({ useHandCursor: true })
        .on('pointerdown', () => this.select(info.id));
      this.add.text(x + CARD_WIDTH / 2, y + 18, info.icon, { fontSize: '40px' }).setOrigin(0.5, 0);
      this.add
        .text(x + CARD_WIDTH / 2, y + 72, info.name, { fontSize: '22px', fontStyle: 'bold', color: '#ffffff' })
        .setOrigin(0.5, 0);
      this.add.text(x + 16, y + 106, info.description, {
        fontSize: '13px',
        color: '#cccccc',
        align: 'center',
        fixedWidth: CARD_WIDTH - 32,
        wordWrap: { width: CARD_WIDTH - 32 },
      });
      this.cards.push({ box, info });
    });
    this.refreshCards();

    // Knöpfe
    this.makeButton(cx, cy + 75, '▶  Spiel starten  [Enter]', '22px', () => this.startGame());
    this.makeButton(cx, cy + 135, '⚙️  Szenario-Einstellungen', '16px', () =>
      this.showMessage('⚙️ Die Szenario-Einstellungen folgen in einer späteren Version.')
    );

    // Kurzinfo zu den Regeln
    const threshold = Math.round(CONFIG.lossThreshold * 100);
    const dayLength = 24 * CONFIG.time.secondsPerHour;
    this.add
      .text(
        cx,
        cy + 195,
        `Ziel: Haltet die Krise ${CONFIG.maxDays} Tage lang unter ${threshold} % der Felder oder bearbeitet alle Krisenfelder.\n` +
          `1 Spieltag = ${dayLength} Sek.  ·  Besprechung ${CONFIG.briefing.seconds} Sek., 1x pro ${CONFIG.briefing.cooldownHours} Std.  ·  ` +
          `Rollen: Stabsleitung, BuMa, Einsatzleitung`,
        { fontSize: '14px', color: '#999999', align: 'center', lineSpacing: 6 }
      )
      .setOrigin(0.5, 0);

    this.messageText = this.add.text(cx, cy + 255, '', { fontSize: '16px', color: '#7bed9f' }).setOrigin(0.5, 0);

    this.add.text(16, height - 24, '[F11] Vollbild', { fontSize: '13px', color: '#666666' });

    // Tastatur
    const keyboard = this.input.keyboard!;
    keyboard.on('keydown-ONE', () => this.select('waldbrand'));
    keyboard.on('keydown-TWO', () => this.select('hochwasser'));
    keyboard.on('keydown-ENTER', () => this.startGame());
    keyboard.on('keydown-SPACE', () => this.startGame());

    // Fenstergröße geändert: Menü neu aufbauen, Auswahl behalten
    const onResize = () => this.scene.restart({ scenario: this.selected });
    this.scale.on(Phaser.Scale.Events.RESIZE, onResize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, onResize));
  }

  private select(scenario: Scenario): void {
    this.selected = scenario;
    this.refreshCards();
  }

  private refreshCards(): void {
    for (const { box, info } of this.cards) {
      const active = info.id === this.selected;
      box.setFillStyle(active ? 0x3a3a58 : 0x2a2a3d);
      box.setStrokeStyle(active ? 4 : 1, active ? info.color : 0x44445a);
    }
  }

  private startGame(): void {
    this.scene.start('MapScene', { scenario: this.selected });
  }

  private makeButton(x: number, y: number, label: string, fontSize: string, onClick: () => void): Phaser.GameObjects.Text {
    const button = this.add
      .text(x, y, label, {
        fontSize,
        color: '#ffffff',
        backgroundColor: BUTTON_COLOR,
        padding: { x: 18, y: 10 },
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    button
      .on('pointerover', () => button.setBackgroundColor(BUTTON_HOVER))
      .on('pointerout', () => button.setBackgroundColor(BUTTON_COLOR))
      .on('pointerdown', onClick);
    return button;
  }

  private showMessage(text: string): void {
    this.messageText.setText(text);
    this.messageTimer?.remove();
    this.messageTimer = this.time.delayedCall(4000, () => this.messageText.setText(''));
  }
}