import {
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { resolveSpanCables } from '../spanCables';
import { resolveProjectMunicipality } from '../reverseGeocode';
import {
  buildMaterialSummary,
  dataUrlToUint8Array,
  type ExportBundle,
} from './types';

function makeTableRow(cells: string[], isHeader = false): TableRow {
  return new TableRow({
    children: cells.map(
      (txt) =>
        new TableCell({
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: txt,
                  bold: isHeader,
                  size: isHeader ? 18 : 17,
                }),
              ],
            }),
          ],
        }),
    ),
  });
}

export async function generateDocxBlob(
  bundle: ExportBundle,
  croquiDataUrl?: string,
): Promise<Blob> {
  const pointMap = new Map(bundle.points.map((p) => [p.id, p]));
  const children: Array<Paragraph | Table> = [
    new Paragraph({
      text: 'HAVOC — RELATÓRIO TÉCNICO DE CAMPO E PROJETO CEMIG',
      heading: HeadingLevel.TITLE,
    }),
    new Paragraph({
      children: [
        new TextRun({ text: 'Projeto: ', bold: true }),
        new TextRun(bundle.project.name),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({ text: 'Município / Concessionária: ', bold: true }),
        new TextRun(`${resolveProjectMunicipality(bundle.project) || '-'} — ${bundle.project.concessionaire}`),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({ text: 'Referencial Geodésico: ', bold: true }),
        new TextRun(
          `${bundle.project.datum} UTM Zona ${bundle.project.utmZone}${bundle.project.utmHemisphere}`,
        ),
      ],
    }),
    new Paragraph({ text: '' }),
  ];

  if (croquiDataUrl && croquiDataUrl.startsWith('data:image/')) {
    children.push(
      new Paragraph({
        text: '1. Croqui da Rede (Padrão Cores CEMIG)',
        heading: HeadingLevel.HEADING_1,
      }),
      new Paragraph({
        children: [
          new ImageRun({
            data: dataUrlToUint8Array(croquiDataUrl),
            transformation: { width: 560, height: 300 },
            type: 'png',
          }),
        ],
      }),
    );
  }

  children.push(
    new Paragraph({
      text: '2. Tabela de Pontos e Coordenadas UTM SIRGAS 2000',
      heading: HeadingLevel.HEADING_1,
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        makeTableRow(
          ['ID', 'Situação', 'Poste', 'MT/BT', 'IP/Trafo', 'Este (E)', 'Norte (N)', 'Cota Z'],
          true,
        ),
        ...bundle.points.map((pt) =>
          makeTableRow([
            pt.code,
            pt.status,
            `${pt.poleType} ${pt.poleHeightM ?? '-'}/${pt.poleLoadDaN ?? '-'}`,
            `${pt.structureMt ?? '-'} / ${pt.structureBt ?? '-'}`,
            `${pt.luminaireType ?? '-'}${pt.transformerKva ? ` (${pt.transformerKva}kVA)` : ''}`,
            pt.easting.toFixed(2),
            pt.northing.toFixed(2),
            `${pt.elevation.toFixed(2)} m`,
          ]),
        ),
      ],
    }),
    new Paragraph({ text: '' }),
  );

  if (bundle.spans.length > 0) {
    children.push(
      new Paragraph({
        text: '2.1. Vãos de Rede e Condutores BT / MT',
        heading: HeadingLevel.HEADING_1,
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          makeTableRow(
            ['Trecho', 'Situação', 'Cat.', 'Ext. (m)', 'Cabo MT', 'Cabo BT'],
            true,
          ),
          ...bundle.spans.map((sp) => {
            const { mt, bt } = resolveSpanCables(sp);
            return makeTableRow([
              `${pointMap.get(sp.fromPointId)?.code ?? sp.fromPointId} → ${pointMap.get(sp.toPointId)?.code ?? sp.toPointId}`,
              sp.status,
              sp.networkType,
              sp.lengthM.toFixed(2),
              mt || 'Sem MT',
              bt || 'Sem BT',
            ]);
          }),
        ],
      }),
      new Paragraph({ text: '' }),
    );
  }

  const materials = buildMaterialSummary(bundle);
  if (materials.length > 0) {
    children.push(
      new Paragraph({
        text: '3. Quantitativo de Materiais e Estruturas CEMIG',
        heading: HeadingLevel.HEADING_1,
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          makeTableRow(['Categoria', 'Item', 'Situação', 'Quantidade', 'Unid.'], true),
          ...materials.map((m) =>
            makeTableRow([m.category, m.item, m.status, String(m.quantity), m.unit]),
          ),
        ],
      }),
      new Paragraph({ text: '' }),
    );
  }

  if (bundle.prunings.length > 0) {
    children.push(
      new Paragraph({
        text: '4. Interferências Arbóreas (Podas)',
        heading: HeadingLevel.HEADING_1,
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          makeTableRow(['Código', 'Espécie', 'Porte', 'Poda', 'Dist. MT/BT', 'Obs'], true),
          ...bundle.prunings.map((pd) =>
            makeTableRow([
              pd.code,
              pd.species,
              pd.treeSize,
              pd.pruningType,
              `${pd.distanceMtM}m / ${pd.distanceBtM}m`,
              pd.notes,
            ]),
          ),
        ],
      }),
      new Paragraph({ text: '' }),
    );
  }

  if (bundle.serviceDrops.length > 0) {
    children.push(
      new Paragraph({
        text: '5. Ramais de Clientes (ND 5.1 / ND 5.2)',
        heading: HeadingLevel.HEADING_1,
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          makeTableRow(['Poste', 'Qtd', 'Ligação', 'Bitola', 'Medidor', 'Conforme'], true),
          ...bundle.serviceDrops.map((sd) =>
            makeTableRow([
              pointMap.get(sd.pointId)?.code ?? sd.pointId,
              String(sd.quantity),
              sd.phase,
              sd.cableGauge,
              sd.meterNumber,
              sd.compliant ? 'SIM' : `NÃO (${sd.nonConformityReason ?? ''})`,
            ]),
          ),
        ],
      }),
      new Paragraph({ text: '' }),
    );
  }

  const pruningsWithPhotos = bundle.prunings.filter(
    (pd) => pd.photoThumbnailDataUrl || pd.photoDataUrl,
  );

  if (bundle.photos.length > 0 || pruningsWithPhotos.length > 0) {
    children.push(
      new Paragraph({
        text: '6. Fichas Fotográficas Carimbadas',
        heading: HeadingLevel.HEADING_1,
      }),
    );

    bundle.photos.forEach((ph, idx) => {
      children.push(
        new Paragraph({
          text: `Ponto ${ph.watermark.pointCode} (${ph.watermark.status}) — Foto #${idx + 1}`,
          heading: HeadingLevel.HEADING_2,
        }),
        new Paragraph({
          text: `UTM ${ph.watermark.utmZone}${ph.watermark.utmHemisphere}: E ${ph.watermark.easting.toFixed(2)}m | N ${ph.watermark.northing.toFixed(2)}m | Z ${ph.watermark.elevation.toFixed(2)}m | Obs: ${ph.watermark.notes || '-'}`,
        }),
      );
      const src = ph.thumbnailDataUrl || ph.dataUrl;
      if (src.startsWith('data:image/')) {
        children.push(
          new Paragraph({
            children: [
              new ImageRun({
                data: dataUrlToUint8Array(src),
                transformation: { width: 420, height: 280 },
                type: 'jpg',
              }),
            ],
          }),
        );
      }
    });

    pruningsWithPhotos.forEach((pd, idx) => {
      children.push(
        new Paragraph({
          text: `Poda ${pd.code} (${pd.pruningType}) — ${pd.species} #${idx + 1}`,
          heading: HeadingLevel.HEADING_2,
        }),
        new Paragraph({
          text: `Porte: ${pd.treeSize} | Dist MT: ${pd.distanceMtM}m | Dist BT: ${pd.distanceBtM}m | E ${pd.easting.toFixed(2)}m N ${pd.northing.toFixed(2)}m | Obs: ${pd.notes || '-'}`,
        }),
      );
      const src = pd.photoThumbnailDataUrl || pd.photoDataUrl || '';
      if (src.startsWith('data:image/')) {
        children.push(
          new Paragraph({
            children: [
              new ImageRun({
                data: dataUrlToUint8Array(src),
                transformation: { width: 420, height: 280 },
                type: 'jpg',
              }),
            ],
          }),
        );
      }
    });
  }

  const doc = new Document({
    sections: [{ children }],
  });

  return Packer.toBlob(doc);
}
