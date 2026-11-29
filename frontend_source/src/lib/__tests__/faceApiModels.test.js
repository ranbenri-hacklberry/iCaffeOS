import { describe, it, expect, vi } from 'vitest';
import {
  isVideoReadyForFaceScan,
  loadFaceApiModels,
  createDetectorOptions,
  averageFaceEmbeddings,
  MIN_VIDEO_READY_STATE,
  DEFAULT_SCAN_TIMEOUT_MS,
} from '../faceApiModels';

describe('isVideoReadyForFaceScan', () => {
  it('accepts Safari live streams that stay at readyState 2 or 3', () => {
    expect(isVideoReadyForFaceScan({ readyState: 2, videoWidth: 640 })).toBe(true);
    expect(isVideoReadyForFaceScan({ readyState: 3, videoWidth: 640 })).toBe(true);
    expect(isVideoReadyForFaceScan({ readyState: 4, videoWidth: 640 })).toBe(true);
  });

  it('rejects a missing, empty, or still-loading video', () => {
    expect(isVideoReadyForFaceScan(null)).toBe(false);
    expect(isVideoReadyForFaceScan({ readyState: 1, videoWidth: 640 })).toBe(false);
    expect(isVideoReadyForFaceScan({ readyState: 4, videoWidth: 0 })).toBe(false);
    expect(MIN_VIDEO_READY_STATE).toBe(2);
  });
});

describe('loadFaceApiModels', () => {
  it('prefers the local tiny models and falls back to the CDN', async () => {
    const local = {
      nets: {
        tinyFaceDetector: { loadFromUri: vi.fn().mockResolvedValue(true) },
        faceLandmark68TinyNet: { loadFromUri: vi.fn().mockResolvedValue(true) },
        faceRecognitionNet: { loadFromUri: vi.fn().mockResolvedValue(true) },
        ssdMobilenetv1: { loadFromUri: vi.fn() },
        faceLandmark68Net: { loadFromUri: vi.fn() },
      },
    };
    const localResult = await loadFaceApiModels(local);
    expect(localResult).toEqual({ ok: true, source: 'local', detector: 'tiny' });
    expect(local.nets.ssdMobilenetv1.loadFromUri).not.toHaveBeenCalled();

    const fallback = {
      nets: {
        tinyFaceDetector: { loadFromUri: vi.fn().mockRejectedValue(new Error('missing')) },
        faceLandmark68TinyNet: { loadFromUri: vi.fn().mockRejectedValue(new Error('missing')) },
        faceRecognitionNet: { loadFromUri: vi.fn().mockRejectedValue(new Error('missing')) },
        ssdMobilenetv1: { loadFromUri: vi.fn().mockResolvedValue(true) },
        faceLandmark68Net: { loadFromUri: vi.fn().mockResolvedValue(true) },
      },
    };
    // recognition net is also at CDN in the fallback path; stub it resolved after first reject
    fallback.nets.faceRecognitionNet.loadFromUri
      .mockRejectedValueOnce(new Error('missing'))
      .mockResolvedValueOnce(true);
    const cdnResult = await loadFaceApiModels(fallback);
    expect(cdnResult).toEqual({ ok: true, source: 'cdn', detector: 'ssd' });
  });

  it('reports models_unavailable when both sources fail', async () => {
    const fail = {
      nets: {
        tinyFaceDetector: { loadFromUri: vi.fn().mockRejectedValue(new Error('x')) },
        faceLandmark68TinyNet: { loadFromUri: vi.fn().mockRejectedValue(new Error('x')) },
        faceRecognitionNet: { loadFromUri: vi.fn().mockRejectedValue(new Error('x')) },
        ssdMobilenetv1: { loadFromUri: vi.fn().mockRejectedValue(new Error('x')) },
        faceLandmark68Net: { loadFromUri: vi.fn().mockRejectedValue(new Error('x')) },
      },
    };
    const result = await loadFaceApiModels(fail);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('models_unavailable');
  });
});

describe('createDetectorOptions and averageFaceEmbeddings', () => {
  it('builds tiny and ssd options', () => {
    const faceapi = {
      TinyFaceDetectorOptions: function Tiny(opts) { this.opts = opts; this.kind = 'tiny'; },
      SsdMobilenetv1Options: function Ssd(opts) { this.opts = opts; this.kind = 'ssd'; },
    };
    expect(createDetectorOptions(faceapi, 'tiny').kind).toBe('tiny');
    expect(createDetectorOptions(faceapi, 'ssd').kind).toBe('ssd');
  });

  it('averages 128-d embeddings', () => {
    const a = new Float32Array(128).fill(0);
    const b = new Float32Array(128).fill(2);
    const avg = averageFaceEmbeddings([a, b]);
    expect(avg[0]).toBe(1);
    expect(avg.length).toBe(128);
  });

  it('keeps a short default scan timeout', () => {
    expect(DEFAULT_SCAN_TIMEOUT_MS).toBe(8000);
  });
});
