/**
 * 采集更正期间预警资格 — 本地持久化服务。
 *
 * 数据独立于通用工作台条目，落在 localStorage 的 risk-report-desk:corrections；
 * 预警行本身仍写在 alert 模块（saveRows('alert')），工作台与预警待办共用同一份行数据。
 */
import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  buildReadingViews,
  eligibleAsBasis,
  findDuplicateIndependent,
  hasBasisContent,
  isOverLimit,
  isSupersededOriginalReading,
  markEligibility,
  normalizePlainNote,
  parseReading,
  sanitizeBasisHtml,
  type AlertClosureCase,
  type CorrectionRecord,
  type ReadingDisposition,
} from './correction'
import { NEW_ALERT_ID_SEED, SEED_ALERT_CASES, SEED_CORRECTION_RECORDS } from '@/data/correction-seed'

const STORAGE_KEY = 'risk-report-desk:corrections'

export interface CorrectionTodo {
  id: number
  reportId: string
  indicatorName: string
  alertId: number
  recordId: number
  reading: number
  reason: string
  done: boolean
  createdAt: string
}

export interface CorrectionStore {
  records: CorrectionRecord[]
  cases: Record<number, AlertClosureCase>
  todos: CorrectionTodo[]
  nextRecordId: number
  nextTodoId: number
  nextAlertId: number
}

export interface ServiceResult {
  ok: boolean
  message: string
  recordId?: number
  alertId?: number
}

export interface SubmitReadingInput {
  reportId: string
  indicatorName: string
  kind: CorrectionRecord['kind']
  reading: string
  originalReading: string
  note: string
  basisHtml: string
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function seedStore(): CorrectionStore {
  return {
    records: clone(SEED_CORRECTION_RECORDS),
    cases: clone(SEED_ALERT_CASES),
    todos: [
      {
        id: 1,
        reportId: 'REPO-0004',
        indicatorName: '舱内温度',
        alertId: 923,
        recordId: 1,
        reading: 48,
        reason: '采集更正回写：原读数 60 更正为 48，未超上限 50，待核对结案。',
        done: false,
        createdAt: SEED_CORRECTION_RECORDS[0].createdAt,
      },
      {
        id: 2,
        reportId: 'REPO-0004',
        indicatorName: '舱内温度',
        alertId: 923,
        recordId: 2,
        reading: 62,
        reason: '同批独立测量 62 超限且经现场复核批准，待决定接续本次预警或独立受理。',
        done: false,
        createdAt: SEED_CORRECTION_RECORDS[1].createdAt,
      },
    ],
    nextRecordId: 3,
    nextTodoId: 3,
    nextAlertId: NEW_ALERT_ID_SEED,
  }
}

function readStore(): CorrectionStore {
  if (typeof window === 'undefined' || !window.localStorage) return seedStore()
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    const seeded = seedStore()
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded))
    return seeded
  }
  try {
    const parsed = JSON.parse(raw) as CorrectionStore
    if (!Array.isArray(parsed.records) || typeof parsed.cases !== 'object' || !Array.isArray(parsed.todos)) {
      return seedStore()
    }
    return parsed
  } catch {
    return seedStore()
  }
}

function persist(store: CorrectionStore): CorrectionStore {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
  }
  return store
}

export function resetCorrections(): CorrectionStore {
  return persist(seedStore())
}

export function listCorrectionRecords(reportId?: string): CorrectionRecord[] {
  const store = readStore()
  return reportId ? store.records.filter((record) => record.reportId === reportId) : store.records
}

export function listTodos(includeDone = false): CorrectionTodo[] {
  return readStore().todos.filter((todo) => includeDone || !todo.done)
}

export function todosForAlert(alertId: number): CorrectionTodo[] {
  return readStore().todos.filter((todo) => todo.alertId === alertId && !todo.done)
}

export function getAlertCase(alertId: number): AlertClosureCase | null {
  const store = readStore()
  const caseData = store.cases[alertId]
  if (!caseData) return null
  // 读数受理去向始终以记录上的最新受理状态为准。
  return {
    ...caseData,
    readings: buildReadingViews(store.records.filter((record) => caseData.recordIds.includes(record.id))),
  }
}

export function listAlertCases(): AlertClosureCase[] {
  const store = readStore()
  return Object.keys(store.cases).map((id) => getAlertCase(Number(id)) as AlertClosureCase)
}

function findThreshold(indicatorName: string): { lower: number; upper: number } | null {
  const rows = listRows('threshold').filter((row) => String(row['指标名称'] ?? '').trim() === indicatorName)
  const preferred = rows.find((row) => row.status === '已核准') ?? rows[0]
  if (!preferred) return null
  const upper = parseReading(String(preferred['上限值'] ?? ''))
  const lower = parseReading(String(preferred['下限值'] ?? ''))
  if (upper === null || lower === null) return null
  return { lower, upper }
}

function findOpenCase(store: CorrectionStore, reportId: string, indicatorName: string): AlertClosureCase | null {
  return (
    Object.values(store.cases).find(
      (caseData) =>
        caseData.reportId === reportId &&
        caseData.indicatorName === indicatorName &&
        caseData.closure === 'open',
    ) ?? null
  )
}

function appendTodo(store: CorrectionStore, todo: Omit<CorrectionTodo, 'id' | 'done' | 'createdAt'>): CorrectionTodo {
  const item: CorrectionTodo = {
    ...todo,
    id: store.nextTodoId++,
    done: false,
    createdAt: new Date().toISOString(),
  }
  store.todos.push(item)
  return item
}

/**
 * 值班员送入一笔核准记录（采集更正或同批独立测量）。
 * 规则：阈值严格大于上限才超限；原读数不能借独立测量复活；重复独立测量只记一次。
 */
export function submitApprovedReading(input: SubmitReadingInput): ServiceResult {
  const reportId = input.reportId.trim()
  const indicatorName = input.indicatorName.trim()
  if (!reportId || !indicatorName) return { ok: false, message: '报告编号和指标名称必填。' }
  const reading = parseReading(input.reading)
  const originalReading = parseReading(input.originalReading)
  if (reading === null || originalReading === null) {
    return { ok: false, message: '读数与原读数必须是数值。' }
  }
  const threshold = findThreshold(indicatorName)
  if (!threshold) return { ok: false, message: `指标「${indicatorName}」缺少可用的阈值配置，无法核对超限。` }

  const store = readStore()

  if (input.kind === 'independent') {
    if (isSupersededOriginalReading({ kind: 'independent', reading, originalReading })) {
      return {
        ok: false,
        message: `读数 ${reading} 就是已被更正的原读数，原读数不能成为任何新预警的依据。`,
      }
    }
    const duplicate = findDuplicateIndependent(store.records, { reportId, indicatorName, reading })
    if (duplicate) {
      return {
        ok: false,
        message: `该独立测量已登记为记录 #${duplicate.id}（受理去向：${duplicate.disposition}），重复提交只记一次。`,
      }
    }
  }

  const over = isOverLimit(reading, threshold.upper)
  const note = normalizePlainNote(input.note)
  const basisHtml = input.basisHtml.trim() ? sanitizeBasisHtml(input.basisHtml) : ''
  if (input.basisHtml.trim() && !hasBasisContent(input.basisHtml)) {
    return { ok: false, message: '预警依据需要可见正文。' }
  }

  const record: CorrectionRecord = {
    id: store.nextRecordId++,
    reportId,
    indicatorName,
    kind: input.kind,
    reading,
    originalReading,
    upperLimit: threshold.upper,
    lowerLimit: threshold.lower,
    approved: true,
    disposition: 'pending',
    alertId: null,
    duplicateOf: null,
    note,
    basisHtml,
    createdAt: new Date().toISOString(),
  }

  // 独立测量本身未超限：不具备预警依据资格，仅登记一次，不产生待办。
  if (input.kind === 'independent' && !over) {
    record.disposition = 'record-only'
    store.records.push(record)
    persist(store)
    return {
      ok: true,
      message: `独立测量 ${reading} 未超上限 ${threshold.upper}，仅登记为记录，不触发预警待办。`,
      recordId: record.id,
    }
  }

  const caseData = findOpenCase(store, reportId, indicatorName)
  if (caseData) {
    record.alertId = caseData.alertId
    caseData.recordIds.push(record.id)
    caseData.hasTodo = true
  }
  store.records.push(record)

  if (caseData) {
    appendTodo(store, {
      reportId,
      indicatorName,
      alertId: caseData.alertId,
      recordId: record.id,
      reading,
      reason:
        input.kind === 'correction'
          ? `采集更正回写：原读数 ${originalReading} 更正为 ${reading}，${over ? '仍超限' : `未超上限 ${threshold.upper}`}，待核对结案。`
          : `同批独立测量 ${reading} 超限且经现场复核批准，待决定接续本次预警或独立受理。`,
    })
  }

  persist(store)
  return {
    ok: true,
    message:
      input.kind === 'correction'
        ? `采集更正 ${originalReading} → ${reading} 已核准并回写预警待办（${over ? '仍超限' : '未超限'}）。`
        : `同批独立测量 ${reading} 已核准，超限待受理。`,
    recordId: record.id,
    alertId: caseData?.alertId,
  }
}

function requireRecord(store: CorrectionStore, recordId: number): CorrectionRecord | null {
  return store.records.find((record) => record.id === recordId) ?? null
}

function nextAlertRowId(store: CorrectionStore): number {
  const maxExisting = Math.max(0, ...listRows('alert').map((row) => Number(row.id) || 0))
  store.nextAlertId = Math.max(store.nextAlertId, maxExisting + 1)
  return store.nextAlertId++
}

function createAlertRow(store: CorrectionStore, caseData: AlertClosureCase, record: CorrectionRecord): number {
  const id = nextAlertRowId(store)
  const row: EntryRow = {
    id,
    status: '拟稿',
    pending: true,
    abnormal: false,
    指标名称: caseData.indicatorName,
    触发阈值: `上限 ${record.upperLimit}`,
    当前状态: `待标记预警（替代测量 ${record.reading}）`,
    报告编号: caseData.reportId,
    报告标识: caseData.reportId,
    经手分析师: '更正期间待办',
    登记日期: new Date().toISOString().slice(0, 10),
    备注: `独立受理：同批独立测量 ${record.reading} 经现场复核批准，另立预警；原预警 #${caseData.alertId} 按更正读数未超限结案。`,
  }
  saveRows('alert', [...listRows('alert'), row])
  return id
}

function settleGroupRecords(store: CorrectionStore, caseData: AlertClosureCase, independentRecord: CorrectionRecord, mode: ReadingDisposition): void {
  for (const record of store.records) {
    if (!caseData.recordIds.includes(record.id)) continue
    if (record.id === independentRecord.id) {
      record.disposition = mode
      continue
    }
    // 同组的采集更正（如 48）在两种受理路径下都只记录为更正。
    if (record.kind === 'correction') record.disposition = 'record-only'
  }
}

function closeTodosFor(store: CorrectionStore, alertId: number, recordIds: number[]): void {
  for (const todo of store.todos) {
    if (todo.alertId === alertId && recordIds.includes(todo.recordId)) todo.done = true
  }
}

function closeAlertRow(alertId: number, status: string): void {
  const rows = listRows('alert')
  const index = rows.findIndex((row) => Number(row.id) === alertId)
  if (index < 0) return
  rows[index] = { ...rows[index], status, pending: false, abnormal: false }
  saveRows('alert', rows)
}

/**
 * 受理一笔超限的核准独立测量。
 *  - continue：62 接续本次预警，原单随后可凭 62 标记，48 仅记录为更正；
 *  - separate：原单按 48 未超限结案，并生成新预警待办由接班人为 62 发预警。
 */
export function resolveIndependent(
  recordId: number,
  mode: 'continue' | 'separate',
  basisHtml: string,
): ServiceResult {
  const store = readStore()
  const record = requireRecord(store, recordId)
  if (!record) return { ok: false, message: `没有找到记录 #${recordId}。` }
  if (record.kind !== 'independent') return { ok: false, message: '只有同批独立测量需要选择接续或独立受理。' }
  if (!eligibleAsBasis(record)) {
    return { ok: false, message: `记录 #${recordId} 不具备预警依据资格（须已核准且读数超上限）。` }
  }
  if (record.disposition !== 'pending') {
    return { ok: false, message: `记录 #${recordId} 已受理为「${record.disposition}」，不能重复受理。` }
  }
  const caseData = record.alertId !== null ? store.cases[record.alertId] : undefined
  if (!caseData || caseData.closure !== 'open') {
    return { ok: false, message: '关联的原预警已结案，不能再受理该独立测量。' }
  }

  const cleanBasis = basisHtml.trim() ? sanitizeBasisHtml(basisHtml) : record.basisHtml
  if (!cleanBasis || !hasBasisContent(cleanBasis)) {
    return { ok: false, message: '接续或另立预警都要留下可见的预警依据（支持列表、换行与重点）。' }
  }
  record.basisHtml = cleanBasis

  if (mode === 'continue') {
    settleGroupRecords(store, caseData, record, 'continue')
    caseData.basisRecordId = record.id
    caseData.basisReading = record.reading
    caseData.hasTodo = false
    closeTodosFor(store, caseData.alertId, caseData.recordIds)
    persist(store)
    return {
      ok: true,
      message: `独立测量 ${record.reading} 接续本次预警：原预警 #${caseData.alertId} 可凭 ${record.reading} 标记，采集更正仅记录为更正。`,
      alertId: caseData.alertId,
    }
  }

  // separate：原单按更正读数未超限结案，另立一笔新预警待办。
  const newAlertId = createAlertRow(store, caseData, record)
  settleGroupRecords(store, caseData, record, 'separate')
  record.alertId = newAlertId

  caseData.closure = 'within-limit'
  caseData.hasTodo = false
  caseData.newAlertId = newAlertId
  closeAlertRow(caseData.alertId, '未超限结案')
  closeTodosFor(store, caseData.alertId, caseData.recordIds)

  const newCase: AlertClosureCase = {
    alertId: newAlertId,
    reportId: caseData.reportId,
    indicatorName: caseData.indicatorName,
    originalReading: record.originalReading,
    upperLimit: record.upperLimit,
    closure: 'open',
    basisReading: record.reading,
    basisRecordId: record.id,
    issuedAlertId: null,
    newAlertId: null,
    hasTodo: true,
    recordIds: [record.id],
    readings: [],
  }
  store.cases[newAlertId] = newCase
  appendTodo(store, {
    reportId: caseData.reportId,
    indicatorName: caseData.indicatorName,
    alertId: newAlertId,
    recordId: record.id,
    reading: record.reading,
    reason: `独立受理新增待办：原预警 #${caseData.alertId} 已按更正读数未超限结案，请为替代测量 ${record.reading} 发出新预警。`,
  })
  persist(store)
  return {
    ok: true,
    message: `原预警 #${caseData.alertId} 按更正读数未超限结案；新预警 #${newAlertId} 已进入待办，可凭 ${record.reading} 发预警。`,
    alertId: newAlertId,
  }
}

/**
 * 没有替代测量接续时，把原预警按更正读数未超限结案。
 * 若仍有具备依据资格、待受理的独立测量，必须先受理，不能直接结案。
 */
export function closeWithinLimit(alertId: number): ServiceResult {
  const store = readStore()
  const caseData = store.cases[alertId]
  if (!caseData) return { ok: false, message: `预警 #${alertId} 不在更正期间管辖范围。` }
  if (caseData.closure !== 'open') return { ok: false, message: `预警 #${alertId} 已结案。` }

  const pendingBasis = store.records.find(
    (record) =>
      caseData.recordIds.includes(record.id) &&
      record.kind === 'independent' &&
      record.disposition === 'pending' &&
      eligibleAsBasis(record),
  )
  if (pendingBasis) {
    return {
      ok: false,
      message: `独立测量 ${pendingBasis.reading} 仍待受理：请先选择接续本次预警或独立受理，再决定原单如何结案。`,
    }
  }

  for (const record of store.records) {
    if (caseData.recordIds.includes(record.id) && record.disposition === 'pending') {
      record.disposition = 'record-only'
    }
  }
  caseData.closure = 'within-limit'
  caseData.hasTodo = false
  closeTodosFor(store, alertId, caseData.recordIds)
  closeAlertRow(alertId, '未超限结案')
  persist(store)
  return { ok: true, message: `原预警 #${alertId} 按更正读数未超限结案，原读数 ${caseData.originalReading} 不再作为预警依据。` }
}

/** 预警信号页点「标记预警」前的资格闸门：返回拦截原因，放行返回 null。 */
export function guardMarkAlert(alertId: number): string | null {
  const caseData = getAlertCase(alertId)
  if (!caseData) return null
  const eligibility = markEligibility(caseData)
  return eligibility.allowed ? null : eligibility.reason
}

/** 通用动作把预警行置为已核准后，回写更正案件：记录凭哪笔替代测量发出。 */
export function onAlertMarked(alertId: number): void {
  const store = readStore()
  const caseData = store.cases[alertId]
  if (!caseData || caseData.closure === 'replacement') return
  caseData.closure = 'replacement'
  caseData.issuedAlertId = alertId
  caseData.hasTodo = false
  for (const todo of store.todos) {
    if (todo.alertId === alertId) todo.done = true
  }
  persist(store)
}
