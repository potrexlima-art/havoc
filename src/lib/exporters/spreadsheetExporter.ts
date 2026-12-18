import * as XLSX from 'xlsx';
import { formatIpSupportLabel } from '../cemigNormsCatalog';
import {
  POLE_TYPE_LABELS,
  computeVertexDeflections,
} from '../deflectionAndSummary';
import {
  formatPointBtStructureLabel,
  formatPointMtStructureLabel,
  formatRemoPoleSpec,
} from '../remoCemigFormatting';
import { formatFixQualityLabel } from '../manualCapture';
import { resolveSpanBtTopology, resolveSpanCables } from '../spanCables';
import { resolveProjectMunicipality } from '../reverseGeocode';
import { collectPoleRamaisEntries } from './ramaisReportPdfExporter';
import { buildMaterialSummary, type ExportBundle } from './types';

function csvCell(value: unknown): string {
  const str = String(value ?? '').replace(/"/g, '""');
  return `"${str}"`;
}

export function generateCsvString(bundle: ExportBundle): string {
  const deflections = computeVertexDeflections(bundle.points, bundle.spans);
  const ramaisByPointId = new Map(
    collectPoleRamaisEntries(bundle).map((e) => [e.point.id, e]),
  );
  const headers = [
    'ID',
    'Tipo',
    'Altura_Esforco',
    'Estrutura',
    'Status',
    'Coordenada_X_UTM_E',
    'Coordenada_Y_UTM_N',
    'Cota_Z',
    'Latitude',
    'Longitude',
    'Equipamentos',
    'Iluminacao_Publica',
    'Angulo_Deflexao',
    'Observacoes',
  ];

  const rows = bundle.points.map((pt) => {
    const defl = deflections.get(pt.id);
    const equipList = [
      pt.transformerKva ? `Trafo ${pt.transformerKva}kVA` : '',
      pt.switchType ? `Chave ${pt.switchType}` : '',
      pt.hasSurgeArrester ? 'Para-raios MT' : '',
      pt.hasSurgeArresterBt ? 'Para-raios BT' : '',
      ...(pt.specialEquipment ?? []),
    ]
      .filter(Boolean)
      .join(', ');
    const ipSummary = [
      pt.luminaireType ?? '',
      formatIpSupportLabel(pt.ipSupportType),
      pt.ipLuminaireQty && pt.ipLuminaireQty > 1 ? `${pt.ipLuminaireQty}x` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const displacementObs =
      pt.status === 'DESLOCAR'
        ? `DESLOCAR${pt.displacementTargetCode ? ` -> ${pt.displacementTargetCode}` : ''}${pt.displacementDistanceM ? ` (${pt.displacementDistanceM.toFixed(1)}m)` : ''}${pt.displacementReason ? ` [${pt.displacementReason}]` : ''}`
        : '';
    const ramalEntry = ramaisByPointId.get(pt.id);
    const ramalObs = ramalEntry
      ? `Ramais (${ramalEntry.rows.length}): ${ramalEntry.rows.map((r) => `${r.patternLabel} [${r.sideLabel}]${r.distanceLabel !== 'N/I' && r.distanceLabel !== '-' ? ` ${r.distanceLabel}` : ''} (${r.conditionLabel})`).join(' ; ')}${ramalEntry.hasCaixaRamal ? ` • Cx. Ramal (${ramalEntry.caixaRamalQtd ?? 1})` : ''}`
      : '';
    const obs = [
      displacementObs,
      ramalObs,
      pt.inspectionTags && pt.inspectionTags.length > 0
        ? `[${pt.inspectionTags.join(', ')}]`
        : '',
      pt.notes,
    ]
      .filter(Boolean)
      .join(' | ');

    return [
      pt.code,
      POLE_TYPE_LABELS[pt.poleType] ?? pt.poleType,
      formatRemoPoleSpec(pt),
      [formatPointMtStructureLabel(pt), formatPointBtStructureLabel(pt)]
        .filter(Boolean)
        .join(' / ') || '-',
      pt.status,
      pt.easting.toFixed(3),
      pt.northing.toFixed(3),
      pt.elevation.toFixed(2),
      pt.lat.toFixed(7),
      pt.lng.toFixed(7),
      equipList || '-',
      ipSummary || '-',
      defl ? `${defl.deflectionDeg.toFixed(1)}° (${defl.suggestedStructureMt})` : '-',
      obs,
    ];
  });

  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(';'));
  return '\uFEFF' + lines.join('\r\n');
}

export function generateXlsxUint8Array(bundle: ExportBundle): Uint8Array {
  const wb = XLSX.utils.book_new();
  const pointMap = new Map(bundle.points.map((p) => [p.id, p]));
  const ramaisEntries = collectPoleRamaisEntries(bundle);

  const summarySheet = XLSX.utils.json_to_sheet([
    {
      Projeto: bundle.project.name,
      OS_Numero: bundle.project.serviceOrder ?? '-',
      Municipio: resolveProjectMunicipality(bundle.project) || '-',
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
      Total_Ramais: ramaisEntries.reduce(
        (acc, e) => acc + e.leftItems.length + e.rightItems.length,
        0,
      ),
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
    Estrutura_MT: formatPointMtStructureLabel(pt),
    Estrutura_BT: formatPointBtStructureLabel(pt),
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
    Suporte_IP: formatIpSupportLabel(pt.ipSupportType),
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
    const btTopo = resolveSpanBtTopology(sp);
    return {
      De: pointMap.get(sp.fromPointId)?.code ?? sp.fromPointId,
      Para: pointMap.get(sp.toPointId)?.code ?? sp.toPointId,
      Situacao: sp.status,
      Tipo_Rede: sp.networkType,
      Topologia_BT:
        btTopo === 'CONVENCIONAL'
          ? 'Convencional (Roldana)'
          : btTopo === 'MULTIPLEXADA'
            ? 'Multiplexada'
            : '-',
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

  const dropRows = ramaisEntries.flatMap((entry) =>
    entry.rows.map((r) => ({
      Poste: r.poleCode,
      Lado: r.sideLabel,
      Pontalete_m: r.pontaleteM,
      Caixa_Ramal: entry.hasCaixaRamal
        ? `SIM (${entry.caixaRamalQtd ?? 1})`
        : 'NÃO',
      Tipo_Padrao: r.patternLabel,
      Cabo: r.cableLabel,
      Medidores_Cx: r.metersLabel,
      Metragem_m: r.distanceLabel,
      Condicao: r.conditionLabel,
      Medidor: r.meterNumber,
      Instalacao: r.installationNumber,
      Conforme_ND51: r.compliantLabel,
      Observacoes: r.conditionAndNotes,
    })),
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(dropRows.length ? dropRows : [{ Info: 'Sem ramais' }]),
    'Ramais',
  );

  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
}
