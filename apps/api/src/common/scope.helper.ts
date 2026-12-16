import { Prisma, UserRole } from '@prisma/client';
import { AuthUser } from './types/auth-user';

export function buildStationScope(user: AuthUser): Prisma.StationWhereInput {
  if (user.role === UserRole.UTILITY && user.utilityId) {
    return { plant: { utilityId: user.utilityId } };
  }
  if (user.role === UserRole.AREA_OFFICER && user.areaId) {
    return { areaId: user.areaId };
  }
  return {};
}

export function buildIncidentScope(user: AuthUser): Prisma.IncidentWhereInput {
  if (user.role === UserRole.UTILITY && user.utilityId) {
    return { utilityId: user.utilityId };
  }
  if (user.role === UserRole.AREA_OFFICER && user.areaId) {
    return { areaId: user.areaId };
  }
  return {};
}

export function buildUtilityScope(user: AuthUser): Prisma.WaterUtilityWhereInput {
  if (user.role === UserRole.UTILITY && user.utilityId) {
    return { id: user.utilityId };
  }
  if (user.role === UserRole.AREA_OFFICER && user.areaId) {
    return {
      OR: [{ areaId: user.areaId }, { plants: { some: { areaId: user.areaId } } }],
    };
  }
  return {};
}

export function buildComplaintScope(user: AuthUser): Prisma.CitizenComplaintWhereInput {
  if (user.role === UserRole.UTILITY && user.utilityId) {
    return { utilityId: user.utilityId };
  }
  if (user.role === UserRole.AREA_OFFICER && user.areaId) {
    return { areaId: user.areaId };
  }
  return {};
}

export function parsePeriodDays(period?: string): number {
  switch (period) {
    case '24h':
      return 1;
    case '7d':
      return 7;
    case 'quarter':
    case '90d':
      return 90;
    case '30d':
    default:
      return 30;
  }
}
