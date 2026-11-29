/**
 * Shared face-api model loading and video readiness helpers.
 * Prefer the local /models copy (tiny detector) so the Tailscale preview
 * does not depend on a CDN. Fall back to the jsDelivr SSD models.
 */
export const LOCAL_FACE_MODEL_URL = '/models';
export const CDN_FACE_MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/';
export const DEFAULT_SCAN_TIMEOUT_MS = 8000;
export const FACE_DETECT_INTERVAL_MS = 300;
export const FRAMES_TO_CAPTURE = 2;
export const MIN_VIDEO_READY_STATE = 2; // HAVE_CURRENT_DATA — Safari live streams may never reach 4

export function isVideoReadyForFaceScan(video) {
    if (!video) return false;
    const readyState = Number(video.readyState) || 0;
    if (readyState < MIN_VIDEO_READY_STATE) return false;
    if (Number(video.videoWidth) <= 0) return false;
    return true;
}

export async function loadFaceApiModels(faceapi, {
    localUrl = LOCAL_FACE_MODEL_URL,
    cdnUrl = CDN_FACE_MODEL_URL,
} = {}) {
    if (!faceapi?.nets) {
        return { ok: false, reason: 'models_unavailable' };
    }
    try {
        await Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri(localUrl),
            faceapi.nets.faceLandmark68TinyNet.loadFromUri(localUrl),
            faceapi.nets.faceRecognitionNet.loadFromUri(localUrl),
        ]);
        return { ok: true, source: 'local', detector: 'tiny' };
    } catch {
        try {
            await Promise.all([
                faceapi.nets.ssdMobilenetv1.loadFromUri(cdnUrl),
                faceapi.nets.faceLandmark68Net.loadFromUri(cdnUrl),
                faceapi.nets.faceRecognitionNet.loadFromUri(cdnUrl),
            ]);
            return { ok: true, source: 'cdn', detector: 'ssd' };
        } catch {
            return { ok: false, reason: 'models_unavailable' };
        }
    }
}

export function createDetectorOptions(faceapi, detector, {
    minConfidence = 0.5,
    scoreThreshold = 0.3,
    inputSize = 320,
} = {}) {
    if (detector === 'tiny' && faceapi?.TinyFaceDetectorOptions) {
        return new faceapi.TinyFaceDetectorOptions({ inputSize, scoreThreshold });
    }
    if (faceapi?.SsdMobilenetv1Options) {
        return new faceapi.SsdMobilenetv1Options({ minConfidence });
    }
    return undefined;
}

export function averageFaceEmbeddings(embeds) {
    const list = Array.isArray(embeds) ? embeds : [];
    if (list.length === 0) return new Float32Array(128);
    const dim = list[0].length || 128;
    const avg = new Float32Array(dim);
    for (let i = 0; i < dim; i += 1) {
        let sum = 0;
        for (const embed of list) sum += Number(embed[i]) || 0;
        avg[i] = sum / list.length;
    }
    return avg;
}
