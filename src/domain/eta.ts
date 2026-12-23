/**
 * Centralized ETA configuration and Haversine calculation.
 * ETA = max(prep_minutes) + ceil(haversine_km * ROAD_FACTOR / SPEED_KMPH * 60)
 */
export const ETA_CONFIG = {
  EARTH_RADIUS_KM: 6371,
  ROAD_DETOUR_FACTOR: 1.3,
  AVG_SPEED_KMPH: 20,
} as const;

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return ETA_CONFIG.EARTH_RADIUS_KM * c;
}

export function travelMinutes(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const distanceKm = haversineKm(lat1, lng1, lat2, lng2);
  return Math.ceil(((distanceKm * ETA_CONFIG.ROAD_DETOUR_FACTOR) / ETA_CONFIG.AVG_SPEED_KMPH) * 60);
}

export function calculateEtaMinutes(
  prepMinutesList: number[],
  restaurantLat: number,
  restaurantLng: number,
  userLat: number,
  userLng: number
): number {
  const maxPrep = prepMinutesList.length > 0 ? Math.max(...prepMinutesList) : 0;
  const travel = travelMinutes(restaurantLat, restaurantLng, userLat, userLng);
  return maxPrep + travel;
}
