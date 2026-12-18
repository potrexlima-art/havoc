import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LICENSE_MASTER_SECRET,
  generateLicenseKey,
  hmacSha256Hex,
  hmacSha256HexPure,
  normalizeDeviceId,
  validateLicenseKey,
} from '../../utils/license';

describe('Sistema de Licença Offline por Device ID (HMAC-SHA256)', () => {
  it('produz HMAC-SHA256 idêntico ao node:crypto (WebCrypto e fallback puro JS)', async () => {
    const secret = LICENSE_MASTER_SECRET;
    const message = 'HVC1|HVC-A1B2-C3D4-E5F6-0708|20271231';
    const expected = createHmac('sha256', secret)
      .update(message, 'utf8')
      .digest('hex')
      .toUpperCase();

    expect(hmacSha256HexPure(secret, message)).toBe(expected);
    expect(await hmacSha256Hex(secret, message)).toBe(expected);
  });

  it('normaliza Device ID em vários formatos e rejeita inválidos', () => {
    expect(normalizeDeviceId('hvc-a1b2 c3d4 e5f6 0708')).toBe('HVC-A1B2-C3D4-E5F6-0708');
    expect(normalizeDeviceId('a1b2c3d4e5f60708')).toBe('HVC-A1B2-C3D4-E5F6-0708');
    expect(normalizeDeviceId('HVC-INVALID')).toBeNull();
    expect(normalizeDeviceId('1234')).toBeNull();
  });

  it('valida chave com prazo futuro, no último dia e acesso vitalício', async () => {
    const deviceId = 'HVC-1122-3344-5566-7788';
    const refNow = new Date(2026, 11, 18, 10, 0, 0); // 18/12/2026

    const futureKey = await generateLicenseKey(deviceId, '20261228');
    const futureRes = await validateLicenseKey(futureKey, deviceId, refNow);
    expect(futureRes.valid).toBe(true);
    expect(futureRes.reason).toBe('OK');
    expect(futureRes.isLifetime).toBe(false);
    expect(futureRes.daysRemaining).toBe(10);
    expect(futureRes.expiringSoon).toBe(false);
    expect(futureRes.expiresAtFormatted).toBe('28/12/2026');

    const lastDayKey = await generateLicenseKey(deviceId, '20261218');
    const lastDayRes = await validateLicenseKey(lastDayKey, deviceId, refNow);
    expect(lastDayRes.valid).toBe(true);
    expect(lastDayRes.daysRemaining).toBe(0);
    expect(lastDayRes.expiringSoon).toBe(true);

    const lifeKey = await generateLicenseKey(deviceId, 'LIFE');
    const lifeRes = await validateLicenseKey(lifeKey, deviceId, refNow);
    expect(lifeRes.valid).toBe(true);
    expect(lifeRes.isLifetime).toBe(true);
    expect(lifeRes.expiresAtFormatted).toBe('Vitalício');
    expect(lifeRes.expiringSoon).toBe(false);
  });

  it('rejeita chave expirada, adulterada, de outro aparelho e malformada', async () => {
    const deviceA = 'HVC-AAAA-BBBB-CCCC-DDDD';
    const deviceB = 'HVC-1111-2222-3333-4444';
    const refNow = new Date(2026, 11, 18, 10, 0, 0); // 18/12/2026

    const expiredKey = await generateLicenseKey(deviceA, '20261217');
    const expiredRes = await validateLicenseKey(expiredKey, deviceA, refNow);
    expect(expiredRes.valid).toBe(false);
    expect(expiredRes.reason).toBe('EXPIRED');

    const validKeyA = await generateLicenseKey(deviceA, 'LIFE');
    const mismatchRes = await validateLicenseKey(validKeyA, deviceB, refNow);
    expect(mismatchRes.valid).toBe(false);
    expect(mismatchRes.reason).toBe('DEVICE_MISMATCH');

    const tamperedKey = `${validKeyA.slice(0, -1)}${validKeyA.endsWith('A') ? 'B' : 'A'}`;
    const tamperedRes = await validateLicenseKey(tamperedKey, deviceA, refNow);
    expect(tamperedRes.valid).toBe(false);
    expect(tamperedRes.reason).toBe('INVALID_SIGNATURE');

    const malformedRes = await validateLicenseKey('CHAVE-INVALIDA', deviceA, refNow);
    expect(malformedRes.valid).toBe(false);
    expect(malformedRes.reason).toBe('INVALID_FORMAT');
  });

  it('mantém admin/keygen.html fora de src/ e public/ com a mesma LICENSE_MASTER_SECRET', () => {
    const rootDir = path.resolve(__dirname, '../../..');
    const keygenPath = path.join(rootDir, 'admin', 'keygen.html');
    expect(fs.existsSync(keygenPath)).toBe(true);
    expect(fs.existsSync(path.join(rootDir, 'public', 'keygen.html'))).toBe(false);
    expect(fs.existsSync(path.join(rootDir, 'src', 'keygen.html'))).toBe(false);

    const html = fs.readFileSync(keygenPath, 'utf8');
    const match = html.match(/const\s+LICENSE_MASTER_SECRET\s*=\s*'([^']+)'/);
    expect(match?.[1]).toBe(LICENSE_MASTER_SECRET);
  });
});
