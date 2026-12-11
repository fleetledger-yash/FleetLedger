import { useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { NavPageId } from '../types/models';
import {
  PermissionAction,
  PermissionModule,
  RecordAccessScope,
  canAccessPage,
  canAccessRecord,
  canAccessSite,
  hasPermission,
  normalizeUserRole,
} from './permissions';

export function usePermissions() {
  const { userProfile } = useAuth();
  const normalizedRole = normalizeUserRole(userProfile?.role);

  const can = useCallback(
    (module: PermissionModule, action: PermissionAction) =>
      hasPermission(userProfile, module, action),
    [userProfile]
  );

  const canVisitPage = useCallback(
    (pageId: NavPageId) => canAccessPage(userProfile, pageId),
    [userProfile]
  );

  const canSite = useCallback(
    (siteIdOrName: string | undefined | null) => canAccessSite(userProfile, siteIdOrName),
    [userProfile]
  );

  const canRecord = useCallback(
    (module: PermissionModule, action: PermissionAction, scope: RecordAccessScope) =>
      canAccessRecord(userProfile, module, action, scope),
    [userProfile]
  );

  const filterByScope = useCallback(
    <T,>(module: PermissionModule, records: T[], getScope: (item: T) => RecordAccessScope): T[] => {
      if (!userProfile || !userProfile.active) return [];
      return records.filter((item) => canAccessRecord(userProfile, module, 'read', getScope(item)));
    },
    [userProfile]
  );

  return {
    userProfile,
    role: normalizedRole,
    isSuperAdmin: normalizedRole === 'Super Admin',
    can,
    canVisitPage,
    canSite,
    canRecord,
    filterByScope,
  };
}
