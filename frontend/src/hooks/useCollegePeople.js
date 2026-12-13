import { useQuery } from '@tanstack/react-query';
import { getCollegePeople, getCollegePersonDetail } from '../api/endpoints/college.js';

export function useCollegePeople(filters = {}) {
  const query = useQuery({
    queryKey: ['college-people', filters],
    queryFn: () => getCollegePeople(filters),
    placeholderData: (prev) => prev,
  });

  return {
    data: query.data || null,
    college: query.data?.college || null,
    kpis: query.data?.kpis || null,
    counts: query.data?.counts || { students: 0, officers: 0, departments: 0 },
    studentsByDepartment: query.data?.studentsByDepartment || [],
    filtersLookup: query.data?.filters || { departments: [], offices: [], years: [] },
    items: query.data?.items || [],
    total: query.data?.total ?? 0,
    page: query.data?.page ?? 1,
    pageSize: query.data?.pageSize ?? 20,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useCollegePersonDetail(userId) {
  return useQuery({
    queryKey: ['college-person-detail', userId],
    queryFn: () => getCollegePersonDetail(userId),
    enabled: Boolean(userId),
  });
}
