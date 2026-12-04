/**
 * Global interaction guard used to pause heavy persistence (localStorage/IndexedDB/Filesystem)
 * and network sync while the user is actively panning, zooming, or dragging elements.
 * Pending tasks are flushed with a 400ms debounce after interaction ends.
 */

type Listener = (interacting: boolean) => void;
type DeferredTask = () => void;

let interactingCount = 0;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<Listener>();
const pendingTasks = new Map<string, DeferredTask>();

export const POST_INTERACTION_DEBOUNCE_MS = 400;

export function isAppInteracting(): boolean {
  return interactingCount > 0;
}

export function subscribeAppInteracting(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners(active: boolean) {
  for (const l of listeners) {
    try {
      l(active);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function beginAppInteraction(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  const wasInteracting = interactingCount > 0;
  interactingCount += 1;
  if (!wasInteracting) {
    notifyListeners(true);
  }
}

export function endAppInteraction(): void {
  if (interactingCount > 0) {
    interactingCount -= 1;
  }
  if (interactingCount === 0) {
    notifyListeners(false);
    if (pendingTasks.size > 0) {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        if (interactingCount > 0) return;
        const tasks = Array.from(pendingTasks.values());
        pendingTasks.clear();
        for (const fn of tasks) {
          try {
            fn();
          } catch {
            // ignore deferred task errors
          }
        }
      }, POST_INTERACTION_DEBOUNCE_MS);
    }
  }
}

export function resetAppInteractionForTest(): void {
  interactingCount = 0;
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  pendingTasks.clear();
}

/**
 * Runs `task` immediately if not interacting (or debounced by 400ms),
 * or defers it until 400ms after interaction ends.
 */
export function runOrDeferAfterInteraction(key: string, task: DeferredTask): void {
  if (interactingCount > 0) {
    pendingTasks.set(key, task);
    return;
  }
  pendingTasks.set(key, task);
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    if (interactingCount > 0) return;
    const tasks = Array.from(pendingTasks.values());
    pendingTasks.clear();
    for (const fn of tasks) {
      try {
        fn();
      } catch {
        // ignore deferred task errors
      }
    }
  }, POST_INTERACTION_DEBOUNCE_MS);
}
