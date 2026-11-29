// @ts-nocheck
/**
 * FaceScannerReusable - thin wrapper around FaceScanner for settings,
 * manager step-up, and the approve page.
 */

import React from 'react';
import FaceScanner from './FaceScanner';
import { tr } from '@/lib/i18n/tr';

interface FaceScannerReusableProps {
  onScanComplete?: (embedding: Float32Array, confidence: number) => void;
  onError?: (error: string) => void;
  onFallbackToPIN?: () => void;
  onTimeout?: () => void;
  compact?: boolean;
  autoStart?: boolean;
  showInstructions?: boolean;
  appearance?: 'dark' | 'light';
  timeoutMs?: number;
}

const FaceScannerReusable: React.FC<FaceScannerReusableProps> = ({
  onScanComplete,
  onError,
  onFallbackToPIN,
  onTimeout,
  compact = false,
  autoStart = true,
  showInstructions = false,
  appearance = 'dark',
  timeoutMs,
}) => {
  return (
    <div className={compact ? 'max-w-md mx-auto' : 'w-full'}>
      {showInstructions && (
        <div className={`mb-4 p-3 rounded-xl border ${appearance === 'light' ? 'bg-indigo-50 border-indigo-200' : 'bg-indigo-50 border-indigo-200'}`}>
          <p className="text-sm font-bold text-indigo-900 text-center">
            {tr("מרכז את הפנים שלך במסגרת וחכה לזיהוי אוטומטי")}
          </p>
        </div>
      )}

      <FaceScanner
        onScanComplete={onScanComplete}
        onError={onError}
        onFallbackToPIN={onFallbackToPIN}
        onTimeout={onTimeout}
        compact={compact}
        autoStart={autoStart}
        appearance={appearance}
        timeoutMs={timeoutMs}
      />
    </div>
  );
};

export default FaceScannerReusable;
