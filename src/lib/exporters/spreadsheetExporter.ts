import * as XLSX from 'xlsx';
import { formatFixQualityLabel } from '../manualCapture';
import { resolveSpanCables } from '../spanCables';
import { buildMaterialSummary, type ExportBundle } from './types';

function csvCell(value: unknown): string {
  const str = String(value ?? '').replace(/"/g, '""');
  return `"${str}"`;
}

export function generateCsvString(bundle: ExportBundle): string {
  const headers = [
    'ID_Ponto',
    'Situacao_CEMIG',
    'Tipo_Poste',
    'Altura_m',
    'Esforco_daN',
    'Estrutura_MT',
    'Estrutura_BT',
    'Trafo_kVA',
    'Luminaria_IP',
    'Zona_UTM',
    'Este_E_m',
    'Norte_N_m',
    'Cota_Z_m',
    'Fonte_Z',
    'Latitude',
    'Longitude',
    'Precisao_m',
    'Qualidade_Fix',
    'Observacoes',
  ];

  const rows = bundle.points.map((pt) => [
    pt.code,
    pt.status,
    pt.poleType,
    pt.poleHeightM ?? '',
    pt.poleLoadDaN ?? '',
    pt.structureMt ?? '',
    pt.structureBt ?? '',
    pt.transformerKva ?? '',
    pt.luminaireType ?? '',
    `${pt.utmZone}${pt.utmHemisphere}`,
    pt.easting.toFixed(3),
    pt.northing.toFixed(3),
    pt.elevation.toFixed(2),
    pt.elevationSource,
    pt.lat.toFixed(7),
    pt.lng.toFixed(7),
    pt.accuracyM.toFixed(2),
    pt.fixQuality,
    pt.notes,
  ]);

  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(';'));
  return '\uFEFF' + lines.join('\r\n');
}

export function generateXlsxUint8Array(bundle: ExportBundle): Uint8Array {
  const wb = XLSX.utils.book_new();
  const pointMap = new Map(bundle.points.map((p) => [p.id, p]));

  const summarySheet = XLSX.utils.json_to_sheet([
    {
      Projeto: bundle.project.name,
      OS_Numero: bundle.project.serviceOrder ?? '-',
      Municipio: bundle.project.municipality,
      Concessionaria: bundle.project.concessionaire,
      Alimentador: bundle.project.feeder ?? '-',
      Datum: `${bundle.project.datum} UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}`,
      Topografo_Responsavel:
        bundle.project.surveyor?.fullName ??
        bundle.project.responsibleEngineer ??
        '-',
      Titulo_Profissional: bundle.project.surveyor?.title ?? '-',
      CREA_CFT:
        bundle.project.surveyor?.registryNumber ?? bundle.project.crea ?? '-',
      ART_TRT: bundle.project.surveyor?.artTrtNumber ?? '-',
      Empresa: bundle.project.surveyor?.company ?? '-',
      Equipe_Campo: bundle.project.surveyor?.fieldTeam ?? '-',
      Equipamento: bundle.project.surveyor?.equipment ?? '-',
      Total_Pontos: bundle.points.length,
      Total_Vaos: bundle.spans.length,
      Total_Podas: bundle.prunings.length,
      Total_Ramais: bundle.serviceDrops.length,
      Gerado_Em: new Date().toLocaleString('pt-BR'),
    },
  ]);
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Resumo');

  const pointsRows = bundle.points.map((pt) => ({
    ID: pt.code,
    Situacao: pt.status,
    Poste: pt.poleType,
    Altura_m: pt.poleHeightM ?? '',
    Esforco_daN: pt.poleLoadDaN ?? '',
    Legivel: pt.heightLoadLegible === false ? 'NÃO' : 'SIM',
    Estrutura_MT: pt.structureMt ?? '',
    Estrutura_BT: pt.structureBt ?? '',
    Config_Rede: pt.structureConfig ?? '',
    Condicao_Fisica: pt.physicalCondition ?? 'BOM_ESTADO',
    Cruzeta: pt.crossarmCondition ?? 'BOA',
    Alinhamento_MeioFio: pt.curbAlignment ?? 'ALINHADO',
    Correcao_MeioFio_m: pt.curbOffsetM ?? '',
    Patologias: (pt.pathologies ?? []).join(', '),
    Trafo_kVA: pt.transformerKva ?? '',
    Cat_Trafo: pt.transformerCategory ?? '',
    Equipamentos_Especiais: (pt.specialEquipment ?? []).join(', '),
    Para_Raios_MT: pt.hasSurgeArrester ? 'SIM' : 'NÃO',
    Para_Raios_BT: pt.hasSurgeArresterBt ? 'SIM' : 'NÃO',
    Aterramento: pt.grounding ? 'SIM' : 'NÃO',
    Seccionamento_BT: pt.hasBtSectioning ? 'SIM' : 'NÃO',
    Luminaria_IP: pt.luminaireType ?? '',
    Este_UTM_m: Number(pt.easting.toFixed(3)),
    Norte_UTM_m: Number(pt.northing.toFixed(3)),
    Cota_Z_m: Number(pt.elevation.toFixed(2)),
    Fonte_Cota: pt.elevationSource,
    Latitude: pt.lat,
    Longitude: pt.lng,
    Precisao_m: pt.accuracyM,
    Origem_Coleta: formatFixQualityLabel(pt.fixQuality),
    Observacoes: pt.notes,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(pointsRows.length ? pointsRows : [{ Info: 'Sem pontos' }]),
    'Pontos',
  );

  const spansRows = bundle.spans.map((sp) => {
    const { mt, bt } = resolveSpanCables(sp);
    return {
      De: pointMap.get(sp.fromPointId)?.code ?? sp.fromPointId,
      Para: pointMap.get(sp.toPointId)?.code ?? sp.toPointId,
      Situacao: sp.status,
      Tipo_Rede: sp.networkType,
      Cabo_MT: mt || 'Sem MT',
      Cabo_BT: bt || 'Sem BT',
      Condutor: sp.cableType,
      Comprimento_m: sp.lengthM,
    };
  });
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(spansRows.length ? spansRows : [{ Info: 'Sem vãos' }]),
    'Vaos',
  );

  const materialsRows = buildMaterialSummary(bundle).map((m) => ({
    Categoria: m.category,
    Item: m.item,
    Situacao_CEMIG: m.status,
    Quantidade: m.quantity,
    Unidade: m.unit,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      materialsRows.length ? materialsRows : [{ Info: 'Sem materiais' }],
    ),
    'Materiais_CEMIG',
  );

  const pruningsRows = bundle.prunings.map((pd) => ({
    Codigo: pd.code,
    Especie: pd.species,
    Porte: pd.treeSize,
    Tipo_Poda: pd.pruningType,
    Dist_MT_m: pd.distanceMtM,
    Dist_BT_m: pd.distanceBtM,
    Este_m: pd.easting.toFixed(2),
    Norte_m: pd.northing.toFixed(2),
    Observacoes: pd.notes,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      pruningsRows.length ? pruningsRows : [{ Info: 'Sem podas' }],
    ),
    'Podas',
  );

  const dropRows = bundle.serviceDrops.map((sd) => ({
    Poste: pointMap.get(sd.pointId)?.code ?? sd.pointId,
    Quantidade: sd.quantity,
    Ligacao: sd.phase,
    Padrao: sd.patternType,
    Bitola: sd.cableGauge,
    Medidor: sd.meterNumber,
    Instalacao: sd.installationNumber,
    Conforme_ND51: sd.compliant ? 'SIM' : 'NÃO',
    Motivo_NC: sd.nonConformityReason ?? '',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(dropRows.length ? dropRows : [{ Info: 'Sem ramais' }]),
    'Ramais',
  );

  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
}
