// Coordinates are integer pixels of the reduced file, after EXIF orientation
// and then clockwise quarter turns. Left is always the physical left edge.
export type Dimensions = { width: number; height: number };
export type Square = { left: number; top: number; size: number };
export type PhotoAdjustment = {
  turns: number;
  crop: Square | null;
  brightness: number;
};

export const minCrop = 400;
export const brightness = { min: 80, max: 160, step: 20 };
export const originalPhoto: PhotoAdjustment = {
  turns: 0,
  crop: null,
  brightness: 100,
};

export function turnedSize({ width, height }: Dimensions, turns: number) {
  return turns % 2 ? { width: height, height: width } : { width, height };
}

export function fitSquare({ width, height }: Dimensions, square: Square) {
  const size = Math.max(
    minCrop,
    Math.min(width, height, Math.round(square.size))
  );
  return {
    left: Math.max(0, Math.min(width - size, Math.round(square.left))),
    top: Math.max(0, Math.min(height - size, Math.round(square.top))),
    size,
  };
}

// Keep the same piece of the picture selected when turning a crop.
export function turnPhoto(
  source: Dimensions,
  adjustment: PhotoAdjustment,
  direction: -1 | 1
): PhotoAdjustment {
  const { turns, crop } = adjustment;
  const { width, height } = turnedSize(source, turns);
  const next = { ...adjustment, turns: (turns + direction + 4) % 4 };
  if (!crop) return next;
  const { left, top, size } = crop;
  next.crop =
    direction === 1
      ? { left: height - top - size, top: left, size }
      : { left: top, top: width - left - size, size };
  return next;
}
