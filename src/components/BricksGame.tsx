import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { sound } from '../utils/audio';
import {
  getBestScore,
  saveBestScore,
  getUpgrades,
  getUpgradePoints,
  addUpgradePoints,
  resetAllExceptBest,
  DEFAULT_UPGRADES,
} from '../utils/storage';
import { UpgradesState } from '../types/game';
import { UpgradesModal } from './UpgradesModal';
import { PWAInstallButton } from './PWAInstallButton';
import { OfflineIndicator } from './OfflineIndicator';

const FIELD_WIDTH = 360;
const FIELD_HEIGHT = 560;
const COLS = 7;
const ROWS = 10;
const BRICK_SIZE = (328 - 6 * (COLS - 1)) / COLS; // 41.714285714285715
const CELL_STEP = BRICK_SIZE + 6; // 47.714285714285715 (Exact 6px gap!)
const DANGER_LINE_Y = 54 + (ROWS - 1) * CELL_STEP; // 483.42857
const LAUNCH_FLOOR_Y = FIELD_HEIGHT - 28; // 532
const RETURN_Y = LAUNCH_FLOOR_Y + 4.5; // 536.5
const BALL_SPEED = 400; // px/sec
const BALL_RADIUS = 4.5;
const SUB_STEP_DIST = 5;

// Color tiers based on hp / round ratio
const COLOR_MAP: Record<string, string> = {
  teal: '#2bb3a8',
  green: '#2f9e4f',
  amber: '#f0b429',
  red: '#d6452f',
  indigo: '#4b4fd1',
};

const COLOR_TIERS = [
  { maxRatio: 0.34, tier: 'teal' },
  { maxRatio: 0.67, tier: 'green' },
  { maxRatio: 1.0, tier: 'amber' },
  { maxRatio: 1.5, tier: 'red' },
];

const COMBO_COLORS = ['#f8fafc', '#fde68a', '#fdba74', '#f9a8d4'];
const STAR_THRESHOLDS = [10, 25, 50];

interface BrickData {
  id: string;
  row: number;
  col: number;
  hp: number;
  maxHp: number;
}

interface ItemData {
  id: string;
  row: number;
  col: number;
}

interface BallData {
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

interface ParticleData {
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

interface FloaterText {
  id: string;
  text: string;
  x: number;
  y: number;
  color: string;
  life: number;
  maxLife: number;
}

export const BricksGame: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [round, setRound] = useState<number>(1);
  const [ballCount, setBallCount] = useState<number>(1);
  const [collectedBalls, setCollectedBalls] = useState<number>(0);
  const [safeRows, setSafeRows] = useState<number>(9);
  const [bestRound, setBestRound] = useState<number>(getBestScore());
  const [phase, setPhase] = useState<'aiming' | 'launching' | 'gameover'>('aiming');
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isFast, setIsFast] = useState<boolean>(false);
  const [aimAngle, setAimAngle] = useState<number>(0); // -73 to 73
  const [isMuted, setIsMuted] = useState<boolean>(sound.getMuted());
  const [isWarning, setIsWarning] = useState<boolean>(false);

  // Upgrade state
  const [showUpgradesModal, setShowUpgradesModal] = useState<boolean>(false);
  const [upgradePoints, setUpgradePoints] = useState<number>(getUpgradePoints());
  const [upgrades, setUpgrades] = useState<UpgradesState>(getUpgrades());
  const [shieldCharges, setShieldCharges] = useState<number>(0);
  const [lives, setLives] = useState<number>(0);

  // Result dialog state
  const [showResult, setShowResult] = useState<boolean>(false);
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [resultStats, setResultStats] = useState<{
    finalRound: number;
    prevBest: number;
    best: number;
    maxChain: number;
    destroyedBricks: number;
    ballCount: number;
    stars: number;
  } | null>(null);

  // High-performance physics state ref
  const stateRef = useRef({
    phase: 'aiming' as 'aiming' | 'launching' | 'gameover',
    paused: false,
    round: 1,
    ballCount: 1,
    originX: 180,
    firstReturnX: null as number | null,
    aimDirection: { x: 0, y: -1 } as { x: number; y: number } | null,
    bricks: [] as BrickData[],
    items: [] as ItemData[],
    balls: [] as BallData[],
    particles: [] as ParticleData[],
    floaters: [] as FloaterText[],
    hitFlashes: {} as Record<string, number>,
    banner: null as { text: string; color: string; life: number; maxLife: number } | null,
    shake: 0,
    pendingBalls: 0,
    launchedBalls: 0,
    collectedBalls: 0,
    destroyedBricks: 0,
    turnChain: 0,
    maxChain: 0,
    turnElapsedMs: 0,
    isFast: false,
    lastLaunchAt: 0,
    activePointerId: null as number | null,
    upgrades: getUpgrades(),
    shieldCharges: 0,
    lives: 0,
    hasAwardedPerfectThisTurn: false,
    initialBest: getBestScore(),
  });

  // Base HP formula scaling smoothly from 1 to 500
  const getBaseHp = (r: number): number => {
    if (r <= 50) return r;
    const over50 = r - 50;
    // Quadratic scaling for high floors
    return r + Math.round(over50 * 1.6 + Math.pow(over50 * 0.12, 2));
  };

  const getTier = (hp: number, r: number) => {
    const base = Math.max(1, getBaseHp(r));
    const ratio = hp / base;
    return COLOR_TIERS.find((t) => ratio <= t.maxRatio)?.tier ?? 'indigo';
  };

  const getComboTier = (chain: number) => {
    return chain >= 10 ? 3 : chain >= 6 ? 2 : chain >= 3 ? 1 : 0;
  };

  const getCellCenter = (row: number, col: number) => ({
    x: 16 + col * CELL_STEP + BRICK_SIZE / 2,
    y: 54 + row * CELL_STEP + BRICK_SIZE / 2,
  });

  const getBrickRect = (row: number, col: number) => ({
    x: 16 + col * CELL_STEP,
    y: 54 + row * CELL_STEP,
    width: BRICK_SIZE,
    height: BRICK_SIZE,
  });

  const calcSafeRows = (bricks: BrickData[]) => {
    return bricks.reduce((min, b) => Math.max(0, Math.min(min, ROWS - 1 - b.row)), ROWS - 1);
  };

  // 乱反射 (Chaos Bounce): レベルごとに+0.05%でランダムな方向に跳ね返る
  const checkAndApplyChaosBounce = (
    ball: BallData,
    nx: number,
    ny: number,
    s: typeof stateRef.current
  ): boolean => {
    if (s.upgrades.chaosBounce > 0 && Math.random() < s.upgrades.chaosBounce * 0.0005) {
      const baseAngle = Math.atan2(ny, nx);
      // 接触面の法線方向を基準にランダムな角度（約±74度）へ跳ね返る
      const spread = (Math.random() - 0.5) * (Math.PI * 0.82);
      const angle = baseAngle + spread;
      let vx = Math.cos(angle) * BALL_SPEED;
      let vy = Math.sin(angle) * BALL_SPEED;
      if (Math.abs(vy) < 40) {
        vy = (vy >= 0 ? 1 : -1) * 40;
        const rem = Math.max(0, BALL_SPEED * BALL_SPEED - vy * vy);
        vx = (vx >= 0 ? 1 : -1) * Math.sqrt(rem);
      }
      ball.vx = vx;
      ball.vy = vy;

      // 乱反射時のエフェクト演出
      s.particles.push({
        id: `chaos-${Date.now()}-${Math.random()}`,
        x: ball.x,
        y: ball.y,
        vx: (Math.random() - 0.5) * 80,
        vy: (Math.random() - 0.5) * 80,
        color: '#c084fc',
        life: 0.35,
        maxLife: 0.35,
        size: 3,
      });
      return true;
    }
    return false;
  };

  // Generate new row (Supports 1 up to 500+ floors)
  const spawnRow = useCallback((currentRound: number) => {
    const s = stateRef.current;
    const cols = [0, 1, 2, 3, 4, 5, 6];
    const passThroughCol = Math.floor(Math.random() * cols.length);
    const available = cols.filter((c) => c !== passThroughCol);

    // Difficulty scaling: Rounds 1-50 original baseline. Past round 50 up to 500 floors
    let numBricks: number;
    const baseHp = getBaseHp(currentRound);

    let doubleChance = 0;
    let tripleChance = 0;
    let quadChance = 0;
    let pentaChance = 0;

    if (currentRound <= 50) {
      // 1-50: 2-4 bricks, double HP up to 35%
      numBricks = Math.max(1, Math.min(available.length - 1, 2 + Math.floor(Math.random() * 3)));
      doubleChance = currentRound >= 6 ? Math.min(0.35, (currentRound - 4) / 60) : 0;
    } else {
      const over50 = currentRound - 50;

      // Density: 2-5 bricks (up to 5, reserving 1 gap for passage & 1 slot for +1 ball item)
      const minB = currentRound > 200 ? 3 : 2;
      const maxB = Math.min(available.length - 1, 3 + Math.floor(Math.min(2, over50 / 25)));
      numBricks = Math.max(
        minB,
        Math.min(available.length - 1, minB + Math.floor(Math.random() * (maxB - minB + 1)))
      );

      // Multiplier tiers: progressively unlock x2, x3, x4, x5 blocks through 500 floors
      doubleChance = Math.min(0.55, 0.35 + over50 * 0.001);
      tripleChance = over50 >= 15 ? Math.min(0.30, (over50 - 15) * 0.003) : 0;
      quadChance = over50 >= 100 ? Math.min(0.20, (over50 - 100) * 0.0015) : 0;
      pentaChance = over50 >= 250 ? Math.min(0.12, (over50 - 250) * 0.001) : 0;
    }

    const newBricks: BrickData[] = [];

    for (let i = 0; i < numBricks; i++) {
      if (available.length <= 1) break;
      const idx = Math.floor(Math.random() * available.length);
      const [col] = available.splice(idx, 1);

      // Roll HP multiplier tier
      const roll = Math.random();
      let mult = 1;
      if (pentaChance > 0 && roll < pentaChance) {
        mult = 5;
      } else if (quadChance > 0 && roll < pentaChance + quadChance) {
        mult = 4;
      } else if (tripleChance > 0 && roll < pentaChance + quadChance + tripleChance) {
        mult = 3;
      } else if (doubleChance > 0 && roll < pentaChance + quadChance + tripleChance + doubleChance) {
        mult = 2;
      }

      const hp = baseHp * mult;
      newBricks.push({
        id: `brick-r${currentRound}-c${col}-${Date.now()}-${i}`,
        row: 0,
        col: col,
        hp: hp,
        maxHp: hp,
      });
    }

    // 難易度が上がるほど自然発生する+1アイテムの出現率をごくわずかずつ低下（500層でも約55%を維持）
    const naturalItemChance = Math.max(0.55, 1.0 - Math.max(0, currentRound - 1) * 0.0009);
    let itemCol: number | undefined;
    if (Math.random() < naturalItemChance && available.length > 0) {
      itemCol = available[Math.floor(Math.random() * available.length)];
      if (itemCol !== undefined) {
        s.items.push({
          id: `item-r${currentRound}-c${itemCol}-${Date.now()}`,
          row: 0,
          col: itemCol,
        });
      }
    }

    // 幸運 (Fortune): もともとの自然発生するボール+1アイテムの出現率が+2.5%
    if (s.upgrades.fortune > 0 && available.length > 0) {
      const fortuneChance = s.upgrades.fortune * 0.025;
      if (Math.random() < fortuneChance) {
        const extraCol = available[Math.floor(Math.random() * available.length)];
        if (extraCol !== undefined && extraCol !== itemCol) {
          s.items.push({
            id: `item-fortune-r${currentRound}-c${extraCol}-${Date.now()}`,
            row: 0,
            col: extraCol,
          });
        }
      }
    }

    s.bricks.push(...newBricks);
    const sr = calcSafeRows(s.bricks);
    setSafeRows(sr);
    setIsWarning(sr <= 1);
  }, []);

  // Initialize fresh game with current upgrades
  const restartGame = useCallback(() => {
    const s = stateRef.current;
    const currentUp = getUpgrades();
    s.upgrades = currentUp;
    s.shieldCharges = currentUp.bottomShield;
    s.lives = currentUp.durability;
    setUpgrades(currentUp);
    setShieldCharges(currentUp.bottomShield);
    setLives(currentUp.durability);
    setUpgradePoints(getUpgradePoints());

    s.phase = 'aiming';
    s.paused = false;
    s.round = 1;
    s.ballCount = 1;
    s.originX = 180;
    s.firstReturnX = null;
    s.aimDirection = { x: 0, y: -1 };
    s.bricks = [];
    s.items = [];
    s.balls = [];
    s.particles = [];
    s.floaters = [];
    s.hitFlashes = {};
    s.banner = null;
    s.shake = 0;
    s.pendingBalls = 0;
    s.launchedBalls = 0;
    s.collectedBalls = 0;
    s.destroyedBricks = 0;
    s.turnChain = 0;
    s.maxChain = 0;
    s.turnElapsedMs = 0;
    s.isFast = false;
    s.lastLaunchAt = 0;
    s.hasAwardedPerfectThisTurn = false;
    s.initialBest = getBestScore();

    setRound(1);
    setBallCount(1);
    setCollectedBalls(0);
    setPhase('aiming');
    setIsPaused(false);
    setIsFast(false);
    setAimAngle(0);
    setShowResult(false);

    spawnRow(1);
  }, [spawnRow]);

  useEffect(() => {
    restartGame();
  }, [restartGame]);

  // Ray marching for trajectory
  const marchRay = (
    start: { x: number; y: number },
    dir: { x: number; y: number },
    obstacles: Array<{ x: number; y: number; width: number; height: number }>
  ) => {
    let curr = { ...start };
    const step = 4;
    const maxSteps = Math.ceil(FIELD_HEIGHT / step);

    for (let s = 0; s < maxSteps; s++) {
      const prev = { ...curr };
      curr.x += dir.x * step;
      curr.y += dir.y * step;

      // Wall bounds
      if (curr.x - 4.5 <= 0 || curr.x + 4.5 >= FIELD_WIDTH || curr.y - 4.5 <= 0) {
        return {
          x: Math.min(FIELD_WIDTH - 4.5, Math.max(4.5, curr.x)),
          y: Math.max(4.5, curr.y),
        };
      }
      if (dir.y > 0 && curr.y + 4.5 >= RETURN_Y) {
        return { x: curr.x, y: RETURN_Y - 4.5 };
      }

      // Check obstacle hit
      for (const b of obstacles) {
        const left = b.x - 4.5;
        const right = b.x + b.width + 4.5;
        const top = b.y - 4.5;
        const bottom = b.y + b.height + 4.5;
        if (curr.x >= left && curr.x <= right && curr.y >= top && curr.y <= bottom) {
          return prev;
        }
      }
    }
    return curr;
  };

  const getAimPoints = (
    origin: { x: number; y: number },
    dir: { x: number; y: number },
    bricks: BrickData[]
  ) => {
    const obstacles = bricks.map((b) => getBrickRect(b.row, b.col));
    const pts = [origin];
    const hit1 = marchRay(origin, dir, obstacles);
    pts.push(hit1);

    const hitSide = hit1.x <= 5 || hit1.x >= FIELD_WIDTH - 5;
    const hitTop = hit1.y <= 5;
    if (hitSide || hitTop) {
      const refDir = { x: hitSide ? -dir.x : dir.x, y: hitTop ? -dir.y : dir.y };
      pts.push(marchRay(hit1, refDir, obstacles));
    }
    return pts;
  };

  // Launch balls
  const launch = useCallback(() => {
    const s = stateRef.current;
    if (s.phase !== 'aiming' || !s.aimDirection || s.paused) return;

    sound.playLaunch();
    s.phase = 'launching';
    setPhase('launching');
    s.pendingBalls = s.ballCount;
    s.launchedBalls = 0;
    s.firstReturnX = null;
    s.balls = [];
    s.lastLaunchAt = 0;
    s.turnChain = 0;
    s.turnElapsedMs = 0;
    s.isFast = false;
    s.hasAwardedPerfectThisTurn = false;
    setIsFast(false);
  }, []);

  // End of Round logic
  const handleRoundEnd = useCallback(() => {
    const s = stateRef.current;
    s.phase = 'aiming';
    setPhase('aiming');

    if (s.firstReturnX !== null) {
      s.originX = Math.min(FIELD_WIDTH - 16, Math.max(16, s.firstReturnX));
    }

    // 1. Move rows down FIRST so blocks that reach the red line are detected immediately
    s.bricks.forEach((b) => b.row++);
    s.items.forEach((it) => it.row++);

    // 2. Check danger row immediately
    const dangerBricks = s.bricks.filter((b) => b.row >= ROWS - 1);
    if (dangerBricks.length > 0) {
      // Check 耐久力 (Durability extra lives)
      if (s.lives >= dangerBricks.length) {
        s.lives -= dangerBricks.length;
        setLives(s.lives);
        sound.playDurabilitySaved();
        s.shake = 0.35;
        const savedIds = new Set(dangerBricks.map((b) => b.id));
        s.bricks = s.bricks.filter((b) => !savedIds.has(b.id));

        s.banner = {
          text: `耐久力発動！ 残機 -${dangerBricks.length}（残 ${s.lives}）`,
          color: '#38bdf8',
          life: 1.5,
          maxLife: 1.5,
        };

        for (const db of dangerBricks) {
          const center = getCellCenter(db.row, db.col);
          s.floaters.push({
            id: `fl-saved-${db.id}`,
            text: '耐久力防御！',
            x: center.x,
            y: center.y,
            color: '#38bdf8',
            life: 1.2,
            maxLife: 1.2,
          });
        }
      } else {
        // Game Over: trigger immediately without letting player take another turn
        sound.playGameOver();
        s.phase = 'gameover';
        setPhase('gameover');

        const finalR = s.round;
        const prevB = s.initialBest;
        const isNewB = saveBestScore(finalR);
        if (isNewB) setBestRound(finalR);

        setResultStats({
          finalRound: finalR,
          prevBest: prevB,
          best: Math.max(finalR, prevB),
          maxChain: s.maxChain,
          destroyedBricks: s.destroyedBricks,
          ballCount: s.ballCount,
          stars: STAR_THRESHOLDS.filter((t) => finalR >= t).length,
        });
        setShowResult(true);
        return;
      }
    }

    // 3. Round survived: add collected balls
    s.ballCount += s.collectedBalls;
    setBallCount(s.ballCount);
    s.collectedBalls = 0;
    setCollectedBalls(0);

    // 4. Point gain: 25層ごとにクリア時にもらえるポイント+1に変更（1~25: 1pt, 26~50: 2pt, 51~75: 3pt...）
    const earnedPoints = Math.floor((s.round - 1) / 25) + 1;
    const updatedPts = addUpgradePoints(earnedPoints);
    setUpgradePoints(updatedPts);

    s.floaters.push({
      id: `fl-pts-${Date.now()}`,
      text: `+${earnedPoints}pt 獲得`,
      x: 180,
      y: 40,
      color: '#d18b00',
      life: 1.2,
      maxLife: 1.2,
    });

    // 5. Advance round
    const nextR = s.round + 1;
    s.round = nextR;
    setRound(nextR);

    // Reset shield charges for the new round
    s.shieldCharges = s.upgrades.bottomShield;
    setShieldCharges(s.shieldCharges);

    const isNew = saveBestScore(nextR);
    if (isNew) setBestRound(nextR);

    // Spawn new row
    spawnRow(nextR);
    sound.playRoundStart();
  }, [spawnRow]);

  // Recall active & pending balls immediately and advance to next turn
  const recallBalls = useCallback(() => {
    const s = stateRef.current;
    if (s.phase !== 'launching') return;

    // 1. Stop launching remaining queued balls
    s.pendingBalls = 0;

    // 2. Determine landing X position if no ball has landed yet
    if (s.firstReturnX === null) {
      const activeBall = s.balls.find((b) => b.active);
      if (activeBall) {
        s.firstReturnX = Math.min(FIELD_WIDTH - BALL_RADIUS, Math.max(BALL_RADIUS, activeBall.x));
      } else {
        s.firstReturnX = s.originX;
      }
    }

    // 3. Deactivate all active balls
    for (const b of s.balls) {
      b.active = false;
      b.returned = true;
    }

    sound.playFloorReturn();
    s.banner = {
      text: 'ボール回収！ 次のターンへ',
      color: '#38bdf8',
      life: 0.9,
      maxLife: 0.9,
    };

    // 4. Trigger round end immediately
    handleRoundEnd();
  }, [handleRoundEnd]);

  // Pointer Aiming
  const updatePointerAim = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    const s = stateRef.current;
    if (!canvas || s.phase !== 'aiming' || s.paused) return;

    const rect = canvas.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * FIELD_WIDTH;
    const py = ((clientY - rect.top) / rect.height) * FIELD_HEIGHT;

    let dx = px - s.originX;
    let dy = py - LAUNCH_FLOOR_Y;

    if (dy > -10) {
      dx = -dx;
      dy = -Math.abs(dy);
    }
    if (dy >= -10) dy = -10;

    const len = Math.hypot(dx, dy);
    if (len <= 0) return;

    const dir = { x: dx / len, y: dy / len };
    if (dir.y >= -0.28) return;

    s.aimDirection = dir;
    const deg = Math.round((180 * Math.atan2(dir.x, -dir.y)) / Math.PI);
    const clampedDeg = Math.max(-73, Math.min(73, deg));
    setAimAngle(clampedDeg);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = stateRef.current;
    if (s.phase !== 'aiming' || s.paused || e.button !== 0) return;
    s.activePointerId = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updatePointerAim(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = stateRef.current;
    if (s.activePointerId === e.pointerId) {
      updatePointerAim(e.clientX, e.clientY);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = stateRef.current;
    if (s.activePointerId === e.pointerId) {
      s.activePointerId = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      updatePointerAim(e.clientX, e.clientY);
      launch();
    }
  };

  // Keyboard controls
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === ' ' || e.key === 'Enter') {
        if (stateRef.current.phase === 'aiming') {
          e.preventDefault();
          launch();
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setAimAngle((prev) => {
          const next = Math.max(-73, prev - (e.shiftKey ? 5 : 1));
          stateRef.current.aimDirection = {
            x: Math.sin((next * Math.PI) / 180),
            y: -Math.cos((next * Math.PI) / 180),
          };
          return next;
        });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setAimAngle((prev) => {
          const next = Math.min(73, prev + (e.shiftKey ? 5 : 1));
          stateRef.current.aimDirection = {
            x: Math.sin((next * Math.PI) / 180),
            y: -Math.cos((next * Math.PI) / 180),
          };
          return next;
        });
      } else if (e.key === 'c' || e.key === 'C' || e.key === 'r' || e.key === 'R') {
        if (stateRef.current.phase === 'launching') {
          e.preventDefault();
          recallBalls();
        }
      } else if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
        e.preventDefault();
        setIsPaused((p) => {
          stateRef.current.paused = !p;
          return !p;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [launch, recallBalls]);

  // Main Canvas 60FPS loop with exact math & rendering
  useEffect(() => {
    let animId: number;
    let lastTime = performance.now();
    const fixedDelta = 1 / 120;
    let accumulator = 0;

    const render = (now: number) => {
      const dt = Math.max(0, (now - lastTime) / 1000);
      lastTime = now;
      const s = stateRef.current;

      if (!s.paused) {
        accumulator += (s.phase === 'launching' ? dt : Math.min(0.1, dt)) * (s.isFast ? 2.35 : 1);

        let subLoops = 0;
        while (accumulator >= fixedDelta && subLoops < 24) {
          subLoops++;
          accumulator -= fixedDelta;

          // PHYSICS STEP
          if (s.phase === 'launching' && s.aimDirection) {
            s.turnElapsedMs += fixedDelta * 1000;
            if (!s.isFast && s.turnElapsedMs >= 5000) {
              s.isFast = true;
              setIsFast(true);
            }

            // Launch queued balls
            if (s.pendingBalls > 0 && (s.lastLaunchAt === 0 || now - s.lastLaunchAt >= 68)) {
              // ゴーストボール (Ghost Ball): +0.05% per level
              const isGhost =
                s.upgrades.ghostBall > 0 && Math.random() < s.upgrades.ghostBall * 0.0005;

              s.balls.push({
                id: `ball-${s.launchedBalls}`,
                x: s.originX,
                y: LAUNCH_FLOOR_Y,
                vx: s.aimDirection.x * BALL_SPEED,
                vy: s.aimDirection.y * BALL_SPEED,
                radius: BALL_RADIUS,
                active: true,
                returned: false,
                isGhost: isGhost,
                insideBricks: isGhost ? new Set<string>() : undefined,
              });
              s.pendingBalls--;
              s.launchedBalls++;
              s.lastLaunchAt = now;
            }

            // Sub-step ball movements
            for (const ball of s.balls) {
              if (!ball.active) continue;

              const speed = Math.hypot(ball.vx, ball.vy);
              const nSteps = Math.max(1, Math.ceil((speed * fixedDelta) / SUB_STEP_DIST));
              const stepDt = fixedDelta / nSteps;

              for (let stepIdx = 0; stepIdx < nSteps; stepIdx++) {
                const prev = { x: ball.x, y: ball.y };
                ball.x += ball.vx * stepDt;
                ball.y += ball.vy * stepDt;

                // Wall bounce
                if (ball.x - ball.radius <= 0 && ball.vx < 0) {
                  ball.x = ball.radius;
                  if (!checkAndApplyChaosBounce(ball, 1, 0, s)) {
                    ball.vx = Math.abs(ball.vx);
                  }
                  sound.playWallBounce();
                }
                if (ball.x + ball.radius >= FIELD_WIDTH && ball.vx > 0) {
                  ball.x = FIELD_WIDTH - ball.radius;
                  if (!checkAndApplyChaosBounce(ball, -1, 0, s)) {
                    ball.vx = -Math.abs(ball.vx);
                  }
                  sound.playWallBounce();
                }
                if (ball.y - ball.radius <= 0 && ball.vy < 0) {
                  ball.y = ball.radius;
                  if (!checkAndApplyChaosBounce(ball, 0, 1, s)) {
                    ball.vy = Math.abs(ball.vy);
                  }
                  sound.playWallBounce();
                }

                // Check Floor Return or Bottom Shield Bounce
                if (ball.vy > 0 && ball.y + ball.radius >= LAUNCH_FLOOR_Y) {
                  // ボトムシールド (Bottom Shield)
                  if (s.shieldCharges > 0) {
                    s.shieldCharges--;
                    setShieldCharges(s.shieldCharges);
                    ball.y = LAUNCH_FLOOR_Y - ball.radius;
                    if (!checkAndApplyChaosBounce(ball, 0, -1, s)) {
                      ball.vy = -Math.abs(ball.vy);
                    }
                    sound.playShieldBounce();

                    for (let sp = 0; sp < 8; sp++) {
                      s.particles.push({
                        id: `shield-p-${Date.now()}-${sp}`,
                        x: ball.x,
                        y: LAUNCH_FLOOR_Y,
                        vx: (Math.random() - 0.5) * 120,
                        vy: -40 - 80 * Math.random(),
                        color: '#38bdf8',
                        life: 0.35,
                        maxLife: 0.35,
                        size: 3,
                      });
                    }

                    s.floaters.push({
                      id: `fl-shield-${Date.now()}`,
                      text: `🛡️ 防御! 残${s.shieldCharges}`,
                      x: ball.x,
                      y: LAUNCH_FLOOR_Y - 14,
                      color: '#38bdf8',
                      life: 0.7,
                      maxLife: 0.7,
                    });
                  } else if (ball.y + ball.radius >= RETURN_Y) {
                    ball.y = RETURN_Y;
                    ball.active = false;
                    ball.returned = true;
                    if (s.firstReturnX === null) {
                      s.firstReturnX = Math.min(
                        FIELD_WIDTH - ball.radius,
                        Math.max(ball.radius, ball.x)
                      );
                    }
                    break;
                  }
                }

                // Check Item (+1)
                for (let i = s.items.length - 1; i >= 0; i--) {
                  const it = s.items[i];
                  const center = getCellCenter(it.row, it.col);
                  if (Math.hypot(ball.x - center.x, ball.y - center.y) <= ball.radius + 9) {
                    s.items.splice(i, 1);
                    s.collectedBalls++;
                    setCollectedBalls(s.collectedBalls);
                    sound.playItemCollect();

                    // Particles
                    for (let p = 0; p < 10; p++) {
                      const ang = (2 * Math.PI * p) / 10 + 0.4 * Math.random();
                      const sp = 70 * (0.6 + 0.8 * Math.random());
                      s.particles.push({
                        id: `p-${Date.now()}-${p}`,
                        x: center.x,
                        y: center.y,
                        vx: Math.cos(ang) * sp,
                        vy: Math.sin(ang) * sp - 30,
                        color: '#5eead4',
                        life: 0.45,
                        maxLife: 0.45,
                        size: 2.5 + 3 * Math.random(),
                      });
                    }

                    // Floater "+1 ボール"
                    s.floaters.push({
                      id: `fl-${Date.now()}`,
                      text: '+1 ボール',
                      x: center.x,
                      y: center.y,
                      color: '#99f6e4',
                      life: 0.8,
                      maxLife: 0.8,
                    });
                  }
                }

                // Helper to trigger brick destruction, combo handling, brain spawns, and bomb cascades
                const triggerDestruction = (b: BrickData, isBombCascade = false) => {
                  s.destroyedBricks++;
                  s.turnChain++;
                  s.maxChain = Math.max(s.maxChain, s.turnChain);

                  const comboTier = getComboTier(s.turnChain);
                  s.shake = Math.max(s.shake, 0.12 + 0.08 * comboTier);

                  const center = getCellCenter(b.row, b.col);
                  const color = COLOR_MAP[getTier(b.hp, s.round)];

                  // Particles
                  for (let p = 0; p < 12 + 4 * comboTier; p++) {
                    const ang = (2 * Math.PI * p) / (12 + 4 * comboTier) + 0.4 * Math.random();
                    const sp = (90 + 30 * comboTier) * (0.6 + 0.8 * Math.random());
                    s.particles.push({
                      id: `p-${Date.now()}-${p}`,
                      x: center.x,
                      y: center.y,
                      vx: Math.cos(ang) * sp,
                      vy: Math.sin(ang) * sp - 30,
                      color: color,
                      life: 0.45,
                      maxLife: 0.45,
                      size: 2.5 + 3 * Math.random(),
                    });
                  }

                  // Floater
                  s.floaters.push({
                    id: `fl-${Date.now()}`,
                    text: s.turnChain >= 2 ? `${s.turnChain}連破` : 'ブレイク',
                    x: center.x,
                    y: center.y,
                    color: COMBO_COLORS[comboTier],
                    life: 0.8,
                    maxLife: 0.8,
                  });

                  sound.playBrickBreak();
                  if (comboTier > getComboTier(s.turnChain - 1)) {
                    sound.playCombo(comboTier);
                  }

                  // パーフェクトゲーム: 全消し（パーフェクト）達成時にもらえるボール（Lv.0で1球、Lv.1で2球...）
                  if (s.bricks.length === 0 && !s.hasAwardedPerfectThisTurn) {
                    s.hasAwardedPerfectThisTurn = true;
                    const bonusBalls = 1 + (s.upgrades.perfectGame ?? 0);
                    s.collectedBalls += bonusBalls;
                    setCollectedBalls(s.collectedBalls);
                    s.banner = {
                      text: `PERFECT!! +${bonusBalls} ボール獲得！`,
                      color: '#facc15',
                      life: 2.2,
                      maxLife: 2.2,
                    };
                    sound.playCombo(3);

                    for (let gp = 0; gp < 24; gp++) {
                      const ang = Math.random() * Math.PI * 2;
                      const sp = 80 + 130 * Math.random();
                      s.particles.push({
                        id: `perfect-p-${Date.now()}-${gp}`,
                        x: 180 + (Math.random() - 0.5) * 180,
                        y: 220 + (Math.random() - 0.5) * 120,
                        vx: Math.cos(ang) * sp,
                        vy: Math.sin(ang) * sp - 40,
                        color: gp % 2 === 0 ? '#facc15' : '#38bdf8',
                        life: 0.8,
                        maxLife: 0.8,
                        size: 3.5 + 3.5 * Math.random(),
                      });
                    }
                  }

                  // 弾幕はブレイン: 10連破ごとにランダムなブロックのないスペースにボール+1のアイテムを生成。
                  if (s.upgrades.brain > 0 && s.turnChain % 10 === 0) {
                    const emptyCells: { row: number; col: number }[] = [];
                    for (let r = 0; r < ROWS - 1; r++) {
                      for (let c = 0; c < COLS; c++) {
                        const hasBrick = s.bricks.some((br) => br.row === r && br.col === c);
                        const hasItem = s.items.some((it) => it.row === r && it.col === c);
                        if (!hasBrick && !hasItem) {
                          emptyCells.push({ row: r, col: c });
                        }
                      }
                    }
                    const spawnCount = Math.min(s.upgrades.brain, emptyCells.length);
                    for (let sc = 0; sc < spawnCount; sc++) {
                      const pickIdx = Math.floor(Math.random() * emptyCells.length);
                      const [pos] = emptyCells.splice(pickIdx, 1);
                      s.items.push({
                        id: `brain-item-${Date.now()}-${sc}`,
                        row: pos.row,
                        col: pos.col,
                      });
                      const cCenter = getCellCenter(pos.row, pos.col);
                      s.floaters.push({
                        id: `fl-brain-${Date.now()}-${sc}`,
                        text: 'ブレイン+1！',
                        x: cCenter.x,
                        y: cCenter.y,
                        color: '#a7f3d0',
                        life: 1.0,
                        maxLife: 1.0,
                      });
                    }
                  }

                  // 爆弾BOX: +0.5%でブロックが破壊時に爆発し、隣接するブロックに爆発したブロックの初期耐久値分のダメージを与える。
                  if (
                    !isBombCascade &&
                    s.upgrades.bombBox > 0 &&
                    Math.random() < s.upgrades.bombBox * 0.005
                  ) {
                    sound.playExplosion();
                    s.shake = Math.max(s.shake, 0.4);
                    s.floaters.push({
                      id: `fl-bomb-${Date.now()}`,
                      text: '💥 爆破!!',
                      x: center.x,
                      y: center.y - 12,
                      color: '#f97316',
                      life: 1.0,
                      maxLife: 1.0,
                    });

                    // Explosion fire particles
                    for (let f = 0; f < 20; f++) {
                      const ang = Math.random() * Math.PI * 2;
                      const sp = 120 + 80 * Math.random();
                      s.particles.push({
                        id: `bomb-p-${Date.now()}-${f}`,
                        x: center.x,
                        y: center.y,
                        vx: Math.cos(ang) * sp,
                        vy: Math.sin(ang) * sp,
                        color: f % 2 === 0 ? '#ef4444' : '#f59e0b',
                        life: 0.5,
                        maxLife: 0.5,
                        size: 4 + 4 * Math.random(),
                      });
                    }

                    // Damage adjacent cells
                    const blastDmg = b.maxHp;
                    const toDamage: BrickData[] = [];
                    for (const other of s.bricks) {
                      if (
                        Math.abs(other.row - b.row) <= 1 &&
                        Math.abs(other.col - b.col) <= 1 &&
                        other.id !== b.id
                      ) {
                        toDamage.push(other);
                      }
                    }

                    for (const adj of toDamage) {
                      s.hitFlashes[adj.id] = 0.18;
                      if (adj.hp <= blastDmg) {
                        const idx = s.bricks.indexOf(adj);
                        if (idx !== -1) {
                          s.bricks.splice(idx, 1);
                          triggerDestruction(adj, true);
                        }
                      } else {
                        adj.hp -= blastDmg;
                      }
                    }
                  }
                };

                // Ball damage (弾幕はパワー: 1 + upgrades.power)
                const ballDamage = 1 + s.upgrades.power;

                // Check Bricks
                if (ball.isGhost) {
                  // ゴーストボール: 跳ね返らず貫通。ブロックに触れる度ダメージ（離れるまで多段ヒットしない）
                  for (let i = s.bricks.length - 1; i >= 0; i--) {
                    const b = s.bricks[i];
                    const rect = getBrickRect(b.row, b.col);
                    const l = rect.x - ball.radius;
                    const r = rect.x + rect.width + ball.radius;
                    const t = rect.y - ball.radius;
                    const bot = rect.y + rect.height + ball.radius;
                    const isOverlapping =
                      ball.x >= l && ball.x <= r && ball.y >= t && ball.y <= bot;

                    if (isOverlapping) {
                      if (!ball.insideBricks?.has(b.id)) {
                        ball.insideBricks?.add(b.id);
                        s.hitFlashes[b.id] = 0.12;
                        if (b.hp <= ballDamage) {
                          s.bricks.splice(i, 1);
                          ball.insideBricks?.delete(b.id);
                          triggerDestruction(b);
                        } else {
                          b.hp -= ballDamage;
                          sound.playBrickHit(s.turnChain);
                        }
                      }
                    } else {
                      ball.insideBricks?.delete(b.id);
                    }
                  }
                } else {
                  // Regular bouncing ball
                  for (let i = 0; i < s.bricks.length; i++) {
                    const b = s.bricks[i];
                    const rect = getBrickRect(b.row, b.col);
                    const l = rect.x - ball.radius;
                    const r = rect.x + rect.width + ball.radius;
                    const t = rect.y - ball.radius;
                    const bot = rect.y + rect.height + ball.radius;

                    if (ball.x >= l && ball.x <= r && ball.y >= t && ball.y <= bot) {
                      const u = prev.x <= l;
                      const c = prev.x >= r;
                      const d = prev.y <= t;
                      const o = prev.y >= bot;
                      const axis =
                        (u || c) && (d || o)
                          ? 'both'
                          : u || c
                          ? 'x'
                          : d || o
                          ? 'y'
                          : [
                              { axis: 'x', value: Math.abs(ball.x - l) },
                              { axis: 'x', value: Math.abs(ball.x - r) },
                              { axis: 'y', value: Math.abs(ball.y - t) },
                              { axis: 'y', value: Math.abs(ball.y - bot) },
                            ].reduce((m, item) => (item.value < m.value ? item : m)).axis;

                      if (axis === 'x') {
                        const nx = ball.vx > 0 ? -1 : 1;
                        if (!checkAndApplyChaosBounce(ball, nx, 0, s)) {
                          ball.vx = -ball.vx;
                        }
                      } else if (axis === 'y') {
                        const ny = ball.vy > 0 ? -1 : 1;
                        if (!checkAndApplyChaosBounce(ball, 0, ny, s)) {
                          ball.vy = -ball.vy;
                        }
                      } else {
                        const nx = ball.vx > 0 ? -1 : 1;
                        const ny = ball.vy > 0 ? -1 : 1;
                        if (!checkAndApplyChaosBounce(ball, nx, ny, s)) {
                          ball.vx = -ball.vx;
                          ball.vy = -ball.vy;
                        }
                      }

                      s.hitFlashes[b.id] = 0.12;

                      if (b.hp <= ballDamage) {
                        s.bricks.splice(i, 1);
                        triggerDestruction(b);
                      } else {
                        b.hp -= ballDamage;
                        sound.playBrickHit(s.turnChain);
                      }
                      break;
                    }
                  }
                }
              }
            }

            // All balls returned?
            if (s.pendingBalls === 0 && s.balls.every((b) => b.returned)) {
              handleRoundEnd();
            }
          }

          // UPDATE FLOATER & PARTICLE LIFETIMES
          for (const k of Object.keys(s.hitFlashes)) {
            s.hitFlashes[k] -= fixedDelta;
            if (s.hitFlashes[k] <= 0) delete s.hitFlashes[k];
          }
          s.shake = Math.max(0, s.shake - 2.5 * fixedDelta);
          if (s.banner) {
            s.banner.life -= fixedDelta;
            if (s.banner.life <= 0) s.banner = null;
          }
          s.floaters = s.floaters
            .map((f) => ({ ...f, life: f.life - fixedDelta }))
            .filter((f) => f.life > 0);
          s.particles = s.particles
            .map((p) => ({
              ...p,
              x: p.x + p.vx * fixedDelta,
              y: p.y + p.vy * fixedDelta,
              vy: p.vy + 260 * fixedDelta,
              life: p.life - fixedDelta,
            }))
            .filter((p) => p.life > 0);
        }
      }

      // RENDER
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = window.devicePixelRatio || 1;
          const targetW = Math.floor(FIELD_WIDTH * dpr);
          const targetH = Math.floor(FIELD_HEIGHT * dpr);
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          // 1. Background Gradient
          const bgGrad = ctx.createLinearGradient(0, 0, FIELD_WIDTH, FIELD_HEIGHT);
          bgGrad.addColorStop(0, '#214e5b');
          bgGrad.addColorStop(0.5, '#153943');
          bgGrad.addColorStop(1, '#102d3a');
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, FIELD_WIDTH, FIELD_HEIGHT);

          ctx.save();
          if (s.shake > 0) {
            const sh = 14 * s.shake;
            ctx.translate(Math.sin(91 * (now / 1000)) * sh, Math.cos(73 * (now / 1000)) * sh);
          }

          // 2. Danger Zone & Line
          const isDanger = s.bricks.some((b) => b.row >= ROWS - 2);
          const dangerAlpha = isDanger ? 0.55 + 0.35 * Math.sin(8 * (now / 1000)) : 0.45;
          ctx.save();
          ctx.fillStyle = isDanger
            ? `rgba(220, 38, 38, ${0.12 + 0.12 * dangerAlpha})`
            : '#b85f4920';
          ctx.fillRect(8, DANGER_LINE_Y, 344, FIELD_HEIGHT - DANGER_LINE_Y - 8);
          ctx.strokeStyle = `rgba(248, 113, 113, ${dangerAlpha + 0.2})`;
          ctx.lineWidth = isDanger ? 3 : 2;
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.moveTo(12, DANGER_LINE_Y);
          ctx.lineTo(348, DANGER_LINE_Y);
          ctx.stroke();
          ctx.restore();

          // 3. Bricks (Exact Square with Radius 6)
          const drawRoundRect = (
            context: CanvasRenderingContext2D,
            x: number,
            y: number,
            w: number,
            h: number,
            r: number
          ) => {
            context.beginPath();
            context.roundRect(x, y, w, h, r);
          };

          for (const b of s.bricks) {
            const rect = getBrickRect(b.row, b.col);
            const bx = rect.x;
            const by = rect.y;
            const bw = rect.width;
            const bh = rect.height;
            const tier = getTier(b.hp, s.round);
            const baseColor = COLOR_MAP[tier];
            const flash = s.hitFlashes[b.id] || 0;

            ctx.save();
            // Drop shadow
            ctx.fillStyle = '#0a1d2666';
            drawRoundRect(ctx, bx + 1.5, by + 3.5, bw, bh, 6);
            ctx.fill();

            // Brick base
            ctx.fillStyle = baseColor;
            drawRoundRect(ctx, bx, by, bw, bh, 6);
            ctx.fill();

            // Inner bevel
            const grad = ctx.createLinearGradient(bx, by, bx, by + bh);
            grad.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
            grad.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
            grad.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
            ctx.fillStyle = grad;
            drawRoundRect(ctx, bx, by, bw, bh, 6);
            ctx.fill();

            // Stroke outline
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
            ctx.lineWidth = 2;
            ctx.stroke();

            // Hit flash
            if (flash > 0) {
              ctx.fillStyle = `rgba(255, 250, 225, ${(flash / 0.12) * 0.65})`;
              drawRoundRect(ctx, bx + 3, by + 3, bw - 6, bh - 6, 5);
              ctx.fill();
            }

            // HP text
            const m = String(b.hp);
            ctx.fillStyle = '#fffaf0';
            ctx.strokeStyle = '#1d1405';
            ctx.lineWidth = 3;
            ctx.lineJoin = 'round';
            ctx.font = `900 ${m.length >= 3 ? 15 : 19}px system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.strokeText(m, bx + bw / 2, by + bh / 2 + 1);
            ctx.fillText(m, bx + bw / 2, by + bh / 2 + 1);
            ctx.restore();
          }

          // 4. Items (+1)
          for (const it of s.items) {
            const center = getCellCenter(it.row, it.col);
            const pulse = 22.5 * (1 + 0.07 * Math.sin(5 * (now / 1000) + it.col));
            ctx.save();
            ctx.fillStyle = '#5eead4';
            ctx.strokeStyle = '#facc15';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(center.x, center.y, pulse / 2 - 2, 0, 2 * Math.PI);
            ctx.fill();
            ctx.stroke();

            ctx.font = '900 11px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineJoin = 'round';
            ctx.strokeStyle = '#04262b';
            ctx.lineWidth = 3;
            ctx.strokeText('+1', center.x, center.y + 0.5);
            ctx.fillStyle = '#ffffff';
            ctx.fillText('+1', center.x, center.y + 0.5);
            ctx.restore();
          }

          // 5. Aim Trajectory
          if (s.phase === 'aiming' && s.aimDirection) {
            const pts = getAimPoints({ x: s.originX, y: LAUNCH_FLOOR_Y }, s.aimDirection, s.bricks);
            ctx.save();
            ctx.strokeStyle = 'rgba(248, 250, 252, 0.9)';
            ctx.lineWidth = 2.5;
            ctx.lineCap = 'round';
            ctx.setLineDash([2, 9]);
            ctx.lineDashOffset = -(30 * (now / 1000));
            ctx.beginPath();
            ctx.moveTo(s.originX, LAUNCH_FLOOR_Y);
            for (const pt of pts.slice(1)) {
              ctx.lineTo(pt.x, pt.y);
            }
            ctx.stroke();
            ctx.setLineDash([]);

            const endPt = pts[pts.length - 1];
            if (endPt) {
              ctx.strokeStyle = '#fef3c7';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(endPt.x, endPt.y, 6, 0, 2 * Math.PI);
              ctx.stroke();
            }
            ctx.restore();
          }

          // 6. Launch Base & Ball Count
          if (s.phase === 'aiming') {
            ctx.fillStyle = '#f8fafc';
            ctx.beginPath();
            ctx.arc(s.originX, LAUNCH_FLOOR_Y, 5.5, 0, 2 * Math.PI);
            ctx.fill();

            ctx.fillStyle = '#fff5dd';
            ctx.strokeStyle = '#06151b';
            ctx.lineWidth = 3;
            ctx.lineJoin = 'round';
            ctx.font = '800 12px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const px = Math.min(330, Math.max(30, s.originX + 30));
            const countStr = `×${s.ballCount}`;
            ctx.strokeText(countStr, px, LAUNCH_FLOOR_Y + 2);
            ctx.fillText(countStr, px, LAUNCH_FLOOR_Y + 2);
          }

          // 7. Bottom Shield Visual Barrier
          if (s.upgrades.bottomShield > 0) {
            ctx.save();
            const hasCharges = s.shieldCharges > 0;
            ctx.strokeStyle = hasCharges ? '#38bdf8' : 'rgba(56, 189, 248, 0.2)';
            ctx.lineWidth = hasCharges ? 3 : 1.5;
            if (hasCharges) {
              ctx.shadowColor = '#38bdf8';
              ctx.shadowBlur = 8;
            }
            ctx.beginPath();
            ctx.moveTo(12, LAUNCH_FLOOR_Y);
            ctx.lineTo(348, LAUNCH_FLOOR_Y);
            ctx.stroke();

            // Charge indicators
            const maxCharges = s.upgrades.bottomShield;
            const startX = 180 - ((maxCharges - 1) * 14) / 2;
            for (let sc = 0; sc < maxCharges; sc++) {
              const cx = startX + sc * 14;
              const cy = LAUNCH_FLOOR_Y + 8;
              const isLit = sc < s.shieldCharges;
              ctx.fillStyle = isLit ? '#38bdf8' : 'rgba(56, 189, 248, 0.25)';
              ctx.beginPath();
              ctx.arc(cx, cy, 3, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }

          // 8. Active Balls (with Ghost Ball special effects)
          for (const b of s.balls) {
            if (!b.active) continue;
            if (b.isGhost) {
              ctx.save();
              ctx.shadowColor = '#06b6d4';
              ctx.shadowBlur = 8;
              ctx.fillStyle = '#67e8f9';
              ctx.beginPath();
              ctx.arc(b.x, b.y, b.radius + 1, 0, 2 * Math.PI);
              ctx.fill();
              ctx.strokeStyle = '#cffafe';
              ctx.lineWidth = 1.5;
              ctx.stroke();
              ctx.restore();
            } else {
              ctx.fillStyle = '#f8fafc';
              ctx.beginPath();
              ctx.arc(b.x, b.y, b.radius, 0, 2 * Math.PI);
              ctx.fill();
            }
          }

          // 9. Particles
          for (const p of s.particles) {
            ctx.save();
            ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
            ctx.fillStyle = p.color;
            ctx.translate(p.x, p.y);
            ctx.rotate(12 * p.life);
            ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
            ctx.restore();
          }

          // 10. Floaters
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';
          for (const f of s.floaters) {
            const progress = 1 - f.life / f.maxLife;
            ctx.globalAlpha = Math.min(1, (f.life / f.maxLife) * 2);
            ctx.font = '900 14px system-ui, sans-serif';
            ctx.strokeStyle = '#06151b';
            ctx.lineWidth = 4;
            const fy = f.y - 22 * progress;
            ctx.strokeText(f.text, f.x, fy);
            ctx.fillStyle = f.color;
            ctx.fillText(f.text, f.x, fy);
          }
          ctx.restore();

          // 11. Top Combo / Banner Display (Y = 29)
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';
          if (s.banner) {
            const a = s.banner.life / s.banner.maxLife;
            const l = 1 + 1.5 * Math.max(0, a - 0.8);
            ctx.globalAlpha = Math.min(1, 3 * a);
            ctx.font = `900 ${Math.round(17 * l)}px system-ui, sans-serif`;
            ctx.strokeStyle = '#06151b';
            ctx.lineWidth = 5;
            ctx.strokeText(s.banner.text, 180, 29);
            ctx.fillStyle = s.banner.color;
            ctx.fillText(s.banner.text, 180, 29);
          } else if (s.phase === 'launching' && s.turnChain >= 2) {
            const comboTier = getComboTier(s.turnChain);
            ctx.font = '900 17px system-ui, sans-serif';
            ctx.strokeStyle = '#06151b';
            ctx.lineWidth = 5;
            const text = `${s.turnChain} 連破！`;
            ctx.strokeText(text, 180, 29);
            ctx.fillStyle = COMBO_COLORS[comboTier];
            ctx.fillText(text, 180, 29);
          }
          ctx.restore();

          ctx.restore(); // Restore shake
        }
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [handleRoundEnd]);

  const currentStars = STAR_THRESHOLDS.filter((t) => round >= t).length;
  const nextTarget = STAR_THRESHOLDS.find((t) => round < t);

  return (
    <div className="flex flex-col items-center justify-center w-full h-full p-1 select-none overflow-hidden">
      <section
        className="BricksAndBallsGame-module__eu0IHG__stage"
        data-game-result-visible={showResult ? 'true' : 'false'}
      >
        <header className="BricksAndBallsGame-module__eu0IHG__header">
          <h1>バウンシングボール</h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <PWAInstallButton />
            <button
              type="button"
              className="BricksAndBallsGame-module__headerUpgradeBtn"
              onClick={() => {
                setUpgradePoints(getUpgradePoints());
                setUpgrades(getUpgrades());
                setShowUpgradesModal(true);
              }}
              title="強くてニューゲーム画面を開く"
            >
              <span>強化</span>
              <strong>{upgradePoints}pt</strong>
            </button>
            <button
              className="BricksAndBallsGame-module__eu0IHG__sound"
              type="button"
              aria-label={isMuted ? '効果音をオンにする' : 'BGMと効果音をオフにする'}
              aria-pressed={!isMuted}
              title={isMuted ? '効果音をオンにする' : 'BGMと効果音をオフにする'}
              onClick={() => {
                const muted = sound.toggleMute();
                setIsMuted(muted);
              }}
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-muted-foreground" /> : <Volume2 className="w-4 h-4 text-primary" />}
            </button>
          </div>
        </header>

        {/* HUD */}
        <div className="BricksAndBallsGame-module__eu0IHG__hud">
          <span>
            <small>ラウンド</small>
            <strong>{round}</strong>
          </span>
          <span>
            <small>ボール</small>
            <strong>
              {ballCount}
              <em>{collectedBalls > 0 ? `+${collectedBalls}` : ''}</em>
            </strong>
          </span>
          <span data-danger={safeRows <= 1 ? 'true' : 'false'}>
            <small>危険まで</small>
            <strong>
              {safeRows}
              <em>/9段</em>
            </strong>
          </span>
          <span>
            <small>ベスト</small>
            <strong>{bestRound}</strong>
          </span>
        </div>

        {/* Active Upgrades Status Bar */}
        {(upgrades.power > 0 ||
          upgrades.bottomShield > 0 ||
          upgrades.durability > 0 ||
          upgrades.perfectGame > 0 ||
          upgrades.chaosBounce > 0) && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '6px 12px',
              fontSize: '10px',
              fontWeight: 800,
              color: '#215861',
              width: '100%',
              justifyContent: 'center',
              padding: '2px 0',
              borderBottom: '1px solid #d4c5a9',
            }}
          >
            {upgrades.power > 0 && <span>⚡ 威力: ×{1 + upgrades.power}</span>}
            {upgrades.bottomShield > 0 && <span>🛡️ シールド: {shieldCharges}/{upgrades.bottomShield}</span>}
            {upgrades.durability > 0 && <span>❤️ 残機: {lives}</span>}
            {upgrades.perfectGame > 0 && <span>⭐ 完破: +{1 + upgrades.perfectGame}球</span>}
            {upgrades.chaosBounce > 0 && <span>🎲 乱反射: {(upgrades.chaosBounce * 0.05).toFixed(2)}%</span>}
          </div>
        )}

        {/* Progress Stars */}
        <div className="BricksAndBallsGame-module__eu0IHG__progress">
          <ol className="BricksAndBallsGame-module__eu0IHG__stars" aria-label={`星${currentStars}つ（全3つ）`}>
            {STAR_THRESHOLDS.map((target) => (
              <li key={target} data-earned={round >= target ? 'true' : 'false'}>
                <span aria-hidden="true">★</span>
                <small>{target}R</small>
              </li>
            ))}
          </ol>
          <span>{nextTarget ? `次の★まで あと${nextTarget - round}R` : '全★達成！ 記録を伸ばそう'}</span>
        </div>

        {/* Board Area */}
        <div className="BricksAndBallsGame-module__eu0IHG__boardArea">
          <canvas
            ref={canvasRef}
            width={FIELD_WIDTH}
            height={FIELD_HEIGHT}
            className="BricksAndBallsGame-module__eu0IHG__canvas"
            aria-label="バウンシングボールのゲームフィールド"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />

          {/* Floating Recall Button positioned on the right side of the game screen */}
          {phase === 'launching' && !isPaused && (
            <button
              type="button"
              className="BricksAndBallsGame-module__floatingRecallBtn"
              onClick={recallBalls}
              title="動いているボールと残り弾を回収して直ちにターンを終了"
              aria-label="ボール回収"
            >
              <span className="BricksAndBallsGame-module__floatingRecallIcon">⚡</span>
              <span className="BricksAndBallsGame-module__floatingRecallText">回収</span>
            </button>
          )}

          {/* Pause Overlay */}
          {isPaused && (
            <div className="BricksAndBallsGame-module__eu0IHG__overlay">
              <div className="BricksAndBallsGame-module__eu0IHG__result">
                <p className="BricksAndBallsGame-module__eu0IHG__kicker">一時停止</p>
                <h2>続きから遊ぼう</h2>
                <p>ボールの位置をそのまま保持しています。</p>
                <button
                  type="button"
                  className="BricksAndBallsGame-module__eu0IHG__primary"
                  onClick={() => {
                    setIsPaused(false);
                    stateRef.current.paused = false;
                  }}
                >
                  再開する
                </button>
              </div>
            </div>
          )}

          {/* Result Dialog (Game Over) */}
          {showResult && resultStats && (
            <div className="BricksAndBallsGame-module__eu0IHG__overlay">
              <div
                className="BricksAndBallsGame-module__eu0IHG__result"
                role="status"
                data-new-best={resultStats.finalRound > resultStats.prevBest ? 'true' : 'false'}
              >
                <p className="BricksAndBallsGame-module__eu0IHG__kicker">
                  {resultStats.finalRound > resultStats.prevBest
                    ? '自己ベスト更新！'
                    : 'ブロックが赤い線に届きました'}
                </p>
                <h2 className="BricksAndBallsGame-module__eu0IHG__finalRound">
                  {resultStats.finalRound}
                  <small>ラウンド</small>
                </h2>
                <ol
                  className="BricksAndBallsGame-module__eu0IHG__stars"
                  aria-label={`星${resultStats.stars}つ`}
                >
                  {STAR_THRESHOLDS.map((target, idx) => (
                    <li key={target} data-earned={idx < resultStats.stars ? 'true' : 'false'}>
                      <span aria-hidden="true">★</span>
                      <small>{target}R</small>
                    </li>
                  ))}
                </ol>
                <p className="BricksAndBallsGame-module__eu0IHG__delta">
                  {resultStats.finalRound > resultStats.prevBest
                    ? resultStats.prevBest > 0
                      ? `前回ベストから +${resultStats.finalRound - resultStats.prevBest}R`
                      : '初のベスト記録を達成！'
                    : `ベスト更新まで あと${resultStats.best - resultStats.finalRound + 1}R`}
                </p>
                <dl className="BricksAndBallsGame-module__eu0IHG__stats">
                  <div>
                    <dt>最大連破</dt>
                    <dd>{resultStats.maxChain}</dd>
                  </div>
                  <div>
                    <dt>破壊数</dt>
                    <dd>{resultStats.destroyedBricks}</dd>
                  </div>
                  <div>
                    <dt>ボール</dt>
                    <dd>{resultStats.ballCount}</dd>
                  </div>
                </dl>
                <p className="BricksAndBallsGame-module__eu0IHG__nextGoal">
                  {nextTarget ? `次の目標：★${currentStars + 1}（${nextTarget}R）` : '全★達成！ 次はベスト更新'}
                </p>

                {/* 強くてニューゲーム Button */}
                <button
                  type="button"
                  className="BricksAndBallsGame-module__eu0IHG__upgradePromptBtn"
                  onClick={() => {
                    setUpgradePoints(getUpgradePoints());
                    setUpgrades(getUpgrades());
                    setShowUpgradesModal(true);
                  }}
                >
                  ⚡ 強くてニューゲーム (所持: {upgradePoints}pt)
                </button>

                <button
                  type="button"
                  className="BricksAndBallsGame-module__eu0IHG__primary"
                  onClick={restartGame}
                >
                  もう1回
                </button>
                <p className="BricksAndBallsGame-module__eu0IHG__keyHint">Space / Enter でもすぐ再挑戦</p>
              </div>
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="BricksAndBallsGame-module__eu0IHG__controls">
          <p className="BricksAndBallsGame-module__eu0IHG__hint" data-warning={isWarning ? 'true' : 'false'}>
            {phase === 'launching'
              ? isFast
                ? '早送り中…右側の「回収」ボタンで即座にボールを戻せます'
                : '右側の「回収」ボタンで動いているボールを戻して次へ進めます'
              : phase === 'aiming'
              ? isWarning
                ? 'あと1段で終了！最下段のブロックを優先して崩そう'
                : 'ドラッグで狙い、離して発射。壁反射は1回先まで表示。'
              : 'ブロックが赤い線へ届くと終了。'}
          </p>

          <label className="BricksAndBallsGame-module__eu0IHG__angle">
            発射角度
            <input
              type="range"
              min={-73}
              max={73}
              step={1}
              value={aimAngle}
              disabled={phase !== 'aiming' || isPaused}
              onChange={(e) => {
                const deg = Number(e.currentTarget.value);
                setAimAngle(deg);
                stateRef.current.aimDirection = {
                  x: Math.sin((deg * Math.PI) / 180),
                  y: -Math.cos((deg * Math.PI) / 180),
                };
              }}
              aria-label="発射角度"
            />
            <output>{aimAngle}°</output>
          </label>

          <div className="BricksAndBallsGame-module__eu0IHG__actions">
            {phase === 'aiming' ? (
              <button
                type="button"
                className="BricksAndBallsGame-module__eu0IHG__primary"
                disabled={isPaused}
                onClick={launch}
              >
                発射
              </button>
            ) : (
              <button
                type="button"
                className="BricksAndBallsGame-module__eu0IHG__secondary"
                disabled={isFast || isPaused}
                onClick={() => {
                  stateRef.current.isFast = true;
                  setIsFast(true);
                }}
              >
                {isFast ? '早送り中' : '早送り'}
              </button>
            )}
            <button
              type="button"
              className="BricksAndBallsGame-module__eu0IHG__secondary"
              onClick={() => {
                setIsPaused((p) => {
                  stateRef.current.paused = !p;
                  return !p;
                });
              }}
            >
              {isPaused ? '再開する' : '一時停止'}
            </button>
            <button
              type="button"
              className="BricksAndBallsGame-module__eu0IHG__secondary"
              style={{ color: '#842029' }}
              onClick={() => setShowResetConfirm(true)}
              title="ベスト記録以外をリセットして最初からやり直す"
            >
              データ初期化
            </button>
          </div>
        </div>
      </section>

      <p className="BricksAndBallsGame-module__subtext">
        本番は途中で閉じると記録なしで終了します。練習は保存地点から再開できます。
      </p>

      {/* Reset Confirmation Dialog */}
      {showResetConfirm && (
        <div className="BricksAndBallsGame-module__eu0IHG__overlay" style={{ zIndex: 120 }}>
          <div
            className="BricksAndBallsGame-module__eu0IHG__result"
            role="alertdialog"
            aria-modal="true"
            aria-label="データ初期化確認"
            style={{ maxWidth: '330px', textAlign: 'center' }}
          >
            <p className="BricksAndBallsGame-module__eu0IHG__kicker" style={{ color: '#b42318' }}>
              データ初期化
            </p>
            <h2 style={{ fontSize: '18px', margin: '4px 0 8px', color: '#183f46' }}>
              ベスト以外をリセット
            </h2>
            <p style={{ fontSize: '12px', color: '#55696d', lineHeight: 1.5, margin: '0 0 16px' }}>
              ベスト記録（<strong>{bestRound}R</strong>）以外の、<strong>すべての能力強化と所持ポイント</strong>を初期化して最初から開始します。
              <br />
              <span style={{ color: '#b42318', fontWeight: 700 }}>
                ※この操作は取り消せません。
              </span>
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
              <button
                type="button"
                className="BricksAndBallsGame-module__upgradeResetBtn"
                style={{
                  minHeight: '38px',
                  fontSize: '13px',
                  fontWeight: 800,
                  background: '#fde8e8',
                  color: '#991b1b',
                  borderColor: '#f87171',
                }}
                onClick={() => {
                  resetAllExceptBest();
                  const defaultUp = { ...DEFAULT_UPGRADES };
                  setUpgrades(defaultUp);
                  setUpgradePoints(0);
                  setShieldCharges(0);
                  setLives(0);
                  stateRef.current.upgrades = defaultUp;
                  stateRef.current.shieldCharges = 0;
                  stateRef.current.lives = 0;
                  setShowResetConfirm(false);
                  restartGame();
                }}
              >
                リセットして開始
              </button>
              <button
                type="button"
                className="BricksAndBallsGame-module__eu0IHG__secondary"
                style={{ minHeight: '36px' }}
                onClick={() => setShowResetConfirm(false)}
              >
                キャンセル
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upgrades Modal */}
      <UpgradesModal
        isOpen={showUpgradesModal}
        points={upgradePoints}
        upgrades={upgrades}
        canUpgrade={phase === 'gameover'}
        onClose={() => setShowUpgradesModal(false)}
        onUpgradesChanged={(newUpgrades, newPoints) => {
          setUpgrades(newUpgrades);
          setUpgradePoints(newPoints);
          stateRef.current.upgrades = newUpgrades;
          stateRef.current.shieldCharges = newUpgrades.bottomShield;
          stateRef.current.lives = newUpgrades.durability;
          setShieldCharges(newUpgrades.bottomShield);
          setLives(newUpgrades.durability);
        }}
      />

      <OfflineIndicator />
    </div>
  );
};
