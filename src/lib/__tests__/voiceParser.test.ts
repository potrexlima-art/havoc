import { describe, expect, it } from 'vitest';
import { parseVoiceCroquiCommand } from '../voiceParser';

describe('voiceParser (Voice-to-Croqui CEMIG NLP)', () => {
  it('parses "Ponto 1, poste 11-300 novo, estrutura N1, luminária LED 150W"', () => {
    const cmd = parseVoiceCroquiCommand(
      'Ponto 1, poste 11-300 novo, estrutura N1, luminária LED 150W',
    );
    expect(cmd.matched).toBe(true);
    expect(cmd.action).toBe('CREATE_OR_UPDATE_POINT');
    expect(cmd.pointNumber).toBe(1);
    expect(cmd.status).toBe('IMPLANTAR');
    expect(cmd.poleType).toBe('CIRCULAR');
    expect(cmd.poleHeightM).toBe(11);
    expect(cmd.poleLoadDaN).toBe(300);
    expect(cmd.structureMt).toBe('N1');
    expect(cmd.luminaireType).toBe('LED 150W');
    expect(cmd.luminairePowerW).toBe(150);
  });

  it('parses existing double-T pole with transformer and span connection', () => {
    const pt = parseVoiceCroquiCommand(
      'Ponto 4 poste duplo T 12/600 existente estrutura CE3 trafo 75 kVA',
    );
    expect(pt.status).toBe('EXISTENTE');
    expect(pt.poleType).toBe('DUPLO_T');
    expect(pt.poleHeightM).toBe(12);
    expect(pt.poleLoadDaN).toBe(600);
    expect(pt.structureMt).toBe('CE3');
    expect(pt.transformerKva).toBe(75);

    const span = parseVoiceCroquiCommand('Ligar ponto 1 ao ponto 2 rede MT novo');
    expect(span.matched).toBe(true);
    expect(span.action).toBe('CONNECT_SPAN');
    expect(span.spanFrom).toBe(1);
    expect(span.spanTo).toBe(2);
    expect(span.networkType).toBe('MT');
  });

  it('recognizes wood pole ("madeira") without requiring the word "poste"', () => {
    const wood = parseVoiceCroquiCommand('Ponto 3, madeira existente, estrutura N1');
    expect(wood.matched).toBe(true);
    expect(wood.pointNumber).toBe(3);
    expect(wood.status).toBe('EXISTENTE');
    expect(wood.poleType).toBe('MADEIRA');
    expect(wood.structureMt).toBe('N1');
  });

  it('parses span voice command with explicit MT and BT cables', () => {
    const cmd = parseVoiceCroquiCommand(
      'Vão PT-01 para PT-02 existente, cabo MT 1/0 CAA e BT multiplex 3x70',
    );
    expect(cmd.matched).toBe(true);
    expect(cmd.action).toBe('CONNECT_SPAN');
    expect(cmd.spanFrom).toBe(1);
    expect(cmd.spanTo).toBe(2);
    expect(cmd.status).toBe('EXISTENTE');
    expect(cmd.networkType).toBe('MT_BT');
    expect(cmd.cableMt).toBe('3x1/0 AWG CAA');
    expect(cmd.cableBt).toBe('3x70+54,6 mm² Al Mux');
  });
});
