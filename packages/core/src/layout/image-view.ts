/**
 * Zoom and pan for the folder image viewer (T2.4.3c), in CSS px. The image is drawn at
 * `translate(x, y) scale(scale)` with its origin at the top left of the stage.
 */
export interface ImageView {
  scale: number;
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Closer than 8× a photo's own pixels shows nothing new. */
export const IMAGE_MAX_SCALE = 8;

function fitScale(nat: Size, stage: Size): number {
  if (nat.width <= 0 || nat.height <= 0 || stage.width <= 0 || stage.height <= 0) return 1;
  // Never enlarge to fit: a small image shows at its own size.
  return Math.min(1, stage.width / nat.width, stage.height / nat.height);
}

/** Keeps the image covering the stage where it's larger, centered where it's smaller. */
export function clampView(view: ImageView, nat: Size, stage: Size): ImageView {
  const axis = (pos: number, natLen: number, stageLen: number) => {
    const len = natLen * view.scale;
    if (len <= stageLen) return (stageLen - len) / 2;
    return Math.min(0, Math.max(stageLen - len, pos));
  };
  return {
    scale: view.scale,
    x: axis(view.x, nat.width, stage.width),
    y: axis(view.y, nat.height, stage.height),
  };
}

/** The whole image in the stage, centered. */
export function fitView(nat: Size, stage: Size): ImageView {
  return clampView({ scale: fitScale(nat, stage), x: 0, y: 0 }, nat, stage);
}

/** Zooms by `factor` around a stage point (fingers, cursor), within fit…IMAGE_MAX_SCALE. */
export function zoomViewAt(
  view: ImageView,
  factor: number,
  point: { x: number; y: number },
  nat: Size,
  stage: Size,
): ImageView {
  const min = fitScale(nat, stage);
  const scale = Math.min(IMAGE_MAX_SCALE, Math.max(min, view.scale * factor));
  const k = scale / view.scale;
  return clampView(
    { scale, x: point.x - (point.x - view.x) * k, y: point.y - (point.y - view.y) * k },
    nat,
    stage,
  );
}
