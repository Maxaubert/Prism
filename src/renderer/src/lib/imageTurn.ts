/**
 * The picture's angle only ever GROWS (R, the button, the menu's Rotate). It
 * used to wrap at 360, and the layer's transform is animated, so the fourth
 * press spun the picture 270 degrees back instead of 90 on.
 */
export const turnRight = (deg: number): number => deg + 90

/** The nearest upright angle, for the next picture: a layer at 360 is already
 *  upright, and sending it to 0 would spin it. */
export const upright = (deg: number): number => Math.round(deg / 360) * 360
