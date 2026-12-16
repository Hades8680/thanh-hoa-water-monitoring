import { UserRole } from '@prisma/client';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  title: string;
  role: UserRole;
  utilityId: string | null;
  areaId: string | null;
}
