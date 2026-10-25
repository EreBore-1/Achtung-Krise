import { CONFIG } from '../config';
import type { RoleId } from './types';

export interface RoleInfo {
  id: RoleId;
  name: string;
  color: number;
  abilityName: string;
  abilityDescription: string;
  /** false = Fähigkeit wird erst in einer späteren Etappe freigeschaltet */
  abilityReady: boolean;
}

const speedPercent = Math.round((CONFIG.units.coordinationSpeed - 1) * 100);
const bonusPercent = Math.round(CONFIG.abilities.informThresholdBonus * 100);
const reinforcement = CONFIG.abilities.reinforcementAmount;
const cooldown = CONFIG.abilities.cooldownHours;
const coordinationHours = CONFIG.units.coordinationHours;

export const ROLES: Record<RoleId, RoleInfo> = {
  stabsleitung: {
    id: 'stabsleitung',
    name: 'Stabsleitung',
    color: 0xf9ca24,
    abilityName: 'Verstärkung anfordern',
    abilityDescription:
      `Tauscht eine eigene Meldung gegen +${reinforcement} Gemeinschafts-Ressourcen. ` +
      `Die Meldung ist danach weg. Abklingzeit ${cooldown} Std. ` +
      `Sonderrecht: Kann die Besprechung beenden.`,
    abilityReady: true,
  },
  buma: {
    id: 'buma',
    name: 'BuMa',
    color: 0xe056fd,
    abilityName: 'Bevölkerung informieren',
    abilityDescription:
      `Die Niederlage tritt erst bei ${bonusPercent} % mehr Krisenfeldern ein. ` +
      `Abklingzeit ${cooldown} Std.`,
    abilityReady: true,
  },
  einsatzleitung: {
    id: 'einsatzleitung',
    name: 'Einsatzleitung',
    color: 0x22d3ee,
    abilityName: 'Koordination',
    abilityDescription:
      `Verbindungsperson. Alle Einheiten auf einem gewählten Feld arbeiten ` +
      `${coordinationHours} Std. lang ${speedPercent} % schneller. Abklingzeit ${cooldown} Std.`,
    abilityReady: true,
  },
};

export const ROLE_ORDER: RoleId[] = ['stabsleitung', 'buma', 'einsatzleitung'];