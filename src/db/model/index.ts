import db from '@db/config/database'

export type SqlValue = string | number | boolean | null

export interface RecordData {
  [key: string]: SqlValue
}

export type QueryCondition = Record<string, SqlValue>

export type OrderDirection = 'ASC' | 'DESC'

export interface FindOptions {
  orderBy?: string | Record<string, OrderDirection>
  limit?: number
  offset?: number
  columns?: string[]
}

export interface PaginateResult<T> {
  data: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

const IDENTIFIER_REGEX = /^[A-Za-z_][A-Za-z0-9_]*$/

const LEGACY_TABLES: string[] = []

const quote = (identifier: string): string => {
  if (!IDENTIFIER_REGEX.test(identifier)) {
    throw new Error(`Invalid identifier: ${identifier}`)
  }
  return `"${identifier}"`
}

const normalizeValue = (value: SqlValue): string | number | null => {
  if (typeof value === 'boolean') return value ? 1 : 0
  return value
}

const buildWhere = (
  query: QueryCondition = {}
): { clause: string; params: (string | number)[] } => {
  const entries = Object.entries(query)
  if (entries.length === 0) return { clause: '', params: [] }

  const params: (string | number)[] = []
  const conditions = entries.map(([key, value]) => {
    if (value === null) return `${quote(key)} IS NULL`
    params.push(normalizeValue(value) as string | number)
    return `${quote(key)} = ?`
  })

  return { clause: ` WHERE ${conditions.join(' AND ')}`, params }
}

const buildSet = (data: RecordData): { clause: string; params: (string | number | null)[] } => {
  const entries = Object.entries(data)
  if (entries.length === 0) {
    throw new Error('Update data must not be empty')
  }

  return {
    clause: entries.map(([key]) => `${quote(key)} = ?`).join(', '),
    params: entries.map(([, value]) => normalizeValue(value))
  }
}

const buildOptions = (options: FindOptions = {}): string => {
  let sql = ''

  if (options.orderBy) {
    const order =
      typeof options.orderBy === 'string'
        ? quote(options.orderBy)
        : Object.entries(options.orderBy)
            .map(([key, direction]) => `${quote(key)} ${direction === 'DESC' ? 'DESC' : 'ASC'}`)
            .join(', ')
    if (order) sql += ` ORDER BY ${order}`
  }

  if (options.limit !== undefined) {
    sql += ` LIMIT ${Math.max(0, Math.floor(options.limit))}`
    if (options.offset !== undefined) {
      sql += ` OFFSET ${Math.max(0, Math.floor(options.offset))}`
    }
  } else if (options.offset !== undefined) {
    sql += ` LIMIT -1 OFFSET ${Math.max(0, Math.floor(options.offset))}`
  }

  return sql
}

const buildColumns = (columns?: string[]): string =>
  columns && columns.length ? columns.map(quote).join(', ') : '*'

class Model<T extends object = RecordData> {
  readonly tableName: string
  readonly primaryKey: string

  constructor(tableName: string, schema: string, primaryKey = 'id') {
    this.tableName = quote(tableName)
    this.primaryKey = primaryKey
    db.prepare(`CREATE TABLE IF NOT EXISTS ${this.tableName} (${schema})`).run()
  }

  findOne(query: QueryCondition = {}, options: FindOptions = {}): T | undefined {
    const { clause, params } = buildWhere(query)
    const sql = `SELECT ${buildColumns(options.columns)} FROM ${this.tableName}${clause}${buildOptions({ ...options, limit: 1 })}`
    return db.prepare(sql).get(...params) as T | undefined
  }

  findAll(query: QueryCondition = {}, options: FindOptions = {}): T[] {
    const { clause, params } = buildWhere(query)
    const sql = `SELECT ${buildColumns(options.columns)} FROM ${this.tableName}${clause}${buildOptions(options)}`
    return db.prepare(sql).all(...params) as T[]
  }

  findById(id: number | string): T | undefined {
    return this.findOne({ [this.primaryKey]: id })
  }

  findByIds(ids: (number | string)[]): T[] {
    if (!ids.length) return []
    const placeholders = ids.map(() => '?').join(', ')
    const sql = `SELECT * FROM ${this.tableName} WHERE ${quote(this.primaryKey)} IN (${placeholders})`
    return db.prepare(sql).all(...ids) as T[]
  }

  paginate(
    query: QueryCondition = {},
    page = 1,
    pageSize = 20,
    options: Omit<FindOptions, 'limit' | 'offset'> = {}
  ): PaginateResult<T> {
    const safePage = Math.max(1, Math.floor(page))
    const safePageSize = Math.max(1, Math.floor(pageSize))
    const total = this.count(query)
    const data = this.findAll(query, {
      ...options,
      limit: safePageSize,
      offset: (safePage - 1) * safePageSize
    })

    return {
      data,
      total,
      page: safePage,
      pageSize: safePageSize,
      totalPages: Math.ceil(total / safePageSize)
    }
  }

  count(query: QueryCondition = {}): number {
    const { clause, params } = buildWhere(query)
    const row = db
      .prepare(`SELECT COUNT(*) AS total FROM ${this.tableName}${clause}`)
      .get(...params) as {
      total: number
    }
    return row.total
  }

  exists(query: QueryCondition = {}): boolean {
    const { clause, params } = buildWhere(query)
    return !!db.prepare(`SELECT 1 FROM ${this.tableName}${clause} LIMIT 1`).get(...params)
  }

  create(data: RecordData): T {
    const keys = Object.keys(data)
    if (!keys.length) {
      return db.prepare(`INSERT INTO ${this.tableName} DEFAULT VALUES RETURNING *`).get() as T
    }

    const columns = keys.map(quote).join(', ')
    const placeholders = keys.map(() => '?').join(', ')
    const values = Object.values(data).map(normalizeValue)

    return db
      .prepare(`INSERT INTO ${this.tableName} (${columns}) VALUES (${placeholders}) RETURNING *`)
      .get(...values) as T
  }

  insertMany(records: RecordData[]): number {
    if (!records.length) return 0

    const keys = Object.keys(records[0])
    const columns = keys.map(quote).join(', ')
    const placeholders = keys.map(() => '?').join(', ')
    const stmt = db.prepare(`INSERT INTO ${this.tableName} (${columns}) VALUES (${placeholders})`)

    return db.transaction((rows: RecordData[]) => {
      let changes = 0
      for (const row of rows) {
        changes += stmt.run(...keys.map((key) => normalizeValue(row[key] ?? null))).changes
      }
      return changes
    })(records)
  }

  upsert(data: RecordData, conflictKeys: string[] = [this.primaryKey]): T {
    const keys = Object.keys(data)
    if (!keys.length) throw new Error('Upsert data must not be empty')

    const columns = keys.map(quote).join(', ')
    const placeholders = keys.map(() => '?').join(', ')
    const updateKeys = keys.filter((key) => !conflictKeys.includes(key))
    const conflict = conflictKeys.map(quote).join(', ')
    const action = updateKeys.length
      ? `DO UPDATE SET ${updateKeys.map((key) => `${quote(key)} = excluded.${quote(key)}`).join(', ')}`
      : 'DO NOTHING'

    const sql = `INSERT INTO ${this.tableName} (${columns}) VALUES (${placeholders}) ON CONFLICT (${conflict}) ${action} RETURNING *`
    const values = Object.values(data).map(normalizeValue)
    const result = db.prepare(sql).get(...values) as T | undefined

    if (result) return result

    const where: QueryCondition = {}
    conflictKeys.forEach((key) => (where[key] = data[key] ?? null))
    return this.findOne(where) as T
  }

  update(query: QueryCondition, data: RecordData): T | undefined {
    const target = this.findOne(query, { columns: ['rowid'] }) as { rowid: number } | undefined
    if (!target) return undefined

    const set = buildSet(data)
    return db
      .prepare(`UPDATE ${this.tableName} SET ${set.clause} WHERE rowid = ? RETURNING *`)
      .get(...set.params, target.rowid) as T | undefined
  }

  updateById(id: number | string, data: RecordData): T | undefined {
    const set = buildSet(data)
    return db
      .prepare(
        `UPDATE ${this.tableName} SET ${set.clause} WHERE ${quote(this.primaryKey)} = ? RETURNING *`
      )
      .get(...set.params, id) as T | undefined
  }

  updateMany(query: QueryCondition, data: RecordData): T[] {
    const set = buildSet(data)
    const where = buildWhere(query)
    const stmt = db.prepare(`UPDATE ${this.tableName} SET ${set.clause}${where.clause} RETURNING *`)

    return db.transaction(() => stmt.all(...set.params, ...where.params) as T[])()
  }

  delete(query: QueryCondition): number {
    if (!Object.keys(query).length) {
      throw new Error('Delete query must not be empty')
    }

    const where = buildWhere(query)
    const sql = `DELETE FROM ${this.tableName} WHERE rowid = (SELECT rowid FROM ${this.tableName}${where.clause} LIMIT 1)`
    return db.prepare(sql).run(...where.params).changes
  }

  deleteById(id: number | string): number {
    return db.prepare(`DELETE FROM ${this.tableName} WHERE ${quote(this.primaryKey)} = ?`).run(id)
      .changes
  }

  deleteMany(query: QueryCondition): number {
    if (!Object.keys(query).length) {
      throw new Error('Delete query must not be empty, use truncate() to delete all records')
    }

    const where = buildWhere(query)
    return db.transaction(
      () => db.prepare(`DELETE FROM ${this.tableName}${where.clause}`).run(...where.params).changes
    )()
  }

  truncate(): number {
    return db.prepare(`DELETE FROM ${this.tableName}`).run().changes
  }

  transaction<R>(fn: () => R): R {
    return db.transaction(fn)()
  }

  raw<R = T>(sql: string, params: SqlValue[] = []): R[] {
    return db.prepare(sql).all(...params.map(normalizeValue)) as R[]
  }
}

export const dropTable = (tableName: string): void => {
  db.prepare(`DROP TABLE IF EXISTS ${quote(tableName)}`).run()
}

export const dropLegacyTables = (tables: string[] = LEGACY_TABLES): void => {
  if (!tables.length) return
  db.transaction(() => tables.forEach(dropTable))()
}

export default Model
