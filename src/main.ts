import Phaser from 'phaser';
import { MenuScene } from './scenes/MenuScene';
import { MapScene } from './scenes/MapScene';

/** Darunter wird das Spiel verkleinert statt abgeschnitten */
const MIN_WIDTH = 1280;
const MIN_HEIGHT = 720;

/**
 * Spielgröße passend zum Browserfenster:
 * Großes Fenster = mehr Platz, kleines Fenster = alles wird verkleinert.
 */
function gameSize(): { width: number; height: number } {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const scale = Math.min(1, width / MIN_WIDTH, height / MIN_HEIGHT);
  return { width: Math.round(width / scale), height: Math.round(height / scale) };
}

const initial = gameSize();

const game = new Phaser.Game({
  type: Phaser.AUTO,
  width: initial.width,
  height: initial.height,
  parent: 'game',
  backgroundColor: '#1d1d2b',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  // Die erste Szene in der Liste startet automatisch
  scene: [MenuScene, MapScene],
});

// Bei Größenänderung kurz warten, bis das Ziehen am Fensterrand beendet ist
let resizeTimer: number | undefined;
window.addEventListener('resize', () => {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    const size = gameSize();
    game.scale.setGameSize(size.width, size.height);
  }, 200);
});