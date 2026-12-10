import JSZip from 'jszip';
import { CEMIG_COLORS } from '../../types/models';
import { formatRemoPoleSpec } from '../remoCemigFormatting';
import { dataUrlToUint8Array, type ExportBundle } from './types';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmtCoord(lng: number, lat: number): string {
  return `${lng.toFixed(7)},${lat.toFixed(7)},0`;
}

export function generateKmlString(
  bundle: ExportBundle,
  embedKmzImages = false,
): string {
  const { project, points, spans, photos, prunings } = bundle;
  const pointMap = new Map(points.map((p) => [p.id, p]));

  const styles = (['IMPLANTAR', 'EXISTENTE', 'RETIRAR', 'DESLOCAR'] as const)
    .map((status) => {
      const spec = CEMIG_COLORS[status];
      return `
  <Style id="style_${status}">
    <IconStyle>
      <color>${spec.kmlAbgr}</color>
      <scale>1.2</scale>
      <Icon>
        <href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href>
      </Icon>
      <hotSpot x="0.5" y="0.5" xunits="fraction" yunits="fraction"/>
    </IconStyle>
    <LineStyle>
      <color>${spec.kmlAbgr}</color>
      <width>4</width>
    </LineStyle>
  </Style>`;
    })
    .join('\n');

  const pointPlacemarks = points
    .map((pt) => {
      const ptPhotos = photos.filter((ph) => ph.pointId === pt.id);
      const imgHtml = ptPhotos
        .map((_, idx) =>
          embedKmzImages
            ? `<p><img src="images/${pt.code}_${idx + 1}.jpg" width="320" /></p>`
            : '',
        )
        .join('');

      const desc = `
        <![CDATA[
          <h3>${escapeXml(pt.code)} — ${escapeXml(pt.status)}</h3>
          <p><b>UTM SIRGAS 2000 (${pt.utmZone}${pt.utmHemisphere}):</b> E ${pt.easting.toFixed(2)} m | N ${pt.northing.toFixed(2)} m | Z ${pt.elevation.toFixed(2)} m</p>
          <p><b>Poste:</b> ${escapeXml(formatRemoPoleSpec(pt))}</p>
          <p><b>Estruturas:</b> MT ${escapeXml(pt.structureMt ?? '-')} | BT ${escapeXml(pt.structureBt ?? '-')}</p>
          <p><b>IP:</b> ${escapeXml(pt.luminaireType ?? '-')} | <b>Trafo:</b> ${pt.transformerKva ? `${pt.transformerKva} kVA` : '-'}</p>
          <p><b>Notas:</b> ${escapeXml(pt.notes || '-')}</p>
          ${imgHtml}
        ]]>
      `;
      return `
    <Placemark>
      <name>${escapeXml(pt.code)} (${escapeXml(pt.status)})</name>
      <styleUrl>#style_${pt.status}</styleUrl>
      <description>${desc}</description>
      <ExtendedData>
        <Data name="UTM_E"><value>${pt.easting.toFixed(2)}</value></Data>
        <Data name="UTM_N"><value>${pt.northing.toFixed(2)}</value></Data>
        <Data name="Cota_Z_m"><value>${pt.elevation.toFixed(2)}</value></Data>
        <Data name="Poste"><value>${escapeXml(formatRemoPoleSpec(pt))}</value></Data>
      </ExtendedData>
      <Point>
        <altitudeMode>clampToGround</altitudeMode>
        <gx:altitudeMode>clampToGround</gx:altitudeMode>
        <coordinates>${fmtCoord(pt.lng, pt.lat)}</coordinates>
      </Point>
    </Placemark>`;
    })
    .join('\n');

  const spanPlacemarks = spans
    .map((sp) => {
      const a = pointMap.get(sp.fromPointId);
      const b = pointMap.get(sp.toPointId);
      if (!a || !b) return '';
      const effLen = sp.manualLengthM ?? sp.lengthM;
      const instLabel =
        sp.installationType === 'SUBTERRANEO' ? 'SUBTERRÂNEO' : 'AÉREO';
      return `
    <Placemark>
      <name>Vão ${escapeXml(a.code)} → ${escapeXml(b.code)} (${effLen.toFixed(1)}m ${sp.installationType === 'SUBTERRANEO' ? 'SUBT.' : ''})</name>
      <styleUrl>#style_${sp.status}</styleUrl>
      <description>${escapeXml(`${sp.networkType} | ${instLabel} | ${sp.cableType} | ${sp.status}${sp.pavementCutType ? ` | Corte: ${sp.pavementCutType}` : ''}`)}</description>
      <LineString>
        <tessellate>1</tessellate>
        <altitudeMode>clampToGround</altitudeMode>
        <gx:altitudeMode>clampToGround</gx:altitudeMode>
        <coordinates>${fmtCoord(a.lng, a.lat)} ${fmtCoord(b.lng, b.lat)}</coordinates>
      </LineString>
    </Placemark>`;
    })
    .join('\n');

  const freeTextPlacemarks = (bundle.annotations ?? [])
    .filter((ann) => ann.type === 'TEXT' && ann.text)
    .map(
      (ann) => `
    <Placemark>
      <name>${escapeXml(ann.text ?? '')}</name>
      <description>Anotação de Texto Livre Georreferenciada</description>
      <Point>
        <altitudeMode>clampToGround</altitudeMode>
        <gx:altitudeMode>clampToGround</gx:altitudeMode>
        <coordinates>${fmtCoord(ann.lng, ann.lat)}</coordinates>
      </Point>
    </Placemark>`,
    )
    .join('\n');

  const pruningPlacemarks = prunings
    .map((pd) => {
      const hasPhoto = Boolean(pd.photoThumbnailDataUrl || pd.photoDataUrl);
      const imgTag =
        embedKmzImages && hasPhoto
          ? `<p><img src="images/${escapeXml(pd.code)}_poda.jpg" width="320" /></p>`
          : '';
      const desc = `
        <![CDATA[
          <h3>${escapeXml(pd.code)} — Poda ${escapeXml(pd.pruningType)}</h3>
          <p><b>Espécie:</b> ${escapeXml(pd.species)}</p>
          <p><b>Porte:</b> ${escapeXml(pd.treeSize)}${pd.estimatedHeightM ? ` (≈${pd.estimatedHeightM} m)` : ''}</p>
          <p><b>Distância Rede:</b> MT ${pd.distanceMtM} m | BT ${pd.distanceBtM} m</p>
          <p><b>UTM:</b> E ${pd.easting.toFixed(2)} m | N ${pd.northing.toFixed(2)} m | Z ${pd.elevation.toFixed(2)} m</p>
          <p><b>Análise/Obs:</b> ${escapeXml(pd.notes || '-')}</p>
          ${imgTag}
        ]]>
      `;
      return `
    <Placemark>
      <name>${escapeXml(pd.code)} — Poda ${escapeXml(pd.pruningType)}</name>
      <styleUrl>#style_RETIRAR</styleUrl>
      <description>${desc}</description>
      <ExtendedData>
        <Data name="UTM_E"><value>${pd.easting.toFixed(2)}</value></Data>
        <Data name="UTM_N"><value>${pd.northing.toFixed(2)}</value></Data>
        <Data name="Cota_Z_m"><value>${pd.elevation.toFixed(2)}</value></Data>
      </ExtendedData>
      <Point>
        <altitudeMode>clampToGround</altitudeMode>
        <gx:altitudeMode>clampToGround</gx:altitudeMode>
        <coordinates>${fmtCoord(pd.lng, pd.lat)}</coordinates>
      </Point>
    </Placemark>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
  <Document>
    <name>${escapeXml(project.name)} — Havoc CEMIG</name>
    <description>${escapeXml(`${project.municipality} | ${project.concessionaire} | Datum ${project.datum}`)}</description>
    ${styles}
    <Folder>
      <name>Postes e Pontos Topográficos</name>
      ${pointPlacemarks}
    </Folder>
    <Folder>
      <name>Vãos de Rede</name>
      ${spanPlacemarks}
    </Folder>
    <Folder>
      <name>Interferência Arbórea (Podas)</name>
      ${pruningPlacemarks}
    </Folder>
    <Folder>
      <name>Anotações de Texto Livre</name>
      ${freeTextPlacemarks}
    </Folder>
  </Document>
</kml>`;
}

export async function generateKmzBlob(bundle: ExportBundle): Promise<Blob> {
  const zip = new JSZip();
  const kml = generateKmlString(bundle, true);
  zip.file('doc.kml', kml);

  const imgFolder = zip.folder('images');
  if (imgFolder) {
    for (const pt of bundle.points) {
      const ptPhotos = bundle.photos.filter((ph) => ph.pointId === pt.id);
      ptPhotos.forEach((ph, idx) => {
        const src = ph.thumbnailDataUrl || ph.dataUrl;
        if (src.startsWith('data:image/')) {
          imgFolder.file(`${pt.code}_${idx + 1}.jpg`, dataUrlToUint8Array(src));
        }
      });
    }
    for (const pd of bundle.prunings) {
      const src = pd.photoThumbnailDataUrl || pd.photoDataUrl;
      if (src && src.startsWith('data:image/')) {
        imgFolder.file(`${pd.code}_poda.jpg`, dataUrlToUint8Array(src));
      }
    }
  }

  return zip.generateAsync({ type: 'blob' });
}
