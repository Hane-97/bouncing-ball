import React from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      style={{
        position: 'fixed',
        bottom: '10px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 90,
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        borderRadius: '9999px',
        background: '#183f46',
        color: '#fbf7ee',
        border: '1px solid #2bb3a8',
        padding: '4px 10px',
        fontSize: '10px',
        fontWeight: 700,
        boxShadow: '0 4px 10px rgba(0,0,0,0.2)',
        pointerEvents: 'none',
      }}
    >
      <span
        style={{
          width: '6px',
          height: '6px',
          borderRadius: '50%',
          background: '#f0b429',
        }}
      />
      オフラインモードでプレイ中
    </div>
  );
};
