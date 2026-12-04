import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  detectPlatform,
  isElectronDesktop,
  openFileNativeDesktop,
  persistPhotoToDesktopStorage,
  saveFileNativeDesktop,
  type ElectronAPI,
} from '../../utils/nativePlatform';
import { exportTextFileNativeOrWeb } from '../exporters/exportFileHelper';

function makeMockElectronApi(): ElectronAPI {
  return {
    platform: 'win32',
    isElectron: true,
    saveFile: vi.fn().mockResolvedValue({
      canceled: false,
      filePath: 'C:\\Users\\Topografo\\Documents\\Havoc_Projeto_CROQUI_CEMIG.dxf',
    }),
    openFile: vi.fn().mockResolvedValue({
      canceled: false,
      filePath: 'C:\\Users\\Topografo\\Downloads\\campo.havoc',
      name: 'campo.havoc',
      content: '{"format":"HAVOC_PROJECT_PACKAGE"}',
      isBase64: false,
    }),
    showInFolder: vi.fn().mockResolvedValue(undefined),
    storageWrite: vi.fn().mockResolvedValue({
      uri: 'C:\\Users\\Topografo\\AppData\\Roaming\\Havoc\\HavocProjects\\photos\\ph-1.jpg',
    }),
    storageRead: vi.fn().mockResolvedValue('BASE64DATA'),
    storageExists: vi.fn().mockResolvedValue(true),
    getStorageDir: vi.fn().mockResolvedValue('C:\\HavocProjects'),
    syncGetLocalIp: vi.fn().mockResolvedValue({ ip: '192.168.1.50' }),
    syncStartHost: vi.fn().mockResolvedValue({
      ip: '192.168.1.50',
      port: 8765,
      roomCode: '123456',
    }),
    syncUpdateHost: vi.fn().mockResolvedValue(undefined),
    syncStopHost: vi.fn().mockResolvedValue(undefined),
    onSyncPayloadReceived: vi.fn().mockReturnValue(() => {}),
    onPhotoSignalReceived: vi.fn().mockReturnValue(() => {}),
    onMenuAction: vi.fn().mockReturnValue(() => {}),
  };
}

describe('Desktop nativePlatform bridge (Electron vs Web/Android)', () => {
  afterEach(() => {
    if (typeof window !== 'undefined') {
      delete (window as unknown as { electronAPI?: ElectronAPI }).electronAPI;
    }
  });

  it('detects WEB when window.electronAPI is absent and ELECTRON when injected', () => {
    (globalThis as unknown as { window?: Window }).window =
      (globalThis as unknown as { window?: Window }).window ?? ({} as Window);
    expect(isElectronDesktop()).toBe(false);
    expect(detectPlatform()).toBe('WEB');

    (window as unknown as { electronAPI: ElectronAPI }).electronAPI =
      makeMockElectronApi();
    expect(isElectronDesktop()).toBe(true);
    expect(detectPlatform()).toBe('ELECTRON');
  });

  it('routes saveFileNativeDesktop, openFileNativeDesktop, and exportTextFileNativeOrWeb through Electron IPC', async () => {
    (globalThis as unknown as { window?: Window }).window =
      (globalThis as unknown as { window?: Window }).window ?? ({} as Window);
    const mockApi = makeMockElectronApi();
    (window as unknown as { electronAPI: ElectronAPI }).electronAPI = mockApi;

    const exportRes = await exportTextFileNativeOrWeb(
      '0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n',
      'Havoc_Projeto_CROQUI_CEMIG.dxf',
      'application/dxf',
    );
    expect(exportRes.mode).toBe('ELECTRON_DIALOG');
    expect(exportRes.savedPath).toContain('Havoc_Projeto_CROQUI_CEMIG.dxf');
    expect(mockApi.saveFile).toHaveBeenCalledTimes(1);

    const openRes = await openFileNativeDesktop({
      dialogTitle: 'Abrir Pacote',
      filters: [{ name: 'Havoc', extensions: ['havoc'] }],
    });
    expect(openRes.canceled).toBe(false);
    expect(openRes.name).toBe('campo.havoc');

    const saveRes = await saveFileNativeDesktop({
      filename: 'relatorio.pdf',
      content: 'JVBERi0x',
      isBase64: true,
    });
    expect(saveRes.canceled).toBe(false);

    const storedUri = await persistPhotoToDesktopStorage(
      'ph-1',
      'data:image/jpeg;base64,ABC123',
    );
    expect(storedUri).toContain('HavocProjects');
  });
});
