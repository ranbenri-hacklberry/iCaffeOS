import React from 'react';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';

const { loadFaceApiModels } = vi.hoisted(() => ({ loadFaceApiModels: vi.fn() }));

vi.mock('@/lib/i18n/tr', () => ({ tr: (s, ...args) => args.length ? s.replace('{0}', args[0]).replace('{1}', args[1]) : s }));
vi.mock('@/lib/faceApiModels', async () => {
  const actual = await vi.importActual('@/lib/faceApiModels');
  return { ...actual, loadFaceApiModels };
});
vi.mock('face-api.js', () => ({
  nets: {},
  detectSingleFace: vi.fn(),
  TinyFaceDetectorOptions: function Tiny() {},
  SsdMobilenetv1Options: function Ssd() {},
}));
vi.mock('react-webcam', () => {
  const React = require('react');
  const Webcam = React.forwardRef((props, ref) => {
    React.useImperativeHandle(ref, () => ({
      video: { readyState: 2, videoWidth: 640, videoHeight: 480 },
    }));
    React.useEffect(() => {
      props.onUserMedia?.();
    }, []);
    return <video data-testid={props['data-testid'] || 'face-scan-video'} />;
  });
  Webcam.displayName = 'Webcam';
  return { default: Webcam };
});

import FaceScanner from './FaceScanner';

const here = dirname(fileURLToPath(import.meta.url));

describe('FaceScanner source contracts', () => {
  const src = readFileSync(join(here, 'FaceScanner.tsx'), 'utf8');
  const reusable = readFileSync(join(here, 'FaceScannerReusable.tsx'), 'utf8');

  it('uses a single Webcam for preview and detection, and accepts Safari readyState 2', () => {
    const webcamTags = src.match(/<Webcam[\s\n]/g) || [];
    expect(webcamTags).toHaveLength(1);
    expect(src).toContain('isVideoReadyForFaceScan');
    expect(src).not.toMatch(/readyState\s*!==\s*4/);
    expect(src).not.toMatch(/opacity:\s*0/);
  });

  it('times out clearly and forwards appearance, autoStart, and onTimeout through the reusable wrapper', () => {
    expect(src).toContain('onTimeout');
    expect(src).toContain('TIMEOUT');
    expect(src).toContain("appearance === 'light'");
    expect(reusable).toContain('onTimeout={onTimeout}');
    expect(reusable).toContain('appearance={appearance}');
    expect(reusable).toContain('autoStart={autoStart}');
    expect(reusable).toContain('onFallbackToPIN={onFallbackToPIN}');
  });
});

describe('FaceScanner behavior', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    loadFaceApiModels.mockResolvedValue({ ok: true, source: 'local', detector: 'tiny' });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('renders exactly one camera and reports a timeout with a usable retry', async () => {
    const onTimeout = vi.fn();
    render(<FaceScanner appearance="light" timeoutMs={8000} onTimeout={onTimeout} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getAllByTestId('face-scan-video')).toHaveLength(1);
    await act(async () => {
      vi.advanceTimersByTime(50);
      await Promise.resolve();
    });
    // models resolved + video ready (readyState 2) → scanning → 8s timeout
    await act(async () => {
      vi.advanceTimersByTime(9000);
      await Promise.resolve();
    });
    expect(onTimeout).toHaveBeenCalled();
    expect(screen.getByTestId('face-scan-timeout')).toBeInTheDocument();
    expect(screen.getByTestId('face-scan-status').textContent).toMatch(/לא הצלחנו לזהות את הפנים בזמן/);
    expect(screen.getByTestId('face-scan-retry')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('face-scan-retry'));
    expect(screen.getAllByTestId('face-scan-video')).toHaveLength(1);
  });

  it('surfaces a model-load failure instead of hanging', async () => {
    loadFaceApiModels.mockResolvedValue({ ok: false, reason: 'models_unavailable' });
    const onError = vi.fn();
    render(<FaceScanner appearance="light" onError={onError} />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onError).toHaveBeenCalled();
    expect(screen.getByTestId('face-scan-error')).toBeInTheDocument();
    expect(screen.queryByTestId('face-scan-video')).toBeNull();
  });
});
