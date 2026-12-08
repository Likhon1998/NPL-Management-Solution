import type { GpsLog } from '../types';
import { getItem } from './storage';
import { createRecord } from './repository';
import { getParamNumber } from './derived';

export function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

/**
 * Simulated GPS ping – no device GPS is used. Generates coordinates near the loan's branch (visit target)
 * or the RM's base location and records the geofence verification result.
 */
export function simulateGpsPing(rmId: string, event: GpsLog['event'], loanId?: string): GpsLog | undefined {
  const rm = getItem('rms', rmId);
  if (!rm) return undefined;
  const loan = loanId ? getItem('loans', loanId) : undefined;
  const customer = loan ? getItem('customers', loan.customerId) : undefined;
  const branch = loan ? getItem('branches', loan.branchId) : getItem('branches', rm.branchId);
  const targetLat = branch?.lat ?? rm.lat;
  const targetLng = branch?.lng ?? rm.lng;
  // 75% of simulated pings land inside the geofence, 25% drift outside to show failures
  const inside = Math.random() < 0.75;
  const spread = inside ? 0.0012 : 0.006;
  const lat = +(targetLat + (Math.random() - 0.5) * 2 * spread).toFixed(5);
  const lng = +(targetLng + (Math.random() - 0.5) * 2 * spread).toFixed(5);
  const distance = haversineM(lat, lng, targetLat, targetLng);
  const geofence = getParamNumber('VISIT_GEOFENCE_M', 200);
  return createRecord(
    'gps_logs',
    {
      rmId,
      loanId,
      timestamp: new Date().toISOString(),
      lat,
      lng,
      accuracyM: Math.round(6 + Math.random() * 30),
      event,
      locationLabel: customer ? `${customer.businessName}, ${customer.district}` : event === 'Travel' ? 'En route (simulated)' : `${branch?.name ?? 'Base'} Branch`,
      distanceFromTargetM: distance,
      verified: distance <= geofence,
    },
    { silent: true },
  );
}
