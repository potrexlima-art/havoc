import { useEffect, useRef } from 'react';

export interface ShortcutMatcher {
  keys?: readonly string[];
  codes?: readonly string[];
}

export interface KeyEventLike {
  key: string;
  code: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  };
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (el.isContentEditable) {
    return true;
  }
  if (typeof el.closest === 'function') {
    try {
      if (el.closest('[contenteditable="true"], [contenteditable=""]')) {
        return true;
      }
    } catch {
      // ignore selector errors
    }
  }
  return false;
}

/**
 * Matches a keyboard event by either normalized `e.key` (lowercase) OR `e.code`,
 * ensuring reliability across Android WebView Bluetooth/USB keyboards, Caps Lock,
 * ABNT2 layouts, and events where `e.key` reports `'Unidentified'`.
 */
export function matchesShortcutKey(
  e: KeyEventLike,
  matcher: ShortcutMatcher,
): boolean {
  const keyLower = (e.key || '').toLowerCase();
  const code = e.code || '';

  if (matcher.keys && keyLower && matcher.keys.some((k) => k.toLowerCase() === keyLower)) {
    return true;
  }
  if (matcher.codes && code && matcher.codes.includes(code)) {
    return true;
  }
  return false;
}

export function isZoomInKey(e: KeyEventLike): boolean {
  return matchesShortcutKey(e, {
    keys: ['+', '='],
    codes: ['Equal', 'NumpadAdd'],
  });
}

export function isZoomOutKey(e: KeyEventLike): boolean {
  return matchesShortcutKey(e, {
    keys: ['-', '_'],
    codes: ['Minus', 'NumpadSubtract'],
  });
}

export function isHelpQuestionKey(e: KeyEventLike): boolean {
  if (e.key === '?') return true;
  return Boolean(
    e.shiftKey && (e.code === 'Slash' || e.code === 'IntlRo'),
  );
}

export function getDigitShortcutNumber(e: KeyEventLike): string | null {
  if (/^[0-9]$/.test(e.key || '')) {
    return e.key;
  }
  const digitMatch = /^(?:Digit|Numpad)([0-9])$/.exec(e.code || '');
  return digitMatch ? digitMatch[1] : null;
}

export function isEnterKey(e: KeyEventLike): boolean {
  return matchesShortcutKey(e, {
    keys: ['enter'],
    codes: ['Enter', 'NumpadEnter'],
  });
}

/**
 * Registers a window-level keydown listener in the capture phase (`{ capture: true }`).
 * Automatically ignores editable inputs and only prevents default / stops propagation
 * when the handler returns `true` (meaning the shortcut was recognized by the app).
 */
export function useKeyboardShortcuts(
  handler: (e: KeyboardEvent) => boolean | void,
  enabled = true,
): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableEventTarget(e.target)) {
        return;
      }
      const handled = handlerRef.current(e);
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') {
          e.stopImmediatePropagation();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
    };
  }, [enabled]);
}
