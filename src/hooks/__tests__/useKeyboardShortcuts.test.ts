import { describe, expect, it } from 'vitest';
import {
  getDigitShortcutNumber,
  isEditableEventTarget,
  isEnterKey,
  isHelpQuestionKey,
  isZoomInKey,
  isZoomOutKey,
  matchesShortcutKey,
} from '../useKeyboardShortcuts';

describe('useKeyboardShortcuts (Normalização para tablet Android / ABNT2 / Caps Lock)', () => {
  it('reconhece atalhos por e.key em maiúscula/minúscula e por e.code quando e.key é Unidentified', () => {
    expect(matchesShortcutKey({ key: 'V', code: 'KeyV' }, { keys: ['v'], codes: ['KeyV'] })).toBe(true);
    expect(matchesShortcutKey({ key: 'Unidentified', code: 'KeyM' }, { keys: ['m'], codes: ['KeyM'] })).toBe(true);
    expect(matchesShortcutKey({ key: 'Unidentified', code: 'KeyX' }, { keys: ['x'], codes: ['KeyX'] })).toBe(true);
    expect(matchesShortcutKey({ key: 'Unidentified', code: 'KeyH' }, { keys: ['h'], codes: ['KeyH'] })).toBe(true);
    expect(matchesShortcutKey({ key: 'Unidentified', code: 'KeyP' }, { keys: ['p'], codes: ['KeyP'] })).toBe(true);
    expect(matchesShortcutKey({ key: 'a', code: 'KeyA' }, { keys: ['b'], codes: ['KeyB'] })).toBe(false);
  });

  it('reconhece zoom + / - tanto no teclado principal quanto no numpad', () => {
    expect(isZoomInKey({ key: '+', code: 'Equal' })).toBe(true);
    expect(isZoomInKey({ key: '=', code: 'Equal' })).toBe(true);
    expect(isZoomInKey({ key: 'Unidentified', code: 'NumpadAdd' })).toBe(true);
    expect(isZoomOutKey({ key: '-', code: 'Minus' })).toBe(true);
    expect(isZoomOutKey({ key: 'Unidentified', code: 'NumpadSubtract' })).toBe(true);
    expect(isZoomInKey({ key: '-', code: 'Minus' })).toBe(false);
  });

  it('reconhece ? em layouts US (Slash) e ABNT2 (IntlRo)', () => {
    expect(isHelpQuestionKey({ key: '?', code: 'Slash', shiftKey: true })).toBe(true);
    expect(isHelpQuestionKey({ key: 'Unidentified', code: 'Slash', shiftKey: true })).toBe(true);
    expect(isHelpQuestionKey({ key: 'Unidentified', code: 'IntlRo', shiftKey: true })).toBe(true);
    expect(isHelpQuestionKey({ key: '/', code: 'Slash', shiftKey: false })).toBe(false);
  });

  it('extrai dígitos 0–9 via e.key, DigitX e NumpadX', () => {
    expect(getDigitShortcutNumber({ key: '3', code: 'Digit3' })).toBe('3');
    expect(getDigitShortcutNumber({ key: 'Unidentified', code: 'Digit0' })).toBe('0');
    expect(getDigitShortcutNumber({ key: 'Unidentified', code: 'Numpad2' })).toBe('2');
    expect(getDigitShortcutNumber({ key: 'a', code: 'KeyA' })).toBeNull();
  });

  it('reconhece Enter e NumpadEnter mesmo com e.key Unidentified', () => {
    expect(isEnterKey({ key: 'Enter', code: 'Enter' })).toBe(true);
    expect(isEnterKey({ key: 'Unidentified', code: 'Enter' })).toBe(true);
    expect(isEnterKey({ key: 'Unidentified', code: 'NumpadEnter' })).toBe(true);
    expect(isEnterKey({ key: 'Escape', code: 'Escape' })).toBe(false);
  });

  it('bloqueia atalhos quando o foco está em campos editáveis', () => {
    expect(isEditableEventTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableEventTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(isEditableEventTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableEventTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isEditableEventTarget({ tagName: 'DIV', isContentEditable: false } as unknown as EventTarget)).toBe(false);
    expect(isEditableEventTarget(null)).toBe(false);
  });
});
