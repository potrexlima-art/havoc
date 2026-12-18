import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearReverseGeocodeCache,
  extractCityUfFromNominatim,
  isPlaceholderMunicipality,
  resolveProjectMunicipality,
  reverseGeocodeCity,
} from '../reverseGeocode';

describe('Detecção Automática de Cidade/UF via GPS (reverseGeocode)', () => {
  beforeEach(() => {
    clearReverseGeocodeCache();
  });

  it('extrai city/town/municipality/village e UF de respostas Nominatim', () => {
    expect(
      extractCityUfFromNominatim({
        city: 'Contagem',
        state: 'Minas Gerais',
      }),
    ).toEqual({
      city: 'Contagem',
      stateCode: 'MG',
      formatted: 'Contagem - MG',
    });

    expect(
      extractCityUfFromNominatim({
        town: 'Ouro Preto',
        state_code: 'mg',
      }),
    ).toEqual({
      city: 'Ouro Preto',
      stateCode: 'MG',
      formatted: 'Ouro Preto - MG',
    });

    expect(
      extractCityUfFromNominatim({
        municipality: 'Campinas',
        'ISO3166-2-lvl4': 'BR-SP',
      }),
    ).toEqual({
      city: 'Campinas',
      stateCode: 'SP',
      formatted: 'Campinas - SP',
    });

    expect(
      extractCityUfFromNominatim({
        village: 'Lavras Novas',
        state: 'Minas Gerais',
      }),
    ).toEqual({
      city: 'Lavras Novas',
      stateCode: 'MG',
      formatted: 'Lavras Novas - MG',
    });
  });

  it('faz cache por coordenada arredondada (~2 casas decimais) evitando chamadas repetidas', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        address: {
          city: 'Betim',
          state: 'Minas Gerais',
        },
      }),
    });

    const first = await reverseGeocodeCity(-19.9671, -44.1982, {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const second = await reverseGeocodeCity(-19.9689, -44.1974, {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(first?.formatted).toBe('Betim - MG');
    expect(second?.formatted).toBe('Betim - MG');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retorna null silenciosamente quando offline, timeout, HTTP erro ou coordenada inválida (0,0)', async () => {
    expect(await reverseGeocodeCity(0, 0)).toBeNull();

    const offlineFetch = vi.fn().mockRejectedValue(new Error('Network offline'));
    expect(
      await reverseGeocodeCity(-19.92, -43.94, {
        fetchImpl: offlineFetch as unknown as typeof fetch,
      }),
    ).toBeNull();

    const errStatusFetch = vi.fn().mockResolvedValue({ ok: false, status: 503 });
    expect(
      await reverseGeocodeCity(-19.95, -43.99, {
        fetchImpl: errStatusFetch as unknown as typeof fetch,
      }),
    ).toBeNull();
  });

  it('identifica placeholders e preserva município editado manualmente ou autoDetectedCity legado', () => {
    expect(isPlaceholderMunicipality('')).toBe(true);
    expect(isPlaceholderMunicipality('Minas Gerais')).toBe(true);
    expect(isPlaceholderMunicipality('Belo Horizonte - MG')).toBe(false);

    expect(
      resolveProjectMunicipality({
        municipality: 'Contagem - MG',
        autoDetectedCity: 'Betim - MG',
      }),
    ).toBe('Contagem - MG');

    expect(
      resolveProjectMunicipality({
        municipality: '',
        autoDetectedCity: 'Nova Lima - MG',
      }),
    ).toBe('Nova Lima - MG');

    expect(
      resolveProjectMunicipality({
        municipality: 'Minas Gerais',
        autoDetectedCity: 'Sabará - MG',
      }),
    ).toBe('Sabará - MG');
  });
});
