import React, { useState, useEffect } from 'react';
import {
  UPGRADES_CONFIG,
  getUpgradePoints,
  getUpgrades,
  getUpgradeCost,
  buyUpgrade,
} from '../utils/storage';
import { UpgradesState } from '../types/game';
import { sound } from '../utils/audio';

interface UpgradesModalProps {
  isOpen: boolean;
  points: number;
  upgrades: UpgradesState;
  canUpgrade?: boolean;
  onClose: () => void;
  onUpgradesChanged: (newUpgrades: UpgradesState, newPoints: number) => void;
}

export const UpgradesModal: React.FC<UpgradesModalProps> = ({
  isOpen,
  points: initialPoints,
  upgrades: initialUpgrades,
  canUpgrade = false,
  onClose,
  onUpgradesChanged,
}) => {
  const [points, setPoints] = useState<number>(initialPoints);
  const [upgrades, setUpgrades] = useState<UpgradesState>(initialUpgrades);
  const [message, setMessage] = useState<string | null>(null);

  // Synchronize latest points and upgrades whenever the modal is opened
  useEffect(() => {
    if (isOpen) {
      const latestPts = getUpgradePoints();
      const latestUp = getUpgrades();
      setPoints(latestPts);
      setUpgrades(latestUp);
      setMessage(null);
    }
  }, [isOpen, initialPoints, initialUpgrades]);

  if (!isOpen) return null;

  const handleBuy = (key: keyof UpgradesState) => {
    if (!canUpgrade) {
      setMessage('プレイ中は強化できません（ゲームオーバー時に強化可能）');
      setTimeout(() => setMessage(null), 2500);
      return;
    }
    const res = buyUpgrade(key);
    if (res.success) {
      sound.playUpgrade();
      setPoints(res.newPoints);
      const updated = getUpgrades();
      setUpgrades(updated);
      onUpgradesChanged(updated, res.newPoints);
      setMessage(null);
    } else {
      setMessage('ポイントが不足しています');
      setTimeout(() => setMessage(null), 2000);
    }
  };

  const getEffectText = (key: keyof UpgradesState, level: number): string => {
    switch (key) {
      case 'bottomShield':
        return level === 0 ? '未習得（画面下の反射板なし）' : `耐久 ${level} 回（画面下の反射板でボールを跳ね返す）`;
      case 'power':
        return `ボール威力 ${1 + level}（ブロック耐久を ${1 + level} 削る）`;
      case 'brain':
        return level === 0 ? '未習得' : `10連破ごとに +1アイテムを ${level} 箇所生成`;
      case 'ghostBall':
        return `貫通弾確率 ${(level * 0.05).toFixed(2)}%（ブロックを跳ね返らず通過）`;
      case 'bombBox':
        return `爆破確率 ${(level * 0.5).toFixed(1)}%（破壊時に初期耐久分の爆破ダメージ）`;
      case 'fortune':
        return `自然+1アイテム出現率 +${(level * 2.5).toFixed(1)}%`;
      case 'durability':
        return level === 0 ? '残機 0（赤線到達で即終了）' : `残機 ${level} 機（はみ出したブロック数分消費して回避）`;
      case 'perfectGame':
        return `全消し時ボーナス: +${1 + level} 個（基本1球 + 強化${level}球）`;
      case 'chaosBounce':
        return `乱反射確率 ${(level * 0.05).toFixed(2)}%（跳ね返り時にランダム方向へ転換）`;
      default:
        return '';
    }
  };

  return (
    <div className="BricksAndBallsGame-module__eu0IHG__overlay" style={{ zIndex: 100 }}>
      <div
        className="BricksAndBallsGame-module__upgradeModal"
        role="dialog"
        aria-modal="true"
        aria-label="強くてニューゲーム画面"
      >
        {/* Header */}
        <div className="BricksAndBallsGame-module__upgradeHeader">
          <div>
            <h2 className="BricksAndBallsGame-module__upgradeTitle">
              {canUpgrade ? '強くてニューゲーム' : '所持能力の確認'}
            </h2>
            <p className="BricksAndBallsGame-module__upgradeSubtitle">
              {canUpgrade
                ? '階層が進むごとに獲得したポイントで能力を恒久強化'
                : '※プレイ中は強化できません。ゲームオーバー時に強化可能です。'}
            </p>
          </div>
          <div className="BricksAndBallsGame-module__upgradePointsPill">
            <span className="BricksAndBallsGame-module__upgradePointsLabel">所持ポイント</span>
            <strong className="BricksAndBallsGame-module__upgradePointsValue">{points}</strong>
            <small>pt</small>
          </div>
        </div>

        {message && (
          <div className="BricksAndBallsGame-module__upgradeNotice">
            {message}
          </div>
        )}

        {/* Scrollable Upgrades List */}
        <div className="BricksAndBallsGame-module__upgradeList">
          {UPGRADES_CONFIG.map((item) => {
            const currentLvl = upgrades[item.key] ?? 0;
            const cost = getUpgradeCost(item.key, currentLvl);
            const canAfford = points >= cost;

            return (
              <div
                key={item.key}
                className="BricksAndBallsGame-module__upgradeItem"
                data-active={currentLvl > 0 ? 'true' : 'false'}
              >
                <div className="BricksAndBallsGame-module__upgradeItemTop">
                  <div className="BricksAndBallsGame-module__upgradeNameWrap">
                    <span className="BricksAndBallsGame-module__upgradeName">{item.name}</span>
                    <span
                      className="BricksAndBallsGame-module__upgradeBadge"
                      data-level={currentLvl > 0 ? 'active' : 'zero'}
                    >
                      Lv.{currentLvl}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="BricksAndBallsGame-module__upgradeBuyBtn"
                    disabled={!canUpgrade || !canAfford}
                    onClick={() => handleBuy(item.key)}
                    aria-label={`${item.name}を強化（${cost}pt）`}
                    title={!canUpgrade ? 'ゲームオーバー時に強化できます' : `${cost}ptで強化`}
                  >
                    <span>{canUpgrade ? '強化' : '確認'}</span>
                    <strong>{cost}pt</strong>
                  </button>
                </div>

                <p className="BricksAndBallsGame-module__upgradeDesc">{item.description}</p>
                <div className="BricksAndBallsGame-module__upgradeEffect">
                  <span>現在効果:</span>
                  <strong>{getEffectText(item.key, currentLvl)}</strong>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer Actions (Reset button removed as requested) */}
        <div className="BricksAndBallsGame-module__upgradeFooter">
          <button
            type="button"
            className="BricksAndBallsGame-module__upgradeCloseBtn"
            style={{ width: '100%', flex: 1 }}
            onClick={onClose}
          >
            決定して閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
