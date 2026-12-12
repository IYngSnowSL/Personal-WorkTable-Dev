export function pageSlice<T>(rows: readonly T[], requested: number, size = 50) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(pages, Math.max(1, requested));
  return { items: rows.slice((page - 1) * size, page * size), page, pages };
}
