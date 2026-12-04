import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Directory, Filesystem } from '@capacitor/filesystem';
import {
  isElectronDesktop,
  persistPhotoToDesktopStorage,
} from '../utils/nativePlatform';

/**
 * Captura foto na resolução nativa do sensor no Android via @capacitor/camera
 * usando CameraResultType.Uri (zero alocação de Base64 gigante na RAM da WebView).
 * Retorna URL segura via Capacitor.convertFileSrc(photo.path) ou null no Desktop.
 */
export async function captureNativeHighResPhoto(): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  const photo = await Camera.getPhoto({
    quality: 92,
    allowEditing: false,
    resultType: CameraResultType.Uri,
    source: CameraSource.Camera,
    correctOrientation: true,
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
 * Solicita stream de vídeo WebRTC na resolução máxima suportada pelo sensor (4K ideal).
 */
export async function openMaxResCameraStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 4096 },
      height: { ideal: 3072 },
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
 * uma por vez em fila sequencial, evitando picos de memória RAM em tablets de 4GB.
 */
export function enqueuePhotoProcessing<T>(task: () => Promise<T>): Promise<T> {
  const next = photoProcessingChain.then(task, task);
  photoProcessingChain = next.catch(() => {});
  return next;
}

/**
 * Captura foto em resolução máxima do sensor a partir de um MediaStream WebRTC:
 * usa ImageCapture.takePhoto() quando disponível (foto cheia do sensor),
 * com fallback para o frame completo (videoWidth x videoHeight) em JPEG 0.80,
 * limpando o canvas temporário imediatamente após o uso.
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
      // Fallback para captura do frame em resolução total do vídeo
    }
  }

  const canvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    canvas.width = video.videoWidth || 1600;
    canvas.height = video.videoHeight || 1200;
    ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contexto Canvas 2D indisponível.');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.80);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    ctx = null;
  }
}
