import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  commitUserImport,
  getImportBatchDetail,
  inspectUserImport,
  listImports,
  validateUserImport,
} from '../api/endpoints/admin.js';

export function useUserImport() {
  const qc = useQueryClient();

  const historyQuery = useQuery({
    queryKey: ['admin-imports'],
    queryFn: listImports,
  });

  const inspectMutation = useMutation({
    mutationFn: (file) => inspectUserImport(file),
  });

  const validateMutation = useMutation({
    mutationFn: ({ file, mapping, defaultRole }) =>
      validateUserImport(file, { mapping, defaultRole }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-imports'] }),
  });

  const commitMutation = useMutation({
    mutationFn: ({ batchId, payload }) => commitUserImport(batchId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-imports'] });
      qc.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });

  return {
    history: historyQuery.data || [],
    isLoadingHistory: historyQuery.isLoading,
    historyError: historyQuery.error,
    refetchHistory: historyQuery.refetch,
    inspectFile: inspectMutation.mutateAsync,
    validateFile: validateMutation.mutateAsync,
    commitBatch: commitMutation.mutateAsync,
    getBatchDetail: getImportBatchDetail,
    isInspecting: inspectMutation.isPending,
    isValidating: validateMutation.isPending,
    isCommitting: commitMutation.isPending,
  };
}
