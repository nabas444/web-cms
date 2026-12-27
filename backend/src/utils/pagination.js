export function isExplicitPagination(query = {}) {
  return query?.page !== undefined || query?.pageSize !== undefined;
}

export function parsePagination(query = {}, { defaultPageSize = 20, maxPageSize = 100 } = {}) {
  const rawPage = Number.parseInt(query.page, 10);
  const rawSize = Number.parseInt(query.pageSize, 10);

  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const pageSize =
    Number.isFinite(rawSize) && rawSize >= 1 ? Math.min(rawSize, maxPageSize) : defaultPageSize;
  const offset = (page - 1) * pageSize;

  return { page, pageSize, offset };
}

export function paginatedResult({ page, pageSize, total, items }) {
  return {
    page,
    pageSize,
    total: Number(total),
    items,
  };
}
