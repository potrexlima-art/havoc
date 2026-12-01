import type { Database, SqlJsStatic } from 'sql.js';

export interface MbTilesArchive {
  name: string;
  minZoom: number;
  maxZoom: number;
  bounds?: [number, number, number, number]; // [west, south, east, north]
  getTileDataUrl: (z: number, x: number, y: number) => string | null;
  close: () => void;
}

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    sqlJsPromise = (async () => {
      try {
        const mod = (await import('sql.js')) as unknown as {
          default?: ((config?: { locateFile?: () => string }) => Promise<SqlJsStatic>) | {
            default?: (config?: { locateFile?: () => string }) => Promise<SqlJsStatic>;
          };
        };

        const candidate =
          typeof mod.default === 'function'
            ? mod.default
            : typeof (mod.default as { default?: unknown } | undefined)?.default === 'function'
              ? (mod.default as { default: (config?: { locateFile?: () => string }) => Promise<SqlJsStatic> }).default
              : (mod as unknown as (config?: { locateFile?: () => string }) => Promise<SqlJsStatic>);

        if (typeof candidate !== 'function') {
          throw new Error('Módulo sql.js não exportou função inicializadora.');
        }

        return await candidate({
          locateFile: () => '/sql-wasm.wasm',
        });
      } catch (err) {
        sqlJsPromise = null;
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Falha ao inicializar SQLite/WASM (/sql-wasm.wasm): ${msg}`);
      }
    })();
  }
  return sqlJsPromise;
}

export async function openMbTilesArchive(
  buffer: ArrayBuffer,
  filename: string,
): Promise<MbTilesArchive> {
  const SQL = await getSqlJs();
  const db: Database = new SQL.Database(new Uint8Array(buffer));

  const metadata: Record<string, string> = {};
  try {
    const res = db.exec('SELECT name, value FROM metadata');
    if (res.length > 0) {
      for (const row of res[0].values) {
        metadata[String(row[0])] = String(row[1]);
      }
    }
  } catch {
    // Some minimal mbtiles might lack metadata rows
  }

  let bounds: [number, number, number, number] | undefined;
  if (metadata.bounds) {
    const parts = metadata.bounds.split(',').map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite)) {
      bounds = [parts[0], parts[1], parts[2], parts[3]];
    }
  }

  const minZoom = metadata.minzoom ? Number(metadata.minzoom) : 0;
  const maxZoom = metadata.maxzoom ? Number(metadata.maxzoom) : 19;
  const urlCache = new Map<string, string>();
  const stmt = db.prepare(
    'SELECT tile_data FROM tiles WHERE zoom_level = ? AND tile_column = ? AND tile_row = ?',
  );

  const getTileDataUrl = (z: number, x: number, y: number): string | null => {
    const key = `${z}/${x}/${y}`;
    const cached = urlCache.get(key);
    if (cached) return cached;

    // MBTiles uses TMS Y-axis (flipped relative to XYZ Slippy Map)
    const tmsY = Math.pow(2, z) - 1 - y;
    stmt.bind([z, x, tmsY]);
    let dataUrl: string | null = null;
    if (stmt.step()) {
      const row = stmt.get();
      const bytes = row[0] as Uint8Array;
      if (bytes && bytes.length > 0) {
        const mime =
          bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : 'image/jpeg';
        const copy = new Uint8Array(bytes.length);
        copy.set(bytes);
        const blob = new Blob([copy], { type: mime });
        dataUrl = URL.createObjectURL(blob);
        urlCache.set(key, dataUrl);
      }
    }
    stmt.reset();
    return dataUrl;
  };

  return {
    name: metadata.name || filename,
    minZoom,
    maxZoom,
    bounds,
    getTileDataUrl,
    close: () => {
      stmt.free();
      for (const url of urlCache.values()) {
        URL.revokeObjectURL(url);
      }
      urlCache.clear();
      db.close();
    },
  };
}
