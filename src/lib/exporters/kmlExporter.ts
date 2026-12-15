import { Capacitor } from '@capacitor/core';
import { Filesystem } from '@capacitor/filesystem';
import JSZip from 'jszip';
import {
  CEMIG_COLORS,
  type FieldPhoto,
  type PointPhotoRef,
  type SurveyPoint,
} from '../../types/models';
import { readPhotoDataUrlFromDisk } from '../nativeCameraService';
import { getPruningPhotos } from '../photoAttachments';
import {
  formatPointBtStructureLabel,
  formatPointMtStructureLabel,
  formatRemoPoleSpec,
} from '../remoCemigFormatting';
import { dataUrlToUint8Array, type ExportBundle } from './types';

export interface KmzPhotoRefEntry {
  relativePath: string;
  caption?: string;
}

export interface KmzEmbeddedPhotosMap {
  pointPhotoPaths?: Map<string, KmzPhotoRefEntry[]>;
  pruningPhotoPaths?: Map<string, KmzPhotoRefEntry[]>;
}

interface ResolvablePhotoInput {
  id: string;
  dataUrl?: string;
  thumbnailDataUrl?: string;
  localFileUri?: string;
  relativePath?: string;
  fileName?: string;
  projectId?: string;
  uri?: string;
  displayUrl?: string;
  caption?: string;
}

const FORBIDDEN_SRC_PREFIXES = ['file://', 'capacitor://', 'content://', 'blob:'];
const KMZ_IMG_STYLE =
  'max-width:520px; width:100%; height:auto; margin-top:8px; border-radius:4px;';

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

function sanitizeKmzPhotoSegment(raw: string, fallback = 'PT'): string {
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return clean || fallback;
}

function allocateUniqueKmzFileName(
  baseNameWithoutExt: string,
  usedNames: Set<string>,
): string {
  const safeBase = sanitizeKmzPhotoSegment(baseNameWithoutExt, 'foto');
  const firstCandidate = `${safeBase}.jpg`;
  if (!usedNames.has(firstCandidate.toLowerCase())) {
    usedNames.add(firstCandidate.toLowerCase());
    return firstCandidate;
  }
  for (let i = 2; i < 10000; i++) {
    const candidate = `${safeBase}_${i}.jpg`;
    if (!usedNames.has(candidate.toLowerCase())) {
      usedNames.add(candidate.toLowerCase());
      return candidate;
    }
  }
  const fallback = `${safeBase}_${Date.now()}.jpg`;
  usedNames.add(fallback.toLowerCase());
  return fallback;
}

function decodeBase64ToUint8Array(rawBase64: string): Uint8Array | null {
  try {
    const clean = rawBase64.replace(/\s+/g, '');
    if (!clean) return null;
    const binStr = atob(clean);
    if (!binStr.length) return null;
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return bytes.byteLength > 0 ? bytes : null;
  } catch {
    return null;
  }
}

function decodeDataUrlSafely(dataUrl: string): Uint8Array | null {
  try {
    const bytes = dataUrlToUint8Array(dataUrl);
    return bytes.byteLength > 0 ? bytes : null;
  } catch {
    return null;
  }
}

function isNativeFilesystemUri(value?: string): value is string {
  if (!value) return false;
  return (
    value.startsWith('file://') ||
    value.startsWith('content://') ||
    value.startsWith('/')
  );
}

function isFetchableUrl(value?: string): value is string {
  if (!value) return false;
  return (
    value.startsWith('blob:') ||
    value.startsWith('http://') ||
    value.startsWith('https://') ||
    value.startsWith('capacitor://')
  );
}

async function resolvePhotoBytes(
  photo: ResolvablePhotoInput,
): Promise<Uint8Array | null> {
  // 1. In-memory DataURL
  if (photo.dataUrl && photo.dataUrl.startsWith('data:image/')) {
    const bytes = decodeDataUrlSafely(photo.dataUrl);
    if (bytes) return bytes;
  }

  // 2. Stored image resolved from Capacitor Directory.Data / Desktop storage
  try {
    const diskDataUrl = await readPhotoDataUrlFromDisk({
      id: photo.id,
      dataUrl: photo.dataUrl,
      relativePath: photo.relativePath,
      localFileUri: photo.localFileUri || photo.uri,
      fileName: photo.fileName,
      projectId: photo.projectId,
    });
    if (diskDataUrl && diskDataUrl.startsWith('data:image/')) {
      const bytes = decodeDataUrlSafely(diskDataUrl);
      if (bytes) return bytes;
    }
  } catch {
    // Continue to next source
  }

  // 3. Direct native Android URI / filesystem path via Capacitor Filesystem
  if (Capacitor.isNativePlatform()) {
    const nativeCandidates = [
      photo.localFileUri,
      photo.uri,
      photo.displayUrl,
      photo.dataUrl,
    ];
    for (const candidate of nativeCandidates) {
      if (!isNativeFilesystemUri(candidate)) continue;
      try {
        const res = await Filesystem.readFile({ path: candidate });
        if (typeof res.data === 'string' && res.data.length > 0) {
          const bytes = res.data.startsWith('data:')
            ? decodeDataUrlSafely(res.data)
            : decodeBase64ToUint8Array(res.data);
          if (bytes) return bytes;
        } else if (
          res.data &&
          typeof (res.data as Blob).arrayBuffer === 'function'
        ) {
          const buf = await (res.data as Blob).arrayBuffer();
          const bytes = new Uint8Array(buf);
          if (bytes.byteLength > 0) return bytes;
        }
      } catch {
        // Ignore missing/unreadable file and try next candidate
      }
    }
  }

  // 4. Blob / Capacitor / HTTP URLs via fetch
  if (typeof fetch === 'function') {
    const urlCandidates = [
      photo.dataUrl,
      photo.displayUrl,
      photo.uri,
      photo.localFileUri,
    ];
    for (const candidate of urlCandidates) {
      if (!isFetchableUrl(candidate)) continue;
      try {
        const response = await fetch(candidate);
        if (!response.ok) continue;
        const buf = await response.arrayBuffer();
        const bytes = new Uint8Array(buf);
        if (bytes.byteLength > 0) return bytes;
      } catch {
        // Ignore unreachable blob/URL and continue
      }
    }
  }

  // 5. Thumbnail DataURL fallback
  if (photo.thumbnailDataUrl && photo.thumbnailDataUrl.startsWith('data:image/')) {
    const bytes = decodeDataUrlSafely(photo.thumbnailDataUrl);
    if (bytes) return bytes;
  }

  return null;
}

function collectPointPhotosForKmz(
  pt: SurveyPoint,
  bundlePhotos: FieldPhoto[],
): ResolvablePhotoInput[] {
  const fieldPhotos = bundlePhotos.filter((ph) => ph.pointId === pt.id);
  const collected: ResolvablePhotoInput[] = fieldPhotos.map((ph) => ({
    id: ph.id,
    dataUrl: ph.dataUrl,
    thumbnailDataUrl: ph.thumbnailDataUrl,
    localFileUri: ph.localFileUri,
    relativePath: ph.relativePath,
    fileName: ph.fileName,
    projectId: ph.projectId || pt.projectId,
    caption: ph.caption,
  }));

  const seenIds = new Set(collected.map((item) => item.id));
  const seenFiles = new Set(
    collected
      .flatMap((item) => [item.relativePath, item.fileName])
      .filter((v): v is string => Boolean(v)),
  );

  for (const ref of (pt.photos ?? []) as PointPhotoRef[]) {
    if (seenIds.has(ref.id)) continue;
    if (
      (ref.relativePath && seenFiles.has(ref.relativePath)) ||
      (ref.fileName && seenFiles.has(ref.fileName))
    ) {
      continue;
    }
    seenIds.add(ref.id);
    if (ref.relativePath) seenFiles.add(ref.relativePath);
    if (ref.fileName) seenFiles.add(ref.fileName);

    collected.push({
      id: ref.id,
      relativePath: ref.relativePath,
      fileName: ref.fileName,
      uri: ref.uri,
      localFileUri: ref.uri,
      displayUrl: ref.displayUrl,
      projectId: pt.projectId,
    });
  }

  return collected;
}

function isSafeKmzRelativePath(path: string): boolean {
  if (!path.startsWith('files/')) return false;
  const lower = path.toLowerCase();
  return !FORBIDDEN_SRC_PREFIXES.some((prefix) => lower.includes(prefix));
}

function renderKmzImgHtml(entries: KmzPhotoRefEntry[]): string {
  return entries
    .filter((entry) => isSafeKmzRelativePath(entry.relativePath))
    .map(
      (entry) =>
        `<p><img src="${escapeXml(entry.relativePath)}" style="${KMZ_IMG_STYLE}" />${
          entry.caption ? `<br/><small>${escapeXml(entry.caption)}</small>` : ''
        }</p>`,
    )
    .join('');
}

function hasResolvablePhotoCandidate(ph: ResolvablePhotoInput): boolean {
  return Boolean(
    (ph.dataUrl && ph.dataUrl.startsWith('data:image/')) ||
      (ph.thumbnailDataUrl && ph.thumbnailDataUrl.startsWith('data:image/')) ||
      ph.relativePath ||
      ph.localFileUri ||
      ph.uri ||
      ph.displayUrl,
  );
}

export function generateKmlString(
  bundle: ExportBundle,
  embedKmzImages = false,
  embeddedPhotos?: KmzEmbeddedPhotosMap,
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
      let photoEntries: KmzPhotoRefEntry[] = [];
      if (embedKmzImages) {
        if (embeddedPhotos?.pointPhotoPaths) {
          photoEntries = embeddedPhotos.pointPhotoPaths.get(pt.id) ?? [];
        } else {
          const safeCode = sanitizeKmzPhotoSegment(pt.code || pt.id, 'PT');
          const candidates = collectPointPhotosForKmz(pt, photos).filter(
            hasResolvablePhotoCandidate,
          );
          photoEntries = candidates.map((ph, idx) => ({
            relativePath: `files/${safeCode}_${idx + 1}.jpg`,
            caption: ph.caption,
          }));
        }
      }
      const imgHtml = embedKmzImages ? renderKmzImgHtml(photoEntries) : '';

      const poleSpec = formatRemoPoleSpec(pt) || pt.poleType || '-';
      const mtLabel =
        formatPointMtStructureLabel(pt) || pt.structureMt || '-';
      const btLabel =
        formatPointBtStructureLabel(pt) || pt.structureBt || '-';
      const trafoLabel = pt.transformerKva
        ? `${pt.transformerKva} kVA${
            pt.transformerCode
              ? ` (${pt.transformerCode})`
              : pt.transformerNumber
                ? ` (${pt.transformerNumber})`
                : ''
          }`
        : '-';
      const chaveLabel =
        [pt.switchType, pt.switchRating, ...(pt.specialEquipment ?? [])]
          .filter(Boolean)
          .join(' | ') || '-';
      const ipLabel =
        [pt.luminaireType, pt.luminaireCode, pt.luminaireArm]
          .filter(Boolean)
          .join(' | ') || '-';

      const desc = `
        <![CDATA[
          <h3>${escapeXml(pt.code)} — ${escapeXml(pt.status)}</h3>
          <p><b>ID do Ponto:</b> ${escapeXml(pt.code)} (${escapeXml(pt.status)})</p>
          <p><b>Material/Altura/Esforço:</b> ${escapeXml(poleSpec)}</p>
          <p><b>Estruturas MT/BT:</b> MT ${escapeXml(mtLabel)} | BT ${escapeXml(btLabel)}</p>
          <p><b>Trafo/Chave:</b> Trafo: ${escapeXml(trafoLabel)} | Chave: ${escapeXml(chaveLabel)}</p>
          <p><b>IP:</b> ${escapeXml(ipLabel)}</p>
          <p><b>UTM SIRGAS 2000 (${pt.utmZone}${pt.utmHemisphere}):</b> E ${pt.easting.toFixed(2)} m | N ${pt.northing.toFixed(2)} m | Z ${pt.elevation.toFixed(2)} m</p>
          <p><b>Coordenadas Geográficas:</b> Lat ${pt.lat.toFixed(6)} | Lng ${pt.lng.toFixed(6)}</p>
          <p><b>Observações:</b> ${escapeXml(pt.notes || '-')}</p>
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
        <Data name="Poste"><value>${escapeXml(poleSpec)}</value></Data>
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
      let pruningEntries: KmzPhotoRefEntry[] = [];
      if (embedKmzImages) {
        if (embeddedPhotos?.pruningPhotoPaths) {
          pruningEntries = embeddedPhotos.pruningPhotoPaths.get(pd.id) ?? [];
        } else {
          const safePdCode = sanitizeKmzPhotoSegment(pd.code || pd.id, 'PODA');
          const pruningPhotos = getPruningPhotos(pd).filter(
            hasResolvablePhotoCandidate,
          );
          pruningEntries = pruningPhotos.map((ph, idx) => ({
            relativePath:
              idx === 0
                ? `files/${safePdCode}_poda.jpg`
                : `files/${safePdCode}_poda_${idx + 1}.jpg`,
            caption: ph.caption,
          }));
        }
      }
      const imgTag = embedKmzImages ? renderKmzImgHtml(pruningEntries) : '';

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

export async function generateKmzBlob(
  bundle: ExportBundle,
  options?: {
    onProgress?: (current: number, total: number, fileName: string) => void;
  },
): Promise<Blob> {
  const zip = new JSZip();
  const filesFolder = zip.folder('files');
  const usedFileNames = new Set<string>();
  const pointPhotoPaths = new Map<string, KmzPhotoRefEntry[]>();
  const pruningPhotoPaths = new Map<string, KmzPhotoRefEntry[]>();

  let totalPhotos = 0;
  for (const pt of bundle.points) {
    totalPhotos += collectPointPhotosForKmz(pt, bundle.photos).length;
  }
  for (const pd of bundle.prunings) {
    totalPhotos += getPruningPhotos(pd).length;
  }
  let processedPhotos = 0;

  for (const pt of bundle.points) {
    const safeCode = sanitizeKmzPhotoSegment(pt.code || pt.id, 'PT');
    const candidates = collectPointPhotosForKmz(pt, bundle.photos);
    const embeddedForPoint: KmzPhotoRefEntry[] = [];

    for (const ph of candidates) {
      processedPhotos += 1;
      options?.onProgress?.(
        processedPhotos,
        totalPhotos,
        ph.fileName || `${safeCode}_${processedPhotos}.jpg`,
      );
      const bytes = await resolvePhotoBytes(ph);
      if (!bytes || bytes.byteLength === 0) continue;

      const seq = embeddedForPoint.length + 1;
      const fileName = allocateUniqueKmzFileName(
        `${safeCode}_${seq}`,
        usedFileNames,
      );
      filesFolder?.file(fileName, bytes, { compression: 'STORE' });
      embeddedForPoint.push({
        relativePath: `files/${fileName}`,
        caption: ph.caption,
      });
      await new Promise<void>((r) => setTimeout(r, 0));
    }

    if (embeddedForPoint.length > 0) {
      pointPhotoPaths.set(pt.id, embeddedForPoint);
    }
  }

  for (const pd of bundle.prunings) {
    const safePdCode = sanitizeKmzPhotoSegment(pd.code || pd.id, 'PODA');
    const candidates = getPruningPhotos(pd);
    const embeddedForPruning: KmzPhotoRefEntry[] = [];

    for (const ph of candidates) {
      processedPhotos += 1;
      options?.onProgress?.(
        processedPhotos,
        totalPhotos,
        ph.fileName || `${safePdCode}_poda.jpg`,
      );
      const bytes = await resolvePhotoBytes({
        ...ph,
        projectId: ph.projectId || pd.projectId || bundle.project.id,
      });
      if (!bytes || bytes.byteLength === 0) continue;

      const base =
        embeddedForPruning.length === 0
          ? `${safePdCode}_poda`
          : `${safePdCode}_poda_${embeddedForPruning.length + 1}`;
      const fileName = allocateUniqueKmzFileName(base, usedFileNames);
      filesFolder?.file(fileName, bytes, { compression: 'STORE' });
      embeddedForPruning.push({
        relativePath: `files/${fileName}`,
        caption: ph.caption,
      });
      await new Promise<void>((r) => setTimeout(r, 0));
    }

    if (embeddedForPruning.length > 0) {
      pruningPhotoPaths.set(pd.id, embeddedForPruning);
    }
  }

  const kml = generateKmlString(bundle, true, {
    pointPhotoPaths,
    pruningPhotoPaths,
  });
  zip.file('doc.kml', kml, { compression: 'DEFLATE' });

  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}
