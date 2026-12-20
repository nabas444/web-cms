import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  bulkAdminUserAction,
  changeAdminUserRole,
  changeAdminUserStatus,
  createAdminUser,
  getAdminUserDetail,
  getUserLookups,
  listUsers,
  removeAdminUserAccount,
  restoreAdminUserAccount,
  resendAdminUserInvite,
  resetAdminUserAccess,
  updateAdminUser,
} from '../api/endpoints/admin.js';

export function useUsersAdmin(filters = {}) {
  const qc = useQueryClient();

  const usersQuery = useQuery({
    queryKey: ['admin-users', filters],
    queryFn: () => listUsers(filters),
  });

  const lookupsQuery = useQuery({
    queryKey: ['admin-user-lookups'],
    queryFn: getUserLookups,
    staleTime: 0,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['admin-users'] });
    qc.invalidateQueries({ queryKey: ['admin-user-detail'] });
  };

  const createMutation = useMutation({
    mutationFn: createAdminUser,
    onSuccess: invalidate,
  });

  const updateMutation = useMutation({
    mutationFn: ({ userId, payload }) => updateAdminUser(userId, payload),
    onSuccess: invalidate,
  });

  const roleMutation = useMutation({
    mutationFn: ({ userId, payload }) => changeAdminUserRole(userId, payload),
    onSuccess: invalidate,
  });

  const statusMutation = useMutation({
    mutationFn: ({ userId, payload }) => changeAdminUserStatus(userId, payload),
    onSuccess: invalidate,
  });

  const removeMutation = useMutation({
    mutationFn: ({ userId, payload }) => removeAdminUserAccount(userId, payload),
    onSuccess: invalidate,
  });

  const restoreMutation = useMutation({
    mutationFn: ({ userId, payload }) => restoreAdminUserAccount(userId, payload),
    onSuccess: invalidate,
  });

  const resendInviteMutation = useMutation({
    mutationFn: (userId) => resendAdminUserInvite(userId),
    onSuccess: invalidate,
  });

  const resetAccessMutation = useMutation({
    mutationFn: ({ userId, reason }) => resetAdminUserAccess(userId, reason),
    onSuccess: invalidate,
  });

  const bulkMutation = useMutation({
    mutationFn: bulkAdminUserAction,
    onSuccess: invalidate,
  });

  return {
    data: usersQuery.data,
    items: usersQuery.data?.items || [],
    summary: usersQuery.data?.summary || null,
    lookups: lookupsQuery.data || { colleges: [], campuses: [], departments: [], programs: [], offices: [] },
    refetchLookups: lookupsQuery.refetch,
    isLoading: usersQuery.isLoading,
    error: usersQuery.error,
    refetch: usersQuery.refetch,
    createUser: createMutation.mutateAsync,
    updateUser: updateMutation.mutateAsync,
    changeRole: roleMutation.mutateAsync,
    changeStatus: statusMutation.mutateAsync,
    removeAccount: removeMutation.mutateAsync,
    restoreAccount: restoreMutation.mutateAsync,
    resendInvite: resendInviteMutation.mutateAsync,
    resetAccess: resetAccessMutation.mutateAsync,
    runBulkAction: bulkMutation.mutateAsync,
    isMutating:
      createMutation.isPending ||
      updateMutation.isPending ||
      roleMutation.isPending ||
      statusMutation.isPending ||
      removeMutation.isPending ||
      restoreMutation.isPending ||
      resendInviteMutation.isPending ||
      resetAccessMutation.isPending ||
      bulkMutation.isPending,
  };
}

export function useAdminUserDetail(userId) {
  const query = useQuery({
    queryKey: ['admin-user-detail', userId],
    queryFn: () => getAdminUserDetail(userId),
    enabled: Boolean(userId),
  });

  return {
    user: query.data || null,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
  };
}
