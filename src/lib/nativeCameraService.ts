import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { PointPhotoRef } from '../types/models';
import {
  isElectronDesktop,
  persistPhotoToDesktopStorage,
} from '../utils/nativePlatform';

const CAMERA_CHECKPOINT_PATH = 'checkpoints/pending_camera_context.json';
const CAMERA_CHECKPOINT_STORAGE_KEY = 'havoc_pending_camera_checkpoint';

export interface PreCameraCheckpoint {
  activeServiceId: string;
  activePointId: string;
  lat?: number;
  lng?: number;
  savedAt: string;
}

export interface CopiedNativeMediaResult {
  photoRef: PointPhotoRef;
  localFileUri: string;
  previewSrc: string;
}

export async function savePreCameraCheckpoint(
  ctx: PreCameraCheckpoint,
): Promise<void> {
  const payload = JSON.stringify(ctx);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CAMERA_CHECKPOINT_STORAGE_KEY, payload);
    }
  } catch {
    // ignore quota errors
  }

  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.writeFile({
        path: CAMERA_CHECKPOINT_PATH,
        data: payload,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
        recursive: true,
      });
    } catch {
      // Non-blocking fallback
    }
  }
}

export async function loadPreCameraCheckpoint(): Promise<PreCameraCheckpoint | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await Filesystem.readFile({
        path: CAMERA_CHECKPOINT_PATH,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
      });
      if (typeof res.data === 'string' && res.data.trim()) {
        return JSON.parse(res.data) as PreCameraCheckpoint;
      }
    } catch {
      // Fallback to localStorage
    }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CAMERA_CHECKPOINT_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as PreCameraCheckpoint;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function clearPreCameraCheckpoint(): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CAMERA_CHECKPOINT_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.deleteFile({
        path: CAMERA_CHECKPOINT_PATH,
        directory: Directory.Data,
      });
    } catch {
      // ignore if absent
    }
  }
}

/**
 * Copia diretamente a imagem nativa retornada pela câmera para
 * `Directory.Data/havoc_media/${serviceId}/${pointId}_${Date.now()}.jpg`
 * usando `Filesystem.copy`, sem passar por Base64/FileReader/fetch na RAM.
 */
export async function copyCapturedUriToMediaDir(
  sourcePath: string,
  serviceId: string,
  pointId: string,
  lat: number,
  lng: number,
  altitude?: number,
): Promise<CopiedNativeMediaResult> {
  const timestampMs = Date.now();
  const safePointId = pointId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeServiceId = serviceId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${safePointId}_${timestampMs}.jpg`;
  const dirPath = `havoc_media/${safeServiceId}`;
  const relativePath = `${dirPath}/${fileName}`;
  const photoId = `ph-${timestampMs}-${Math.random().toString(36).slice(2, 6)}`;

  try {
    await Filesystem.mkdir({
      path: dirPath,
      directory: Directory.Data,
      recursive: true,
    });
  } catch {
    // Diretório já pode existir
  }

  let localFileUri = relativePath;
  if (sourcePath.startsWith('data:')) {
    const base64 = sourcePath.split(',')[1] ?? '';
    const writeRes = await Filesystem.writeFile({
      path: relativePath,
      data: base64,
      directory: Directory.Data,
      recursive: true,
    });
    localFileUri = writeRes.uri;
  } else {
    const copyRes = await Filesystem.copy({
      from: sourcePath,
      to: relativePath,
      toDirectory: Directory.Data,
    });
    localFileUri = copyRes.uri;
  }

  const previewSrc = Capacitor.isNativePlatform()
    ? Capacitor.convertFileSrc(localFileUri)
    : localFileUri;

  return {
    photoRef: {
      id: photoId,
      fileName,
      relativePath,
      uri: localFileUri,
      displayUrl: previewSrc,
      timestamp: new Date(timestampMs).toISOString(),
      lat,
      lng,
      altitude,
    },
    localFileUri,
    previewSrc,
  };
}

/**
 * Captura foto na câmera nativa do Android via `@capacitor/camera` calibrado (`width: 1600`, `height: 1600`, `quality: 75`, `CameraResultType.Uri`),
 * copia imediatamente via `Filesystem.copy` para `Directory.Data/havoc_media/${serviceId}/` sem carregar bytes em RAM.
 */
export async function captureNativePhotoToMediaDir(
  serviceId: string,
  pointId: string,
  lat: number,
  lng: number,
  altitude?: number,
): Promise<CopiedNativeMediaResult | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  const photo = await Camera.getPhoto({
    quality: 75,
    width: 1600,
    height: 1600,
    allowEditing: false,
    resultType: CameraResultType.Uri,
    source: CameraSource.Camera,
    correctOrientation: true,
    saveToGallery: false,
  });

  const sourceUri = photo.path || photo.webPath;
  if (!sourceUri) {
    throw new Error('A câmera nativa não retornou o caminho da imagem capturada.');
  }

  return copyCapturedUriToMediaDir(sourceUri, serviceId, pointId, lat, lng, altitude);
}

/**
 * Captura foto via @capacitor/camera usando estritamente CameraResultType.Uri
 * (quality: 75, width: 1600, height: 1600, correctOrientation: true, saveToGallery: false).
 */
export async function captureNativeHighResPhoto(): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  const photo = await Camera.getPhoto({
    quality: 75,
    width: 1600,
    height: 1600,
    allowEditing: false,
    resultType: CameraResultType.Uri,
    source: CameraSource.Camera,
    correctOrientation: true,
    saveToGallery: false,
  });

  if (photo.path) {
    return Capacitor.convertFileSrc(photo.path);
  }
  if (photo.webPath) {
    return photo.webPath;
  }
  throw new Error('A câmera nativa não retornou a imagem capturada.');
}

/**
 * Persiste a foto final carimbada no armazenamento interno do app (Directory.Data)
 * quando em plataforma nativa Android, evitando depender apenas da RAM.
 */
export async function persistStampedPhotoToDevice(
  photoId: string,
  jpegDataUrl: string,
): Promise<string | undefined> {
  if (isElectronDesktop()) {
    return persistPhotoToDesktopStorage(photoId, jpegDataUrl);
  }
  if (!Capacitor.isNativePlatform()) {
    return undefined;
  }
  try {
    const base64 = jpegDataUrl.includes(',')
      ? jpegDataUrl.split(',')[1]
      : jpegDataUrl;
    if (!base64) return undefined;
    const res = await Filesystem.writeFile({
      path: `havoc_photos/${photoId}.jpg`,
      data: base64,
      directory: Directory.Data,
      recursive: true,
    });
    return res.uri;
  } catch {
    return undefined;
  }
}

/**
 * Solicita stream de vídeo WebRTC em resolução controlada.
 */
export async function openMaxResCameraStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1280 },
      height: { ideal: 960 },
    },
    audio: false,
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Falha ao converter foto capturada.'));
    reader.onerror = () => reject(new Error('Erro ao ler imagem capturada.'));
    reader.readAsDataURL(blob);
  });
}

let photoProcessingChain: Promise<unknown> = Promise.resolve();

/**
 * Executa o processamento/redimensionamento/carimbo de fotos estritamente
 * uma por vez em fila sequencial, evitando picos de memória RAM em aparelhos de 4GB-6GB.
 */
export function enqueuePhotoProcessing<T>(task: () => Promise<T>): Promise<T> {
  const next = photoProcessingChain.then(task, task);
  photoProcessingChain = next.catch(() => {});
  return next;
}

/**
 * Captura foto de um MediaStream WebRTC limpando o canvas temporário imediatamente após o uso.
 */
export async function captureHighResFromStream(
  video: HTMLVideoElement,
  stream: MediaStream | null,
): Promise<string> {
  const track = stream?.getVideoTracks?.()[0];
  const win = window as unknown as {
    ImageCapture?: new (t: MediaStreamTrack) => {
      takePhoto: () => Promise<Blob>;
    };
  };

  if (track && typeof win.ImageCapture === 'function') {
    try {
      const imageCapture = new win.ImageCapture(track);
      const blob = await imageCapture.takePhoto();
      if (blob && blob.size > 0) {
        return await blobToDataUrl(blob);
      }
    } catch {
      // Fallback para captura do frame do vídeo
    }
  }

  const canvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    canvas.width = Math.min(1024, video.videoWidth || 1024);
    canvas.height = Math.round(
      ((video.videoHeight || 768) / (video.videoWidth || 1024)) * canvas.width,
    );
    ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contexto Canvas 2D indisponível.');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.68);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    ctx = null;
  }
}
