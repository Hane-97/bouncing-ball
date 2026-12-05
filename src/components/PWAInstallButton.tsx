import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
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
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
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
          <span>保存</span>
        </button>

        {showIOSGuide && (
          <div
            className="BricksAndBallsGame-module__eu0IHG__overlay"
            style={{ zIndex: 130 }}
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="BricksAndBallsGame-module__eu0IHG__result"
              role="dialog"
              aria-modal="true"
              aria-label="ホーム画面への追加手順"
              style={{ maxWidth: '320px', textAlign: 'left' }}
              onClick={(e) => e.stopPropagation()}
            >
              <p className="BricksAndBallsGame-module__eu0IHG__kicker" style={{ textAlign: 'center' }}>
                ホーム画面に追加（PWA）
              </p>
              <h2 style={{ fontSize: '17px', margin: '4px 0 8px', textAlign: 'center', color: '#183f46' }}>
                オフラインでも遊べます
              </h2>
              <ol
                style={{
                  fontSize: '12px',
                  color: '#324b4f',
                  lineHeight: 1.6,
                  paddingLeft: '18px',
                  margin: '0 0 14px',
                }}
              >
                <li>
                  Safariの<strong>共有ボタン</strong>（□に↑のアイコン）をタップ
                </li>
                <li>
                  メニューを下へスクロールし、<strong>「ホーム画面に追加」</strong>をタップ
                </li>
                <li>
                  ホーム画面に「バウンシングボール」が追加され、以降は<strong>オフラインでも起動</strong>できます
                </li>
              </ol>
              <button
                type="button"
                className="BricksAndBallsGame-module__eu0IHG__primary"
                style={{ width: '100%' }}
                onClick={() => setShowIOSGuide(false)}
              >
                閉じる
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
