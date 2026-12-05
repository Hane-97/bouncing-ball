export interface Brick {
  id: string;
  row: number; // 0 to 9
  col: number; // 0 to 6
  maxHp: number;
  hp: number;
}

export interface Item {
  id: string;
  row: number;
  col: number;
}

export interface Ball {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  active: boolean;
  returned: boolean;
  isGhost?: boolean;
  insideBricks?: Set<string>;
}

export interface Particle {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

export interface FloaterText {
  id: string;
  text: string;
  x: number;
  y: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface UpgradesState {
  bottomShield: number; // Level (0 = none, 1 = 1 bounce, 2 = 2 bounces...)
  power: number; // Level (0 = power 1, 1 = power 2...)
  brain: number; // Level (0 = none, 1 = 1 item per 10 combo...)
  ghostBall: number; // Level (0 = 0%, +0.05% per level)
  bombBox: number; // Level (0 = 0%, +0.5% per level)
  fortune: number; // Level (0 = 0%, +2.5% per level)
  durability: number; // Level (0 = 0 extra lives, 1 = 1 life...)
  perfectGame: number; // Level (0 = none, +1 ball per level on perfect clear)
  chaosBounce: number; // Level (0 = 0%, +0.05% per level to bounce randomly)
}

export interface UpgradeMeta {
  key: keyof UpgradesState;
  name: string;
  description: string;
  baseCost: number;
  growthRate: number;
}
