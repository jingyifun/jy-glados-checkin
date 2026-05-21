export function alreadyCheckedMessageSql(alias = 'r'): string {
  return `(
    lower(${alias}.message) LIKE '%observation logged%'
    OR lower(${alias}.message) LIKE '%return tomorrow for more points%'
    OR lower(${alias}.message) LIKE '%already%check%'
    OR ${alias}.message LIKE '%今日已%'
    OR ${alias}.message LIKE '%今天已%'
    OR ${alias}.message LIKE '%已经签到%'
  )`;
}

export function checkedTodaySql(alias = 'r'): string {
  return `(${alias}.status = 'success' OR ${alreadyCheckedMessageSql(alias)})`;
}
