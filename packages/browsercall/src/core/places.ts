/**
 * How many cameras may be on at once, including the host's. Each camera is sent
 * to everyone, so bigger rooms get fewer: 5 for six people, 3 for ten.
 */
export function cameraPlaces(people: number, max: number): number {
  const extra = people - (max + 1);
  return extra <= 0 ? max : Math.max(Math.min(2, max), max - Math.ceil(extra / 2));
}
