import { UpgradesState, UpgradeMeta } from '../types/game';

const BEST_SCORE_KEY = 'bb_best_round';
const UPGRADE_POINTS_KEY = 'bb_upgrade_points';
const UPGRADES_KEY = 'bb_upgrades';

export const UPGRADES_CONFIG: UpgradeMeta[] = [
  {
    key: 'bottomShield',
    name: 'ボトムシールド',
    description: '画面下に壁と同じ反射板を設置。レベルに応じた回数耐久し跳ね返したのち消滅する。',
    baseCost: 7,
    growthRate: 1.35,
  },
  {
    key: 'power',
    name: '弾幕はパワー',
    description: 'ボールのパワー+1。ブロックに与えるダメージが1増加する。',
    baseCost: 50,
    growthRate: 1.55,
  },
  {
    key: 'brain',
    name: '弾幕はブレイン',
    description: '10連破ごとにランダムなブロックのないスペースにボール+1のアイテムを生成する。',
    baseCost: 35,
    growthRate: 1.45,
  },
  {
    key: 'ghostBall',
    name: 'ゴーストボール',
    description: '各ボール発射時にレベルごとに+0.05%で貫通弾になる。ブロックにダメージを与えつつ跳ね返らず通過。',
    baseCost: 5,
    growthRate: 1.35,
  },
  {
    key: 'bombBox',
    name: '爆弾BOX',
    description: 'レベルごとに+0.5%でブロック破壊時に爆発。隣接ブロックに初期耐久値分のダメージを与える。',
    baseCost: 5,
    growthRate: 1.35,
  },
  {
    key: 'fortune',
    name: '幸運',
    description: 'もともとの自然発生するボール+1アイテムの出現率がレベルごとに+2.5%増加。',
    baseCost: 5,
    growthRate: 1.35,
  },
  {
    key: 'durability',
    name: '耐久力',
    description: '残機が+1。ラインをはみ出したブロックの数だけ残機を消費して生き残る。',
    baseCost: 75,
    growthRate: 1.65,
  },
  {
    key: 'perfectGame',
    name: 'パーフェクトゲーム',
    description: '全消し（パーフェクト）時のボールボーナス。Lv.0で1球、Lv.1で2球…と増加。',
    baseCost: 15,
    growthRate: 1.40,
  },
  {
    key: 'chaosBounce',
    name: '乱反射',
    description: 'ボールが跳ね返る時、レベルごとに+0.05%の確率でランダムな方向に跳ね返る。',
    baseCost: 10,
    growthRate: 1.35,
  },
];

export const DEFAULT_UPGRADES: UpgradesState = {
  bottomShield: 0,
  power: 0,
  brain: 0,
  ghostBall: 0,
  bombBox: 0,
  fortune: 0,
  durability: 0,
  perfectGame: 0,
  chaosBounce: 0,
};

export function getBestScore(): number {
  try {
    const val = localStorage.getItem(BEST_SCORE_KEY);
    if (!val) return 0;
    const parsed = parseInt(val, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

export function saveBestScore(score: number): boolean {
  try {
    const current = getBestScore();
    if (score > current) {
      localStorage.setItem(BEST_SCORE_KEY, String(score));
      return true;
    }
  } catch {}
  return false;
}

export function getUpgradePoints(): number {
  try {
    const val = localStorage.getItem(UPGRADE_POINTS_KEY);
    return val ? parseInt(val, 10) : 0;
  } catch {
    return 0;
  }
}

export function addUpgradePoints(pts: number): number {
  try {
    const current = getUpgradePoints();
    const updated = Math.max(0, current + pts);
    localStorage.setItem(UPGRADE_POINTS_KEY, String(updated));
    return updated;
  } catch {
    return 0;
  }
}

export function getUpgrades(): UpgradesState {
  try {
    const raw = localStorage.getItem(UPGRADES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_UPGRADES, ...parsed };
    }
  } catch {}
  return { ...DEFAULT_UPGRADES };
}

export function saveUpgrades(upgrades: UpgradesState) {
  try {
    localStorage.setItem(UPGRADES_KEY, JSON.stringify(upgrades));
  } catch {}
}

export function getUpgradeCost(key: keyof UpgradesState, currentLevel: number): number {
  const meta = UPGRADES_CONFIG.find((u) => u.key === key);
  if (!meta) return 10;
  return Math.max(1, Math.round(meta.baseCost * Math.pow(meta.growthRate, currentLevel)));
}

export function buyUpgrade(key: keyof UpgradesState): { success: boolean; newPoints: number; newLevel: number } {
  const upgrades = getUpgrades();
  const currentLvl = upgrades[key];
  const cost = getUpgradeCost(key, currentLvl);
  const currentPts = getUpgradePoints();

  if (currentPts < cost) {
    return { success: false, newPoints: currentPts, newLevel: currentLvl };
  }

  const newPts = currentPts - cost;
  const newLvl = currentLvl + 1;
  upgrades[key] = newLvl;

  try {
    localStorage.setItem(UPGRADE_POINTS_KEY, String(newPts));
    localStorage.setItem(UPGRADES_KEY, JSON.stringify(upgrades));
  } catch {}

  return { success: true, newPoints: newPts, newLevel: newLvl };
}

export function refundAllUpgrades(): { refundedPoints: number } {
  const upgrades = getUpgrades();
  let totalRefund = 0;

  for (const meta of UPGRADES_CONFIG) {
    const lvl = upgrades[meta.key];
    for (let l = 0; l < lvl; l++) {
      totalRefund += getUpgradeCost(meta.key, l);
    }
  }

  const currentPts = getUpgradePoints();
  const finalPts = currentPts + totalRefund;

  try {
    localStorage.setItem(UPGRADE_POINTS_KEY, String(finalPts));
    localStorage.setItem(UPGRADES_KEY, JSON.stringify(DEFAULT_UPGRADES));
  } catch {}

  return { refundedPoints: totalRefund };
}

export function resetAllExceptBest(): void {
  try {
    localStorage.setItem(UPGRADE_POINTS_KEY, '0');
    localStorage.setItem(UPGRADES_KEY, JSON.stringify(DEFAULT_UPGRADES));
  } catch {}
}
