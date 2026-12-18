export const CROQUI_BASE_WIDTH = 920;
export const CROQUI_BASE_HEIGHT = 650;
export const CROQUI_MIN_ASPECT = 0.45;
export const CROQUI_MAX_ASPECT = 2.6;

export interface CroquiBoardSize {
  width: number;
  height: number;
}

/**
 * Calculates the interactive SVG viewBox dimensions so the Croqui board fills
 * the measured container in both portrait and landscape orientations without
 * letterboxing or clipping the fixed-width right legend panel.
 */
export function computeCroquiResponsiveBoardSize(
  containerWidth: number,
  containerHeight: number,
  isExporting = false,
): CroquiBoardSize {
  if (
    isExporting ||
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    containerWidth <= 0 ||
    containerHeight <= 0
  ) {
    return {
      width: CROQUI_BASE_WIDTH,
      height: CROQUI_BASE_HEIGHT,
    };
  }

  const rawAspect = containerWidth / containerHeight;
  const aspect = Math.max(
    CROQUI_MIN_ASPECT,
    Math.min(CROQUI_MAX_ASPECT, rawAspect),
  );
  const baseAspect = CROQUI_BASE_WIDTH / CROQUI_BASE_HEIGHT;

  if (aspect < baseAspect) {
    return {
      width: CROQUI_BASE_WIDTH,
      height: Math.max(
        CROQUI_BASE_HEIGHT,
        Math.round(CROQUI_BASE_WIDTH / aspect),
      ),
    };
  }

  return {
    width: Math.max(
      CROQUI_BASE_WIDTH,
      Math.round(CROQUI_BASE_HEIGHT * aspect),
    ),
    height: CROQUI_BASE_HEIGHT,
  };
}
