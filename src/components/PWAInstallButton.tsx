import React from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, install } = usePWAInstall();

  if (isInstalled || !isInstallable) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={install}
      title="ホーム画面に追加してオフラインで遊ぶ"
      style={{
        fontSize: '11px',
        fontWeight: 800,
        color: '#183f46',
        background: '#e0f2fe',
        border: '1.5px solid #38bdf8',
        borderRadius: '8px',
        padding: '3px 7px',
        cursor: 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        gap: '3px',
      }}
    >
      <Download className="w-3.5 h-3.5" />
      <span>アプリ化</span>
    </button>
  );
};
