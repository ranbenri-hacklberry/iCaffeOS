// @ts-nocheck
/**
 * FaceScanner - webcam face capture for manager step-up and enrollment.
 * Uses a single visible <Webcam> for both preview and face-api. A second,
 * hidden camera steals the stream in Safari and never reaches a ready state.
 * Safari live streams often stay at readyState 2/3, so we do not require 4.
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import Webcam from 'react-webcam';
import * as faceapi from 'face-api.js';
import { motion } from 'framer-motion';
import { Camera, Loader2, CheckCircle, AlertCircle } from 'lucide-react';
import { tr } from '@/lib/i18n/tr';
import {
  loadFaceApiModels,
  createDetectorOptions,
  isVideoReadyForFaceScan,
  averageFaceEmbeddings,
  DEFAULT_SCAN_TIMEOUT_MS,
  FACE_DETECT_INTERVAL_MS,
  FRAMES_TO_CAPTURE,
} from '@/lib/faceApiModels';

interface FaceScannerProps {
  onScanComplete?: (embedding: Float32Array, confidence: number) => void;
  onError?: (error: string) => void;
  onFallbackToPIN?: () => void;
  onTimeout?: () => void;
  autoStart?: boolean;
  compact?: boolean;
  appearance?: 'dark' | 'light';
  timeoutMs?: number;
}

type ScanState = 'LOADING_MODELS' | 'READY' | 'SCANNING' | 'SUCCESS' | 'ERROR' | 'NO_FACE' | 'TIMEOUT';

export const FaceScanner: React.FC<FaceScannerProps> = ({
  onScanComplete,
  onError,
  onFallbackToPIN,
  onTimeout,
  autoStart = true,
  compact = false,
  appearance = 'dark',
  timeoutMs = DEFAULT_SCAN_TIMEOUT_MS,
}) => {
  const webcamRef = useRef(null);
  const intervalRef = useRef(null);
  const completedRef = useRef(false);
  const embeddingsRef = useRef([]);
  const detectorRef = useRef('tiny');
  const onScanCompleteRef = useRef(onScanComplete);
  const onErrorRef = useRef(onError);
  const onTimeoutRef = useRef(onTimeout);
  const onFallbackRef = useRef(onFallbackToPIN);

  const [scanState, setScanState] = useState('LOADING_MODELS');
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [confidence, setConfidence] = useState(0);
  const [captureCount, setCaptureCount] = useState(0);
  const [statusMessage, setStatusMessage] = useState(tr('טוען מודלים לזיהוי פנים...'));

  const light = appearance === 'light';
  const frameSize = compact ? 200 : 280;
  const showCamera = scanState === 'LOADING_MODELS' || scanState === 'READY'
    || scanState === 'SCANNING' || scanState === 'NO_FACE';

  useEffect(() => { onScanCompleteRef.current = onScanComplete; }, [onScanComplete]);
  useEffect(() => { onErrorRef.current = onError; }, [onError]);
  useEffect(() => { onTimeoutRef.current = onTimeout; }, [onTimeout]);
  useEffect(() => { onFallbackRef.current = onFallbackToPIN; }, [onFallbackToPIN]);

  const stopLoop = useCallback(() => {
    if (intervalRef.current) {
      clearTimeout(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadModels = async () => {
      setStatusMessage(tr('טוען מודלים לזיהוי פנים...'));
      const loaded = await loadFaceApiModels(faceapi);
      if (cancelled) return;
      if (!loaded.ok) {
        setScanState('ERROR');
        setStatusMessage(tr('לא הצלחנו לטעון את מודלי זיהוי הפנים'));
        onErrorRef.current?.(tr('לא הצלחנו לטעון את מודלי זיהוי הפנים'));
        return;
      }
      detectorRef.current = loaded.detector;
      setModelsLoaded(true);
      setScanState('READY');
      setStatusMessage(tr('המצלמה מוכנה'));
    };
    loadModels();
    return () => { cancelled = true; };
  }, []);

  const markVideoReady = useCallback(() => {
    const check = () => {
      if (isVideoReadyForFaceScan(webcamRef.current?.video)) {
        setVideoReady(true);
        return;
      }
      window.setTimeout(check, 100);
    };
    check();
  }, []);

  const handleScanSuccess = useCallback(async (embedding, conf) => {
    if (completedRef.current) return;
    completedRef.current = true;
    stopLoop();
    setStatusMessage(tr('בודק זיהוי...'));
    try {
      const result = await onScanCompleteRef.current?.(embedding, conf);
      if (result && result.ok === false) {
        completedRef.current = false;
        embeddingsRef.current = [];
        setCaptureCount(0);
        setConfidence(0);
        setScanState('ERROR');
        setStatusMessage(result.message || tr('לא הצלחנו לזהות את הפנים'));
        return;
      }
      setScanState('SUCCESS');
      setStatusMessage(tr('הפנים זוהו'));
    } catch (err) {
      const name = err?.name || 'Error';
      if (typeof console !== 'undefined' && console.info) {
        console.info('[face-scan] verify failed', name);
      }
      completedRef.current = false;
      embeddingsRef.current = [];
      setCaptureCount(0);
      setScanState('ERROR');
      setStatusMessage(tr('לא הצלחנו לזהות את הפנים'));
    }
  }, [stopLoop]);

  const detectOnce = useCallback(async () => {
    const video = webcamRef.current?.video;
    if (!isVideoReadyForFaceScan(video) || completedRef.current) return;
    try {
      const options = createDetectorOptions(faceapi, detectorRef.current);
      const useTinyLandmarks = detectorRef.current === 'tiny';
      const detection = await faceapi
        .detectSingleFace(video, options)
        .withFaceLandmarks(useTinyLandmarks)
        .withFaceDescriptor();
      if (detection) {
        const { descriptor, detection: box } = detection;
        const faceConfidence = Math.min((box?.score || 0) * 100, 99);
        setConfidence(faceConfidence);
        embeddingsRef.current = [...embeddingsRef.current, descriptor];
        const count = embeddingsRef.current.length;
        setCaptureCount(count);
        setStatusMessage(tr('מצלם... {0}/{1}', count, FRAMES_TO_CAPTURE));
        if (count >= FRAMES_TO_CAPTURE) {
          handleScanSuccess(averageFaceEmbeddings(embeddingsRef.current), faceConfidence);
        }
      }
    } catch (err) {
      const name = err?.name || 'Error';
      if (typeof console !== 'undefined' && console.info) {
        console.info('[face-scan] detect failed', name);
      }
    }
  }, [handleScanSuccess]);

  useEffect(() => {
    if (!autoStart || !modelsLoaded || !videoReady) return undefined;
    if (scanState !== 'READY' && scanState !== 'SCANNING') return undefined;
    setScanState('SCANNING');
    setStatusMessage(tr('יישר את הפנים למצלמה...'));
    let cancelled = false;
    const tick = async () => {
      if (cancelled || completedRef.current) return;
      await detectOnce();
      if (cancelled || completedRef.current) return;
      intervalRef.current = setTimeout(tick, FACE_DETECT_INTERVAL_MS);
    };
    intervalRef.current = setTimeout(tick, 150);
    return () => {
      cancelled = true;
      stopLoop();
    };
  }, [autoStart, modelsLoaded, videoReady, scanState, detectOnce, stopLoop]);

  useEffect(() => {
    if (scanState !== 'SCANNING' && scanState !== 'NO_FACE') return undefined;
    const timeout = setTimeout(() => {
      if (completedRef.current) return;
      stopLoop();
      setScanState('TIMEOUT');
      setStatusMessage(tr('לא הצלחנו לזהות את הפנים בזמן'));
      onTimeoutRef.current?.();
      onFallbackRef.current?.();
    }, timeoutMs);
    return () => clearTimeout(timeout);
  }, [scanState, timeoutMs, stopLoop]);

  useEffect(() => () => stopLoop(), [stopLoop]);

  const handleCameraError = () => {
    setScanState('ERROR');
    setStatusMessage(tr('אין גישה למצלמה'));
    onErrorRef.current?.(tr('לא הצלחנו לפתוח את המצלמה'));
  };

  const handleRetry = () => {
    completedRef.current = false;
    embeddingsRef.current = [];
    setCaptureCount(0);
    setConfidence(0);
    setScanState(modelsLoaded ? 'READY' : 'LOADING_MODELS');
    setStatusMessage(modelsLoaded ? tr('המצלמה מוכנה') : tr('טוען מודלים לזיהוי פנים...'));
  };

  const statusClass = light ? 'text-slate-700' : 'text-white/90';
  const mutedClass = light ? 'text-slate-500' : 'text-white/60';
  const frameClass = light
    ? 'bg-slate-100 border-2 border-slate-200 shadow-lg shadow-slate-300/40'
    : 'bg-white/5 border-2 border-white/20 shadow-2xl shadow-purple-500/20';

  return (
    <div className="relative w-full flex items-center justify-center" data-testid="face-scanner">
      <div className="flex flex-col items-center gap-4">
        {showCamera && (
          <div className="relative">
            {scanState === 'SCANNING' && captureCount > 0 && (
              <motion.div
                animate={{ scale: [1, 1.04, 1], opacity: [0.6, 1, 0.6] }}
                transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                className={`absolute inset-0 rounded-full border-4 ${light ? 'border-indigo-500' : 'border-cyan-400'}`}
                style={{ width: frameSize, height: frameSize }}
              />
            )}
            <div
              className={`rounded-full overflow-hidden relative ${frameClass}`}
              style={{ width: frameSize, height: frameSize }}
            >
              <Webcam
                ref={webcamRef}
                audio={false}
                mirrored={true}
                screenshotFormat="image/jpeg"
                videoConstraints={{ width: 640, height: 480, facingMode: 'user' }}
                onUserMedia={markVideoReady}
                onUserMediaError={handleCameraError}
                className="w-full h-full object-cover"
                data-testid="face-scan-video"
              />
              {scanState === 'LOADING_MODELS' && (
                <div className={`absolute inset-0 flex items-center justify-center ${light ? 'bg-white/60' : 'bg-black/40'}`}>
                  <Loader2 className={`w-10 h-10 animate-spin ${light ? 'text-indigo-600' : 'text-purple-300'}`} />
                </div>
              )}
              {confidence > 0 && (
                <div className="absolute bottom-3 left-0 right-0 flex justify-center">
                  <div className={`px-3 py-1 rounded-full ${light ? 'bg-white/90 text-emerald-700' : 'bg-black/60 text-green-400'}`}>
                    <span className="text-xs font-medium">{confidence.toFixed(0)}%</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {scanState === 'SUCCESS' && (
          <div className="flex flex-col items-center gap-3">
            <CheckCircle className={`w-16 h-16 ${light ? 'text-emerald-600' : 'text-green-400'}`} />
          </div>
        )}

        {(scanState === 'ERROR' || scanState === 'TIMEOUT') && (
          <div
            className="flex flex-col items-center gap-3"
            data-testid={scanState === 'TIMEOUT' ? 'face-scan-timeout' : 'face-scan-error'}
          >
            <AlertCircle className={`w-12 h-12 ${light ? 'text-amber-600' : 'text-red-400'}`} />
          </div>
        )}

        <div className={`flex items-center gap-2 ${statusClass}`}>
          {showCamera && <Camera className={`w-4 h-4 ${light ? 'text-indigo-600' : 'text-purple-400'}`} />}
          <p className="text-sm font-medium text-center" data-testid="face-scan-status">{statusMessage}</p>
        </div>

        {(scanState === 'ERROR' || scanState === 'TIMEOUT') && (
          <>
            <p className={`text-xs text-center ${mutedClass}`}>
              {tr('אפשר לנסות שוב, או להשתמש בטביעת אצבע או בקוד במכשיר המנהל')}
            </p>
            <button
              type="button"
              onClick={handleRetry}
              className={`px-4 py-2 rounded-xl text-sm font-bold ${light ? 'bg-indigo-600 text-white' : 'bg-purple-500 text-white'}`}
              data-testid="face-scan-retry"
            >
              {tr('נסו שוב')}
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default FaceScanner;
