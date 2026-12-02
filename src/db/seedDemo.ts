import { db } from './database';
import { getEnvGeminiApiKey } from '../lib/cemigRag';
import { latLngToUtm, utmDistanceM } from '../lib/coords';
import { generateSimulatedPolePhoto } from '../lib/watermark';
import type {
  AppSettings,
  NetworkSpan,
  Project,
  PruningRecord,
  ServiceDropRecord,
  SurveyPoint,
} from '../types/models';

export async function ensureDemoProject(): Promise<AppSettings> {
  const existingSettings = await db.settings.get('default');
  const projectCount = await db.projects.count();

  if (existingSettings && projectCount > 0) {
    return {
      ...existingSettings,
      satelliteProvider: existingSettings.satelliteProvider ?? 'GOOGLE_HYBRID',
    };
  }

  const now = new Date().toISOString();
  const projectId = 'proj-demo-bh';
  const centerLat = -19.9227;
  const centerLng = -43.9451;

  const project: Project = {
    id: projectId,
    name: 'Av. Afonso Pena — Rede MT/BT & IP (Demo)',
    municipality: 'Belo Horizonte - MG',
    concessionaire: 'CEMIG-D',
    feeder: 'BHCO-04 (13,8 kV)',
    responsibleEngineer: 'Eng. Responsável Havoc',
    crea: 'CREA-MG 000000/D',
    utmZone: 23,
    utmHemisphere: 'S',
    datum: 'SIRGAS 2000',
    centerLat,
    centerLng,
    createdAt: now,
    updatedAt: now,
  };

  const rawPoints: Array<{
    seq: number;
    dLat: number;
    dLng: number;
    elev: number;
    status: SurveyPoint['status'];
    poleType: SurveyPoint['poleType'];
    h: number;
    load: number;
    mt?: string;
    bt?: string;
    trafo?: number;
    ip?: string;
    ipW?: number;
    guy?: string;
    notes: string;
  }> = [
    {
      seq: 1,
      dLat: -0.0005,
      dLng: -0.0008,
      elev: 868.4,
      status: 'EXISTENTE',
      poleType: 'DUPLO_T',
      h: 11,
      load: 300,
      mt: 'N1',
      bt: 'SI-1',
      ip: 'LED 150W',
      ipW: 150,
      notes: 'Poste existente em bom estado, ponto de derivação inicial.',
    },
    {
      seq: 2,
      dLat: -0.00025,
      dLng: -0.00042,
      elev: 870.8,
      status: 'IMPLANTAR',
      poleType: 'CIRCULAR',
      h: 11,
      load: 300,
      mt: 'N1',
      bt: 'SI-1',
      ip: 'LED 150W',
      ipW: 150,
      notes: 'Novo poste circular 11/300 para redução de vão e melhoria IP.',
    },
    {
      seq: 3,
      dLat: 0.0,
      dLng: 0.0,
      elev: 873.5,
      status: 'IMPLANTAR',
      poleType: 'CIRCULAR',
      h: 12,
      load: 600,
      mt: 'N4',
      bt: 'SI-4',
      trafo: 75,
      ip: 'LED 150W',
      ipW: 150,
      guy: 'Estai de âncora na bissetriz externa',
      notes: 'Vértice de deflexão para esquina com instalação de Trafo 75 kVA.',
    },
    {
      seq: 4,
      dLat: 0.00038,
      dLng: 0.00022,
      elev: 876.1,
      status: 'EXISTENTE',
      poleType: 'CIRCULAR',
      h: 11,
      load: 300,
      mt: 'CE1',
      bt: 'SI-1',
      ip: 'VS 250W (Substituir)',
      ipW: 250,
      notes: 'Rede compacta existente, previsto retrofit para LED.',
    },
    {
      seq: 5,
      dLat: 0.00072,
      dLng: 0.00045,
      elev: 878.9,
      status: 'RETIRAR',
      poleType: 'MADEIRA',
      h: 10,
      load: 150,
      mt: 'N1',
      bt: 'SI-1',
      notes: 'Poste antigo de madeira com base comprometida — retirar após transferência.',
    },
    {
      seq: 6,
      dLat: 0.00076,
      dLng: 0.00051,
      elev: 879.2,
      status: 'IMPLANTAR',
      poleType: 'CIRCULAR',
      h: 11,
      load: 600,
      mt: 'CE3',
      bt: 'SI-3',
      ip: 'LED 180W',
      ipW: 180,
      guy: 'Poste autoportante 600 daN',
      notes: 'Poste substituto de fim de linha em frente à praça.',
    },
  ];

  const points: SurveyPoint[] = rawPoints.map((rp) => {
    const lat = Number((centerLat + rp.dLat).toFixed(7));
    const lng = Number((centerLng + rp.dLng).toFixed(7));
    const utm = latLngToUtm(lat, lng, 23);
    return {
      id: `pt-demo-${rp.seq}`,
      projectId,
      code: `PT-${String(rp.seq).padStart(3, '0')}`,
      sequenceNumber: rp.seq,
      lat,
      lng,
      easting: utm.easting,
      northing: utm.northing,
      utmZone: utm.zone,
      utmHemisphere: utm.hemisphere,
      elevation: rp.elev,
      elevationSource: 'MDE',
      accuracyM: rp.seq % 2 === 0 ? 0.02 : 0.03,
      fixQuality: 'RTK_FIXED',
      azimuthDeg: 42,
      status: rp.status,
      poleType: rp.poleType,
      poleHeightM: rp.h,
      poleLoadDaN: rp.load,
      structureMt: rp.mt,
      structureBt: rp.bt,
      transformerKva: rp.trafo,
      luminaireType: rp.ip,
      luminairePowerW: rp.ipW,
      luminaireArm: rp.ip ? 'Braço curvo 2,0m' : undefined,
      grounding: Boolean(rp.trafo || rp.seq === 6),
      guyWire: rp.guy,
      notes: rp.notes,
      createdAt: now,
      updatedAt: now,
    };
  });

  const spanPairs: Array<{
    iA: number;
    iB: number;
    status: NetworkSpan['status'];
    networkType: NetworkSpan['networkType'];
    cableMt?: string;
    cableBt?: string;
    cableType: string;
  }> = [
    {
      iA: 0,
      iB: 1,
      status: 'IMPLANTAR',
      networkType: 'MT_BT',
      cableMt: '3x1/0 AWG CAA',
      cableBt: '3x70+54,6 mm² Al Mux',
      cableType: 'MT: 3x1/0 AWG CAA | BT: 3x70+54,6 mm² Al Mux',
    },
    {
      iA: 1,
      iB: 2,
      status: 'IMPLANTAR',
      networkType: 'MT_BT',
      cableMt: '3x1/0 AWG CAA',
      cableBt: '3x70+54,6 mm² Al Mux',
      cableType: 'MT: 3x1/0 AWG CAA | BT: 3x70+54,6 mm² Al Mux',
    },
    {
      iA: 2,
      iB: 3,
      status: 'EXISTENTE',
      networkType: 'MT_BT',
      cableMt: '3x50 mm² Protegido (Compacta)',
      cableBt: '3x35+54,6 mm² Al Mux',
      cableType: 'MT: 3x50 mm² Protegido (Compacta) | BT: 3x35+54,6 mm² Al Mux',
    },
    {
      iA: 3,
      iB: 4,
      status: 'RETIRAR',
      networkType: 'BT',
      cableMt: 'Sem MT',
      cableBt: 'Nu 2 AWG Al',
      cableType: 'BT: Nu 2 AWG Al',
    },
    {
      iA: 3,
      iB: 5,
      status: 'IMPLANTAR',
      networkType: 'MT_BT',
      cableMt: '3x150 mm² Protegido (Compacta)',
      cableBt: '3x70+54,6 mm² Al Mux',
      cableType: 'MT: 3x150 mm² Protegido (Compacta) | BT: 3x70+54,6 mm² Al Mux',
    },
  ];

  const spans: NetworkSpan[] = spanPairs.map((sp, idx) => {
    const a = points[sp.iA];
    const b = points[sp.iB];
    return {
      id: `span-demo-${idx + 1}`,
      projectId,
      fromPointId: a.id,
      toPointId: b.id,
      status: sp.status,
      networkType: sp.networkType,
      cableMt: sp.cableMt,
      cableBt: sp.cableBt,
      cableType: sp.cableType,
      lengthM: Number(utmDistanceM(a, b).toFixed(2)),
      createdAt: now,
    };
  });

  const prunings: PruningRecord[] = [
    {
      id: 'poda-demo-1',
      projectId,
      pointId: points[1].id,
      code: 'PD-001',
      species: 'Sibipiruna (Caesalpinia peltophoroides)',
      treeSize: 'GRANDE',
      distanceMtM: 0.8,
      distanceBtM: 0.3,
      pruningType: 'PESADA',
      lat: points[1].lat + 0.00008,
      lng: points[1].lng - 0.00006,
      easting: points[1].easting - 6,
      northing: points[1].northing + 9,
      elevation: points[1].elevation,
      notes: 'Galhos tocando rede secundária e próximos à MT; necessária equipe linha viva.',
      createdAt: now,
    },
    {
      id: 'poda-demo-2',
      projectId,
      pointId: points[3].id,
      code: 'PD-002',
      species: 'Ficus / Figueira Urbana',
      treeSize: 'MEDIO',
      distanceMtM: 1.9,
      distanceBtM: 0.7,
      pruningType: 'LEVE',
      lat: points[3].lat - 0.00005,
      lng: points[3].lng + 0.00007,
      easting: points[3].easting + 7,
      northing: points[3].northing - 5,
      elevation: points[3].elevation,
      notes: 'Poda de limpeza ao redor da luminária para desobstrução do facho LED.',
      createdAt: now,
    },
  ];

  const serviceDrops: ServiceDropRecord[] = [
    {
      id: 'ramal-demo-1',
      projectId,
      pointId: points[0].id,
      quantity: 2,
      phase: 'BIFASICO',
      cableGauge: '16 mm² Multiplexado Al',
      meterNumber: 'CMG-8841209',
      installationNumber: '3004128910',
      compliant: true,
      patternType: 'TIPO_B',
      notes: 'Padrão embutido em muro frontal conforme ND 5.1.',
      createdAt: now,
    },
    {
      id: 'ramal-demo-2',
      projectId,
      pointId: points[2].id,
      quantity: 1,
      phase: 'TRIFASICO',
      cableGauge: '35 mm² Multiplexado Al',
      meterNumber: 'CMG-9920311',
      installationNumber: '3008819201',
      compliant: false,
      nonConformityReason: 'Altura de ancoragem na travessia abaixo de 5,5m sobre via pública (ND 5.1).',
      patternType: 'TIPO_C',
      notes: 'Solicitar adequação do pontalete / poste auxiliar do consumidor.',
      createdAt: now,
    },
    {
      id: 'ramal-demo-3',
      projectId,
      pointId: points[3].id,
      quantity: 3,
      phase: 'MONOFASICO',
      cableGauge: '10 mm² Concêntrico Cu',
      meterNumber: 'CMG-7712044',
      installationNumber: '3001129480',
      compliant: true,
      patternType: 'AGRUPADO',
      notes: 'Três ligações residenciais agrupadas em caixa CM-3.',
      createdAt: now,
    },
  ];

  const p2 = points[1];
  let simPhoto: { dataUrl: string; thumbnailDataUrl: string } = {
    dataUrl: '',
    thumbnailDataUrl: '',
  };
  try {
    simPhoto = generateSimulatedPolePhoto(
      {
        projectName: project.name,
        pointCode: p2.code,
        status: p2.status,
        easting: p2.easting,
        northing: p2.northing,
        utmZone: p2.utmZone,
        utmHemisphere: p2.utmHemisphere,
        elevation: p2.elevation,
        elevationSource: p2.elevationSource,
        lat: p2.lat,
        lng: p2.lng,
        accuracyM: p2.accuracyM,
        azimuthDeg: p2.azimuthDeg ?? 42,
        capturedAt: now,
        notes: p2.notes,
      },
      'PT-002 • Circular 11/300 • N1 + LED 150W',
    );
  } catch (err) {
    console.warn('[Havoc] Falha ao gerar foto demo:', err);
  }

  await db.projects.put(project);
  await db.points.bulkPut(points);
  await db.spans.bulkPut(spans);
  await db.prunings.bulkPut(prunings);
  await db.serviceDrops.bulkPut(serviceDrops);

  if (simPhoto.dataUrl) {
    await db.photos.put({
      id: 'photo-demo-1',
      projectId,
      pointId: p2.id,
      dataUrl: simPhoto.dataUrl,
      thumbnailDataUrl: simPhoto.thumbnailDataUrl,
      watermark: {
        projectName: project.name,
        pointCode: p2.code,
        status: p2.status,
        easting: p2.easting,
        northing: p2.northing,
        utmZone: p2.utmZone,
        utmHemisphere: p2.utmHemisphere,
        elevation: p2.elevation,
        elevationSource: p2.elevationSource,
        lat: p2.lat,
        lng: p2.lng,
        accuracyM: p2.accuracyM,
        azimuthDeg: p2.azimuthDeg ?? 42,
        capturedAt: now,
        notes: p2.notes,
      },
      createdAt: now,
    });
  }

  const defaultSettings: AppSettings = {
    id: 'default',
    activeProjectId: projectId,
    geminiApiKey: getEnvGeminiApiKey(),
    sunlightMode: false,
    contourIntervalM: 5,
    showContours: true,
    showHypsometry: true,
    baseLayer: 'SATELLITE',
    satelliteProvider: 'GOOGLE_HYBRID',
    voiceTtsEnabled: true,
  };
  await db.settings.put(defaultSettings);

  return defaultSettings;
}
