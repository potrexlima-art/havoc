/**
 * Formata um tamanho em bytes para exibição amigável em MB no padrão brasileiro (vírgula decimal).
 * - Valores abaixo de 100 KB (102.400 bytes) retornam "< 0,1 MB".
 * - Valores >= 100 KB retornam em MB com 1 casa decimal (ex.: 27556 KB -> "26,9 MB").
 */
export function formatServiceDataSizeMb(bytes: number | undefined | null): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 100 * 1024) {
    return '< 0,1 MB';
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1).replace('.', ',')} MB`;
}
