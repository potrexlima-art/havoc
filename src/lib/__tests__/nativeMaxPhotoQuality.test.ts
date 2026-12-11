import { afterEach, describe, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';

const { getPhotoMock, mkdirMock, copyMock } = vi.hoisted(() => ({
  getPhotoMock: vi.fn(),
  mkdirMock: vi.fn(),
  copyMock: vi.fn(),
}));

vi.mock('@capacitor/camera', () => ({
  Camera: { getPhoto: getPhotoMock },
  CameraResultType: { Uri: 'uri', Base64: 'base64', DataUrl: 'dataUrl' },
  CameraSource: { Camera: 'CAMERA', Photos: 'PHOTOS', Prompt: 'PROMPT' },
}));

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA', Documents: 'DOCUMENTS' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    mkdir: mkdirMock,
    copy: copyMock,
    writeFile: vi.fn(),
    readFile: vi.fn(),
    deleteFile: vi.fn(),
  },
}));

import { CameraResultType } from '@capacitor/camera';
import {
  HIGH_RES_JPEG_QUALITY,
  MAX_NATIVE_PHOTO_DIMENSION,
  captureNativeHighResPhoto,
  captureNativePhotoToMediaDir,
  openMaxResCameraStream,
} from '../nativeCameraService';
import {
  DEFAULT_JPEG_QUALITY,
  DEFAULT_MAX_PHOTO_DIMENSION,
  renderPruningWatermarkedPhoto,
  renderWatermarkedPhoto,
} from '../watermark';

describe('Qualidade Máxima Nativa de Captura e Marca d’Água (4096px / JPEG 0.96)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    getPhotoMock.mockReset();
    mkdirMock.mockReset();
    copyMock.mockReset();
  });

  it('chama Camera.getPhoto sem limites de width/height e com quality 100 e ResultType.Uri', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    vi.spyOn(Capacitor, 'convertFileSrc').mockImplementation((p) => `capacitor://localhost${p}`);
    mkdirMock.mockResolvedValue(undefined);
    copyMock.mockResolvedValue({ uri: 'file:///data/havoc_media/srv/PT-001_Geral.jpg' });

    getPhotoMock.mockResolvedValue({
      path: '/storage/emulated/0/DCIM/IMG_4000x3000.jpg',
      format: 'jpeg',
      saved: false,
    });

    const nativeRes = await captureNativePhotoToMediaDir('srv-1', 'pt-1', -19.9, -43.9, 850, {
      pointCode: 'PT-001',
      photoTag: 'Geral',
    });
    expect(nativeRes?.photoRef.fileName).toBe('PT-001_Geral.jpg');
    expect(getPhotoMock).toHaveBeenCalledTimes(1);
    const opts1 = getPhotoMock.mock.calls[0][0];
    expect(opts1.quality).toBe(100);
    expect(opts1.correctOrientation).toBe(true);
    expect(opts1.resultType).toBe(CameraResultType.Uri);
    expect(opts1.width).toBeUndefined();
    expect(opts1.height).toBeUndefined();

    const highResPath = await captureNativeHighResPhoto();
    expect(highResPath).toContain('IMG_4000x3000.jpg');
    const opts2 = getPhotoMock.mock.calls[1][0];
    expect(opts2.quality).toBe(100);
    expect(opts2.correctOrientation).toBe(true);
    expect(opts2.resultType).toBe(CameraResultType.Uri);
    expect(opts2.width).toBeUndefined();
    expect(opts2.height).toBeUndefined();
  });

  it('solicita stream de vídeo WebRTC com resolução ideal 3840x2160 (4K)', async () => {
    const getUserMediaMock = vi.fn().mockResolvedValue({ getTracks: () => [] });
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: getUserMediaMock },
    });

    await openMaxResCameraStream();
    expect(getUserMediaMock).toHaveBeenCalledWith({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 3840 },
        height: { ideal: 2160 },
      },
      audio: false,
    });
  });

  it('preserva resolução original até 4096px, ativa smoothing high, exporta JPEG 0.96 e escala fonte por w * 0.022 sem thumbnail reduzido', async () => {
    expect(MAX_NATIVE_PHOTO_DIMENSION).toBe(4096);
    expect(HIGH_RES_JPEG_QUALITY).toBe(0.96);
    expect(DEFAULT_MAX_PHOTO_DIMENSION).toBe(4096);
    expect(DEFAULT_JPEG_QUALITY).toBe(0.96);

    const createdCanvases: Array<{
      width: number;
      height: number;
      ctx: {
        imageSmoothingEnabled: boolean;
        imageSmoothingQuality: string;
        fillStyle: string;
        font: string;
        fillRect: ReturnType<typeof vi.fn>;
        fillText: ReturnType<typeof vi.fn>;
        measureText: ReturnType<typeof vi.fn>;
        drawImage: ReturnType<typeof vi.fn>;
        beginPath: ReturnType<typeof vi.fn>;
        arc: ReturnType<typeof vi.fn>;
        moveTo: ReturnType<typeof vi.fn>;
        lineTo: ReturnType<typeof vi.fn>;
        closePath: ReturnType<typeof vi.fn>;
        fill: ReturnType<typeof vi.fn>;
        save: ReturnType<typeof vi.fn>;
        restore: ReturnType<typeof vi.fn>;
      };
      toDataURL: ReturnType<typeof vi.fn>;
    }> = [];

    const origCreateElement = globalThis.document?.createElement?.bind(globalThis.document);
    vi.stubGlobal('Image', class FakeImg {
      naturalWidth = 4000;
      naturalHeight = 3000;
      width = 4000;
      height = 3000;
      crossOrigin = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onload?.());
      }
    });

    vi.stubGlobal('document', {
      createElement: (tag: string) => {
        if (tag !== 'canvas' && origCreateElement) return origCreateElement(tag);
        const ctx = {
          imageSmoothingEnabled: false,
          imageSmoothingQuality: 'low',
          fillStyle: '',
          font: '',
          fillRect: vi.fn(),
          fillText: vi.fn(),
          measureText: vi.fn().mockReturnValue({ width: 240 }),
          drawImage: vi.fn(),
          beginPath: vi.fn(),
          arc: vi.fn(),
          moveTo: vi.fn(),
          lineTo: vi.fn(),
          closePath: vi.fn(),
          fill: vi.fn(),
          save: vi.fn(),
          restore: vi.fn(),
        };
        const c = {
          width: 0,
          height: 0,
          ctx,
          getContext: () => ctx,
          toDataURL: vi.fn().mockReturnValue('data:image/jpeg;base64,HD96'),
        };
        createdCanvases.push(c);
        return c;
      },
    });

    const out = await renderWatermarkedPhoto('data:image/jpeg;base64,RAW', {
      projectName: 'OS 4K CEMIG',
      municipality: 'Belo Horizonte - MG',
      technicianName: 'Brayan',
      pointCode: 'PT-001',
      status: 'IMPLANTAR',
      easting: 610900,
      northing: 7797100,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 850,
      elevationSource: 'RTK',
      lat: -19.92,
      lng: -43.94,
      accuracyM: 0.02,
      azimuthDeg: 90,
      capturedAt: '2026-12-11T20:00:00Z',
      notes: 'Poste DT 12/600',
    });

    expect(createdCanvases).toHaveLength(1);
    const mainCanvas = createdCanvases[0];
    expect(mainCanvas.ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 4000, 3000);
    expect(mainCanvas.ctx.imageSmoothingEnabled).toBe(true);
    expect(mainCanvas.ctx.imageSmoothingQuality).toBe('high');
    expect(mainCanvas.toDataURL).toHaveBeenCalledWith('image/jpeg', 0.96);
    expect(out.dataUrl).toBe('data:image/jpeg;base64,HD96');
    expect(out.thumbnailDataUrl).toBe(out.dataUrl);

    expect(mainCanvas.ctx.fillText.mock.calls.length).toBeGreaterThan(0);
    expect(mainCanvas.ctx.font).toContain('px');

    const pruningOut = await renderPruningWatermarkedPhoto('data:image/jpeg;base64,RAW_TREE', {
      projectName: 'OS 4K CEMIG',
      code: 'PD-001',
      species: 'Ipê Amarelo',
      treeSize: 'GRANDE',
      pruningType: 'PESADA',
      distanceMtM: 1.2,
      distanceBtM: 0.8,
      easting: 610900,
      northing: 7797100,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 850,
      capturedAt: '2026-12-11T20:00:00Z',
      notes: 'Galhos próximos à MT',
    });
    expect(createdCanvases).toHaveLength(2);
    expect(createdCanvases[1].toDataURL).toHaveBeenCalledWith('image/jpeg', 0.96);
    expect(pruningOut.thumbnailDataUrl).toBe(pruningOut.dataUrl);
  });
});
