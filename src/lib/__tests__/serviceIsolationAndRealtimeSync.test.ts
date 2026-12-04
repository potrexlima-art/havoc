import { describe, expect, it } from 'vitest';
import {
  generateServiceId,
  getServiceStorageKey,
} from '../../db/projectService';
import { parseHavocPackageText } from '../havocPackage';
import {
  mergeEntityUpsertByTimestamp,
  removeEntityById,
  validateIncomingSyncHeader,
} from '../localWifiSync';

describe('Isolamento por serviceId, Autoridade do Host e Deltas em Tempo Real', () => {
  it('gera serviceIds únicos com chave isolada havoc_service_<id>', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 20; i++) {
      ids.add(generateServiceId());
    }
    expect(ids.size).toBe(20);
    const first = Array.from(ids)[0];
    expect(first.startsWith('svc-')).toBe(true);
    expect(getServiceStorageKey(first)).toBe(`havoc_service_${first}`);
  });

  it('rejeita deltas de serviço cruzado tanto no Host quanto no Cliente (CROSS_SERVICE_REJECTED)', () => {
    const currentHost = {
      role: 'HOST' as const,
      hostSessionId: 'host-abc',
      activeServiceId: 'svc-2',
      revision: 3,
    };
    const staleDelta = {
      hostSessionId: 'host-abc',
      activeServiceId: 'svc-1',
      revision: 3,
    };

    expect(
      validateIncomingSyncHeader(staleDelta, currentHost, 'POINT_UPSERT'),
    ).toEqual({
      accept: false,
      reason: 'CROSS_SERVICE_REJECTED',
    });
    expect(
      validateIncomingSyncHeader(staleDelta, { ...currentHost, role: 'CLIENT' }, 'CANVAS_UPDATE'),
    ).toEqual({
      accept: false,
      reason: 'CROSS_SERVICE_REJECTED',
    });
    expect(
      validateIncomingSyncHeader(staleDelta, currentHost, 'POINT_DELETE'),
    ).toEqual({
      accept: false,
      reason: 'CROSS_SERVICE_REJECTED',
    });
  });

  it('rejeita pacotes de outro hostSessionId (HOST_SESSION_MISMATCH)', () => {
    const res = validateIncomingSyncHeader(
      { hostSessionId: 'host-outro', activeServiceId: 'svc-1', revision: 2 },
      {
        role: 'CLIENT',
        hostSessionId: 'host-atual',
        activeServiceId: 'svc-1',
        revision: 1,
      },
      'POINT_UPSERT',
    );
    expect(res).toEqual({ accept: false, reason: 'HOST_SESSION_MISMATCH' });
  });

  it('aceita HOST_ACTIVE_SERVICE_CHANGED apenas no Cliente com revisão >= atual e sinaliza troca de serviço', () => {
    const clientState = {
      role: 'CLIENT' as const,
      hostSessionId: 'host-1',
      activeServiceId: 'svc-1',
      revision: 2,
    };
    const nextServiceHeader = {
      hostSessionId: 'host-1',
      activeServiceId: 'svc-2',
      revision: 3,
    };

    expect(
      validateIncomingSyncHeader(
        nextServiceHeader,
        clientState,
        'HOST_ACTIVE_SERVICE_CHANGED',
      ),
    ).toEqual({
      accept: true,
      switchService: true,
    });

    // Host nunca deve trocar por pacote externo HOST_ACTIVE_SERVICE_CHANGED
    expect(
      validateIncomingSyncHeader(
        nextServiceHeader,
        { ...clientState, role: 'HOST' },
        'HOST_ACTIVE_SERVICE_CHANGED',
      ),
    ).toEqual({
      accept: false,
      reason: 'ONLY_CLIENT_SWITCHES_BY_HOST',
    });

    // Revisão antiga é descartada
    expect(
      validateIncomingSyncHeader(
        { hostSessionId: 'host-1', activeServiceId: 'svc-old', revision: 1 },
        clientState,
        'HOST_ACTIVE_SERVICE_CHANGED',
      ),
    ).toEqual({
      accept: false,
      reason: 'STALE_HOST_REVISION',
    });
  });

  it('aplica POINT_UPSERT / CANVAS_UPDATE com resolução Last-Write-Wins por updatedAt e remove por id', () => {
    const p1 = {
      id: 'pt-1',
      code: 'PT-001',
      updatedAt: '2026-12-03T10:00:10.000Z',
    };
    const inserted = mergeEntityUpsertByTimestamp([], p1);
    expect(inserted.applied).toBe(true);
    expect(inserted.next).toHaveLength(1);

    // Atualização mais antiga não sobrescreve
    const older = {
      id: 'pt-1',
      code: 'PT-001-ANTIGO',
      updatedAt: '2026-12-03T10:00:05.000Z',
    };
    const ignored = mergeEntityUpsertByTimestamp(inserted.next, older);
    expect(ignored.applied).toBe(false);
    expect(ignored.next[0].code).toBe('PT-001');

    // Atualização mais recente aplica
    const newer = {
      id: 'pt-1',
      code: 'PT-001-EDITADO',
      updatedAt: '2026-12-03T10:00:25.000Z',
    };
    const updated = mergeEntityUpsertByTimestamp(ignored.next, newer);
    expect(updated.applied).toBe(true);
    expect(updated.next[0].code).toBe('PT-001-EDITADO');

    // Remoção por ID (POINT_DELETE)
    const afterDelete = removeEntityById(updated.next, 'pt-1');
    expect(afterDelete).toHaveLength(0);
  });

  it('preserva serviceId e syncHeader ao interpretar pacote .havoc', () => {
    const raw = JSON.stringify({
      format: 'HAVOC_PROJECT_PACKAGE',
      version: 1,
      serviceId: 'svc-host-99',
      syncHeader: {
        hostSessionId: 'host-xyz',
        activeServiceId: 'svc-host-99',
        revision: 4,
      },
      exportedAt: '2026-12-03T12:00:00.000Z',
      appCredit: 'Havoc',
      project: {
        id: 'svc-host-99',
        name: 'OS Teste Isolamento',
        municipality: 'Belo Horizonte',
        concessionaire: 'CEMIG-D',
        utmZone: 23,
        utmHemisphere: 'S',
        datum: 'SIRGAS 2000',
        centerLat: -19.92,
        centerLng: -43.94,
        createdAt: '2026-12-03T12:00:00.000Z',
        updatedAt: '2026-12-03T12:00:00.000Z',
      },
      data: {
        points: [],
        spans: [],
        fences: [],
        annotations: [],
        photos: [],
        tracks: [],
        prunings: [],
        serviceDrops: [],
        clearances: [],
        chatMessages: [],
      },
    });

    const parsed = parseHavocPackageText(raw);
    expect(parsed.serviceId).toBe('svc-host-99');
    expect(parsed.syncHeader).toEqual({
      hostSessionId: 'host-xyz',
      activeServiceId: 'svc-host-99',
      revision: 4,
    });
  });
});
