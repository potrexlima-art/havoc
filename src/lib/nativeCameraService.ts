import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';

/**
 * Captura foto na resolução nativa máxima do sensor no Android via @capacitor/camera.
 * Retorna null quando não está em plataforma nativa (para acionar o fallback WebRTC/File).
 */
export async function captureNativeHighResPhoto(): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  const photo = await Camera.getPhoto({
    quality: 95,
    allowEditing: false,
    resultType: CameraResultType.DataUrl,
    source: CameraSource.Camera,
    correctOrientation: true,
  });

  if (!photo.dataUrl) {
    throw new Error('A câmera nativa não retornou a imagem capturada.');
  }
  return photo.dataUrl;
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

/**
 * Captura foto em resolução máxima do sensor a partir de um MediaStream WebRTC:
 * usa ImageCapture.takePhoto() quando disponível (foto cheia do sensor),
 * com fallback para o frame completo (videoWidth x videoHeight) em JPEG 0.92.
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
  canvas.width = video.videoWidth || 1920;
  canvas.height = video.videoHeight || 1080;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto Canvas 2D indisponível.');
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.92);
}
