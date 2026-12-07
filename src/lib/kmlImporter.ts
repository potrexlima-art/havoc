import JSZip from 'jszip';
import { latLngToUtm, utmDistanceM } from './coords';
import type {
  KmlGeometryFeature,
  KmlOverlayData,
  KmlPointFeature,
  NetworkSpan,
  SurveyPoint,
  VectorDrawingStroke,
} from '../types/models';

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractFirstTagText(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

function parseKmlCoordinatesText(rawText: string): Array<[number, number, number?]> {
  const tokens = rawText.trim().split(/\s+/).filter(Boolean);
  const out: Array<[number, number, number?]> = [];
  for (const tok of tokens) {
    const parts = tok.split(',');
    if (parts.length < 2) continue;
    const lng = Number(parts[0]);
    const lat = Number(parts[1]);
    const alt = parts.length >= 3 ? Number(parts[2]) : undefined;
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180
    ) {
      out.push(
        alt !== undefined && Number.isFinite(alt)
          ? [lat, lng, alt]
          : [lat, lng],
      );
    }
  }
  return out;
}

function collectMatches(block: string, pattern: RegExp): string[] {
  const results: string[] = [];
  let m: RegExpExecArray | null;
  const rx = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  while ((m = rx.exec(block)) !== null) {
    results.push(m[1] ?? m[0]);
  }
  return results;
}

function extractGeometriesFromContainer(
  containerXml: string,
  name: string,
  description: string,
  pointsOut: KmlPointFeature[],
  linesOut: KmlGeometryFeature[],
  polygonsOut: KmlGeometryFeature[],
): void {
  // Handle nested <MultiGeometry> transparently by extracting all <Point>, <LineString>, <Polygon>
  const pointBlocks = collectMatches(containerXml, /<Point\b[^>]*>([\s\S]*?)<\/Point>/gi);
  for (const pb of pointBlocks) {
    const coordStr = extractFirstTagText(pb, 'coordinates');
    const coords = parseKmlCoordinatesText(coordStr);
    for (const c of coords) {
      pointsOut.push({
        name: name || `P-${pointsOut.length + 1}`,
        description: description || undefined,
        lat: c[0],
        lng: c[1],
        altitude: c[2],
      });
    }
  }

  const lineBlocks = collectMatches(containerXml, /<LineString\b[^>]*>([\s\S]*?)<\/LineString>/gi);
  for (const lb of lineBlocks) {
    const coordStr = extractFirstTagText(lb, 'coordinates');
    const coords = parseKmlCoordinatesText(coordStr);
    if (coords.length >= 2) {
      linesOut.push({
        name: name || `Linha ${linesOut.length + 1}`,
        description: description || undefined,
        coords,
      });
    }
  }

  const polyBlocks = collectMatches(containerXml, /<Polygon\b[^>]*>([\s\S]*?)<\/Polygon>/gi);
  for (const plb of polyBlocks) {
    const outerMatch = plb.match(/<outerBoundaryIs\b[^>]*>([\s\S]*?)<\/outerBoundaryIs>/i);
    const scope = outerMatch ? outerMatch[1] : plb;
    const coordStr = extractFirstTagText(scope, 'coordinates');
    const coords = parseKmlCoordinatesText(coordStr);
    if (coords.length >= 3) {
      polygonsOut.push({
        name: name || `Polígono ${polygonsOut.length + 1}`,
        description: description || undefined,
        coords,
      });
    }
  }
}

/**
 * Faz o parse completo de arquivo .KML (suportando DOMParser em browser e parser XML puro em Node/Vitest),
 * lendo <Placemark>, <Point>, <LineString>, <Polygon>, <MultiGeometry>, <name>, <description> e <coordinates>.
 */
export function parseKmlText(xmlText: string, fileName = 'import.kml'): KmlOverlayData {
  const points: KmlPointFeature[] = [];
  const lines: KmlGeometryFeature[] = [];
  const polygons: KmlGeometryFeature[] = [];

  const placemarks = collectMatches(xmlText, /<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/gi);
  if (placemarks.length > 0) {
    for (const pm of placemarks) {
      const name = extractFirstTagText(pm, 'name');
      const description = extractFirstTagText(pm, 'description');
      extractGeometriesFromContainer(
        pm,
        name,
        description,
        points,
        lines,
        polygons,
      );
    }
  } else {
    // Fallback para KML sem tags <Placemark> explícitas
    const docName = extractFirstTagText(xmlText, 'name') || fileName;
    extractGeometriesFromContainer(xmlText, docName, '', points, lines, polygons);
  }

  return {
    fileName,
    visible: true,
    importedAt: new Date().toISOString(),
    points,
    lines,
    polygons,
  };
}

/**
 * Lê um arquivo .KML ou .KMZ (extraindo o primeiro *.kml / doc.kml via JSZip).
 */
export async function parseKmlOrKmzFile(file: File): Promise<KmlOverlayData> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.kmz')) {
    const buf = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buf);
    const kmlEntry =
      zip.file('doc.kml') ??
      zip.file(/\.kml$/i)[0];
    if (!kmlEntry) {
      throw new Error('Arquivo .KMZ não contém doc.kml válido.');
    }
    const xmlText = await kmlEntry.async('text');
    return parseKmlText(xmlText, file.name);
  }

  const xmlText = await file.text();
  return parseKmlText(xmlText, file.name);
}

/**
 * Calcula bounding box [[minLat, minLng], [maxLat, maxLng]] para `map.fitBounds`.
 */
export function computeKmlBounds(
  kml: KmlOverlayData | undefined | null,
): [[number, number], [number, number]] | null {
  if (!kml) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  const push = (lat: number, lng: number) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  };
  for (const pt of kml.points) push(pt.lat, pt.lng);
  for (const ln of kml.lines) {
    for (const c of ln.coords) push(c[0], c[1]);
  }
  for (const pl of kml.polygons) {
    for (const c of pl.coords) push(c[0], c[1]);
  }
  if (!Number.isFinite(minLat) || !Number.isFinite(maxLat)) return null;
  // Expande levemente caso seja apenas 1 ponto
  if (Math.abs(maxLat - minLat) < 0.0001 && Math.abs(maxLng - minLng) < 0.0001) {
    return [
      [minLat - 0.0005, minLng - 0.0005],
      [maxLat + 0.0005, maxLng + 0.0005],
    ];
  }
  return [
    [minLat, minLng],
    [maxLat, maxLng],
  ];
}

/**
 * Modo 2: Converte feições KML em Pontos editáveis do projeto + Vãos/Traços vetoriais.
 */
export function convertKmlToProjectEntities(
  kml: KmlOverlayData,
  projectId: string,
  utmZone: number,
  startSequence = 1,
): {
  points: SurveyPoint[];
  spans: NetworkSpan[];
  vectorDrawings: VectorDrawingStroke[];
} {
  const now = new Date().toISOString();
  let seq = startSequence;

  const points: SurveyPoint[] = kml.points.map((kp) => {
    const utm = latLngToUtm(kp.lat, kp.lng, utmZone);
    const ptCode = kp.name?.trim() || `PT-${String(seq).padStart(3, '0')}`;
    const currentSeq = seq++;
    return {
      id: `pt-kml-${Date.now()}-${currentSeq}-${Math.random().toString(36).slice(2, 6)}`,
      projectId,
      code: ptCode,
      sequenceNumber: currentSeq,
      lat: kp.lat,
      lng: kp.lng,
      easting: utm.easting,
      northing: utm.northing,
      utmZone: utm.zone,
      utmHemisphere: utm.hemisphere,
      elevation: kp.altitude !== undefined ? Number(kp.altitude.toFixed(2)) : 0,
      elevationSource: kp.altitude !== undefined ? 'GNSS' : 'MANUAL',
      accuracyM: 1.0,
      fixQuality: 'MANUAL_SATELITE',
      status: 'EXISTENTE',
      poleType: 'CIRCULAR',
      poleHeightM: 11,
      poleLoadDaN: 300,
      notes: kp.description
        ? `Importado de ${kml.fileName}: ${kp.description}`
        : `Importado de ${kml.fileName}`,
      createdAt: now,
      updatedAt: now,
    };
  });

  const spans: NetworkSpan[] = [];
  const vectorDrawings: VectorDrawingStroke[] = [];

  for (let i = 0; i < kml.lines.length; i++) {
    const ln = kml.lines[i];
    const strokePts = ln.coords.map(([lat, lng]) => {
      const utm = latLngToUtm(lat, lng, utmZone);
      return { easting: utm.easting, northing: utm.northing, lat, lng };
    });
    if (strokePts.length >= 2) {
      vectorDrawings.push({
        id: `vd-kml-${Date.now()}-${i}`,
        projectId,
        tool: 'POLYLINE',
        layer: 'MEIO_FIO_RUA',
        colorHex: '#22D3EE',
        strokeWidth: 2.2,
        dashStyle: 'SOLID',
        closed: false,
        points: strokePts,
        label: ln.name,
        createdAt: now,
      });
    }

    // Se a linha tiver exatamente 2 vértices próximos a pontos KML importados, cria também um Vão
    if (ln.coords.length >= 2 && points.length >= 2) {
      for (let v = 0; v < ln.coords.length - 1; v++) {
        const uA = latLngToUtm(ln.coords[v][0], ln.coords[v][1], utmZone);
        const uB = latLngToUtm(ln.coords[v + 1][0], ln.coords[v + 1][1], utmZone);
        const nearA = points.find((p) => utmDistanceM(p, uA) <= 2.5);
        const nearB = points.find((p) => utmDistanceM(p, uB) <= 2.5);
        if (nearA && nearB && nearA.id !== nearB.id) {
          spans.push({
            id: `sp-kml-${Date.now()}-${i}-${v}`,
            projectId,
            fromPointId: nearA.id,
            toPointId: nearB.id,
            status: 'EXISTENTE',
            networkType: 'BT',
            cableType: '3x70+54,6 mm² Al Mux',
            cableBt: '3x70+54,6 mm² Al Mux',
            lengthM: Number(utmDistanceM(nearA, nearB).toFixed(2)),
            notes: ln.description || `Linha KML: ${ln.name}`,
            createdAt: now,
          });
        }
      }
    }
  }

  for (let i = 0; i < kml.polygons.length; i++) {
    const pl = kml.polygons[i];
    const strokePts = pl.coords.map(([lat, lng]) => {
      const utm = latLngToUtm(lat, lng, utmZone);
      return { easting: utm.easting, northing: utm.northing, lat, lng };
    });
    if (strokePts.length >= 3) {
      vectorDrawings.push({
        id: `vd-kml-poly-${Date.now()}-${i}`,
        projectId,
        tool: 'POLYGON',
        layer: 'EDIFICACAO_LOTE',
        colorHex: '#F59E0B',
        strokeWidth: 2,
        dashStyle: 'DASHED',
        closed: true,
        points: strokePts,
        label: pl.name,
        createdAt: now,
      });
    }
  }

  return { points, spans, vectorDrawings };
}
