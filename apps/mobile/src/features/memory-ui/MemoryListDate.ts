export function formatMemoryDate(value: string): string {
  // A calendar day has no timezone. Treat only timestamps as local instants.
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "日期未知";
  const year = dayOnly ? date.getUTCFullYear() : date.getFullYear();
  const month = dayOnly ? date.getUTCMonth() : date.getMonth();
  const day = dayOnly ? date.getUTCDate() : date.getDate();
  return `${year}年${month + 1}月${day}日`;
}
