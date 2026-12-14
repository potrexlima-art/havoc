import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { PointPhotoRef } from '../types/models';
import {
  isElectronDesktop,
  persistPhotoToDesktopStorage,
  readPhotoFromDesktopStorage,
} from '../utils/nativePlatform';

export const MAX_NATIVE_PHOTO_DIMENSION = 4096;
export const HIGH_RES_JPEG_QUALITY = 0.96;

export const PHOTO_KIND_TAGS = [
  'Geral',
  'Placa',
  'Topo',
  'Base',
  'Detalhe',
] as const;

export type PhotoKindTag = (typeof PHOTO_KIND_TAGS)[number];

function sanitizePathSegment(raw: string, fallback = 'item'): string {
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return clean || fallback;
}

/**
 * Gera nome padronizado de arquivo físico `.jpg` (ex.: `PT-001_Geral.jpg`, `PT-001_Placa.jpg`),
 * evitando colisão caso já exista uma foto com a mesma tag para aquele ponto.
 */
export function buildStandardizedPhotoFileName(
  pointCode: string,
  photoTag = 'Geral',
  existingFileNames: string[] = [],
): string {
  const safeCode = sanitizePathSegment(pointCode || 'PONTO', 'PONTO').toUpperCase();
  const safeTag = sanitizePathSegment(photoTag || 'Geral', 'Geral');
  const existingSet = new Set(existingFileNames.map((n) => n.toLowerCase()));
  const baseName = `${safeCode}_${safeTag}.jpg`;
  if (!existingSet.has(baseName.toLowerCase())) {
    return baseName;
  }
  for (let i = 2; i < 999; i++) {
    const candidate = `${safeCode}_${safeTag}_${String(i).padStart(2, '0')}.jpg`;
    if (!existingSet.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return `${safeCode}_${safeTag}_${Date.now()}.jpg`;
}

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
 * Grava uma cópia física da foto `.jpg` na pasta pública do projeto no dispositivo
 * (`Directory.Documents/Havoc_Fotos/<Projeto>/<fileName>`), mantendo resiliência se falhar.
 */
export async function persistPhotoToProjectDocumentsFolder(
  projectName: string,
  fileName: string,
  dataUrlOrBase64OrPath: string,
): Promise<string | undefined> {
  if (!Capacitor.isNativePlatform() || !dataUrlOrBase64OrPath) {
    return undefined;
  }
  const safeProj = sanitizePathSegment(projectName || 'Havoc_Projeto', 'Havoc_Projeto');
  const safeFile = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const docDir = `Havoc_Fotos/${safeProj}`;
  const docPath = `${docDir}/${safeFile}`;

  try {
    try {
      await Filesystem.mkdir({
        path: docDir,
        directory: Directory.Documents,
        recursive: true,
      });
    } catch {
      // Diretório já pode existir
    }

    if (
      dataUrlOrBase64OrPath.startsWith('file://') ||
      dataUrlOrBase64OrPath.startsWith('/') ||
      dataUrlOrBase64OrPath.startsWith('content://')
    ) {
      const copyRes = await Filesystem.copy({
        from: dataUrlOrBase64OrPath,
        to: docPath,
        toDirectory: Directory.Documents,
      });
      return copyRes.uri;
    }

    const base64 = dataUrlOrBase64OrPath.includes(',')
      ? dataUrlOrBase64OrPath.split(',')[1] ?? ''
      : dataUrlOrBase64OrPath;
    if (!base64) return undefined;
    const res = await Filesystem.writeFile({
      path: docPath,
      data: base64,
      directory: Directory.Documents,
      recursive: true,
    });
    return res.uri;
  } catch {
    return undefined;
  }
}

/**
 * Grava foto JPEG processada em `Directory.Data/havoc_media/<serviceId>/<fileName>`
 * (para sync LAN / ZIP / offline) e espelha em `Documents/Havoc_Fotos/<Projeto>/`.
 */
export async function persistPhotoBytesToMediaDir(
  serviceId: string,
  projectName: string,
  fileName: string,
  jpegDataUrl: string,
  photoIdForDesktop?: string,
): Promise<{
  localFileUri?: string;
  relativePath: string;
  fileName: string;
  documentsUri?: string;
}> {
  const safeServiceId = sanitizePathSegment(serviceId || 'srv', 'srv');
  const safeFile = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const dirPath = `havoc_media/${safeServiceId}`;
  const relativePath = `${dirPath}/${safeFile}`;

  if (isElectronDesktop()) {
    const uri = await persistPhotoToDesktopStorage(
      photoIdForDesktop || safeFile.replace(/\.jpg$/i, ''),
      jpegDataUrl,
    );
    return { localFileUri: uri, relativePath, fileName: safeFile };
  }

  if (!Capacitor.isNativePlatform()) {
    return { relativePath, fileName: safeFile };
  }

  let localFileUri: string | undefined;
  try {
    try {
      await Filesystem.mkdir({
        path: dirPath,
        directory: Directory.Data,
        recursive: true,
      });
    } catch {
      // Diretório já pode existir
    }
    const base64 = jpegDataUrl.includes(',')
      ? jpegDataUrl.split(',')[1] ?? ''
      : jpegDataUrl;
    if (base64) {
      const writeRes = await Filesystem.writeFile({
        path: relativePath,
        data: base64,
        directory: Directory.Data,
        recursive: true,
      });
      localFileUri = writeRes.uri;
    }
  } catch {
    // Fallback não-bloqueante
  }

  const documentsUri = await persistPhotoToProjectDocumentsFolder(
    projectName,
    safeFile,
    jpegDataUrl,
  );

  return {
    localFileUri,
    relativePath,
    fileName: safeFile,
    documentsUri,
  };
}

/**
 * Resolve o JPEG DataURL completo de uma foto lendo do disco quando `dataUrl`
 * tiver sido omitido da RAM (modo Android nativo anti-OOM).
 */
export async function readPhotoDataUrlFromDisk(photo: {
  id: string;
  dataUrl?: string;
  relativePath?: string;
  localFileUri?: string;
  fileName?: string;
  projectId?: string;
}): Promise<string | null> {
  if (photo.dataUrl && photo.dataUrl.startsWith('data:image/')) {
    return photo.dataUrl;
  }

  if (isElectronDesktop()) {
    const desk = await readPhotoFromDesktopStorage(photo.id);
    if (desk) return desk;
  }

  if (Capacitor.isNativePlatform()) {
    const candidateDataPaths: string[] = [];
    if (photo.relativePath) candidateDataPaths.push(photo.relativePath);
    if (photo.projectId && photo.fileName) {
      const safeService = sanitizePathSegment(photo.projectId, 'srv');
      const safeFile = photo.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const constructed = `havoc_media/${safeService}/${safeFile}`;
      if (!candidateDataPaths.includes(constructed)) {
        candidateDataPaths.push(constructed);
      }
      const constructedPoda = `havoc_media/${safeService}/podas/${safeFile}`;
      if (!candidateDataPaths.includes(constructedPoda)) {
        candidateDataPaths.push(constructedPoda);
      }
    }
    candidateDataPaths.push(`havoc_photos/${photo.id}.jpg`);

    for (const path of candidateDataPaths) {
      try {
        const res = await Filesystem.readFile({
          path,
          directory: Directory.Data,
        });
        if (typeof res.data === 'string' && res.data.length > 0) {
          return res.data.startsWith('data:')
            ? res.data
            : `data:image/jpeg;base64,${res.data}`;
        }
      } catch {
        // tenta próximo caminho
      }
    }

    if (photo.localFileUri) {
      try {
        const res = await Filesystem.readFile({ path: photo.localFileUri });
        if (typeof res.data === 'string' && res.data.length > 0) {
          return res.data.startsWith('data:')
            ? res.data
            : `data:image/jpeg;base64,${res.data}`;
        }
      } catch {
        // ignora se inacessível diretamente
      }
    }
  }

  return null;
}

/**
 * Copia diretamente a imagem nativa retornada pela câmera para
 * `Directory.Data/havoc_media/${serviceId}/${fileName}`
 * usando `Filesystem.copy`, sem passar por Base64/FileReader/fetch na RAM.
 */
export async function copyCapturedUriToMediaDir(
  sourcePath: string,
  serviceId: string,
  pointId: string,
  lat: number,
  lng: number,
  altitude?: number,
  options?: {
    projectName?: string;
    pointCode?: string;
    photoTag?: string;
    existingFileNames?: string[];
  },
): Promise<CopiedNativeMediaResult> {
  const timestampMs = Date.now();
  const safePointId = sanitizePathSegment(pointId, 'PT');
  const safeServiceId = sanitizePathSegment(serviceId, 'srv');
  const fileName = options?.pointCode
    ? buildStandardizedPhotoFileName(
        options.pointCode,
        options.photoTag || 'Geral',
        options.existingFileNames ?? [],
      )
    : `${safePointId}_${timestampMs}.jpg`;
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

  if (options?.projectName) {
    void persistPhotoToProjectDocumentsFolder(
      options.projectName,
      fileName,
      localFileUri || sourcePath,
    );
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
 * Captura foto na câmera nativa do Android via `@capacitor/camera` na máxima resolução nativa
 * (`quality: 100`, sem limites de `width`/`height`, `CameraResultType.Uri`),
 * copia imediatamente via `Filesystem.copy` para `Directory.Data/havoc_media/${serviceId}/` sem passar Base64 pela RAM.
 */
export async function captureNativePhotoToMediaDir(
  serviceId: string,
  pointId: string,
  lat: number,
  lng: number,
  altitude?: number,
  options?: {
    projectName?: string;
    pointCode?: string;
    photoTag?: string;
    existingFileNames?: string[];
  },
): Promise<CopiedNativeMediaResult | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  const photo = await Camera.getPhoto({
    quality: 100,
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

  return copyCapturedUriToMediaDir(
    sourceUri,
    serviceId,
    pointId,
    lat,
    lng,
    altitude,
    options,
  );
}

/**
 * Captura foto via @capacitor/camera usando estritamente CameraResultType.Uri
 * na máxima qualidade nativa (`quality: 100`, sem limite de resolução).
 */
export async function captureNativeHighResPhoto(): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  const photo = await Camera.getPhoto({
    quality: 100,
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
 * Captura exclusiva da seção de Podas em resolução 2K (lado maior máximo 2560px, qualidade 90,
 * CameraResultType.Uri), evitando alocação de 50MP brutos na RAM da WebView.
 */
export async function capturePruningPhoto2K(): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  const photo = await Camera.getPhoto({
    quality: 90,
    width: 2560,
    height: 2560,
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
  throw new Error('A câmera nativa não retornou a imagem da poda capturada.');
}

/**
 * Grava foto 2K carimbada exclusiva da seção de Podas em
 * `Directory.Data/havoc_media/<serviceId>/podas/<fileName>` e retorna apenas
 * referências leves de arquivo + `Capacitor.convertFileSrc(uri)` (sem Base64 no estado).
 */
export async function persistPruningPhotoToDataDir(
  serviceId: string,
  projectName: string,
  pruningCode: string,
  jpegDataUrl: string,
  existingFileNames: string[] = [],
  photoIdForDesktop?: string,
): Promise<{
  fileName: string;
  relativePath: string;
  localFileUri?: string;
  displayUrl?: string;
}> {
  const safeServiceId = sanitizePathSegment(serviceId || 'srv', 'srv');
  const fileName = buildStandardizedPhotoFileName(
    pruningCode || 'PODA',
    'Poda',
    existingFileNames,
  );
  const dirPath = `havoc_media/${safeServiceId}/podas`;
  const relativePath = `${dirPath}/${fileName}`;

  if (isElectronDesktop()) {
    const uri = await persistPhotoToDesktopStorage(
      photoIdForDesktop || fileName.replace(/\.jpg$/i, ''),
      jpegDataUrl,
    );
    return {
      fileName,
      relativePath,
      localFileUri: uri,
      displayUrl: uri,
    };
  }

  if (!Capacitor.isNativePlatform()) {
    return { fileName, relativePath };
  }

  try {
    await Filesystem.mkdir({
      path: dirPath,
      directory: Directory.Data,
      recursive: true,
    });
  } catch {
    // Diretório já pode existir
  }

  const base64 = jpegDataUrl.includes(',')
    ? jpegDataUrl.split(',')[1] ?? ''
    : jpegDataUrl;
  if (!base64) {
    throw new Error('Conteúdo JPEG inválido ao salvar foto da poda.');
  }

  const writeRes = await Filesystem.writeFile({
    path: relativePath,
    data: base64,
    directory: Directory.Data,
    recursive: true,
  });

  const uriRes = await Filesystem.getUri({
    path: relativePath,
    directory: Directory.Data,
  }).catch(() => ({ uri: writeRes.uri }));

  const localFileUri = uriRes.uri || writeRes.uri;
  const displayUrl = localFileUri
    ? Capacitor.convertFileSrc(localFileUri)
    : undefined;

  void persistPhotoToProjectDocumentsFolder(
    projectName,
    fileName,
    jpegDataUrl,
  );

  return {
    fileName,
    relativePath,
    localFileUri,
    displayUrl,
  };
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
 * Solicita stream de vídeo WebRTC em máxima resolução ideal (4K UHD).
 */
export async function openMaxResCameraStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 3840 },
      height: { ideal: 2160 },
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
    const rawW = Math.max(1, video.videoWidth || 1920);
    const rawH = Math.max(1, video.videoHeight || 1080);
    const maxEdge = Math.max(rawW, rawH);
    const scale = maxEdge > MAX_NATIVE_PHOTO_DIMENSION ? MAX_NATIVE_PHOTO_DIMENSION / maxEdge : 1;
    canvas.width = Math.max(1, Math.round(rawW * scale));
    canvas.height = Math.max(1, Math.round(rawH * scale));
    ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contexto Canvas 2D indisponível.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', HIGH_RES_JPEG_QUALITY);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    ctx = null;
  }
}
