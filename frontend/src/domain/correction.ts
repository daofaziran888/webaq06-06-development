/**
 * 采集更正期间的预警资格规则（纯领域逻辑，不接触持久化）。
 *
 * 业务场景：
 *   阈值上限 50；早班按原读数 60 拟了一笔预警，交班时该读数被更正为 48（未超限），
 *   同批另一轮独立测量实测 62 且经现场复核批准。62 可以接续原预警作为替代依据，
 *   也可以独立受理另立一笔预警；原读数 60 在更正生效后不能再成为任何预警的依据。
 */
import { reportContent } from '@/dossier/content'

export type CorrectionKind = 'correction' | 'independent'
export type ReadingDisposition = 'pending' | 'record-only' | 'continue' | 'separate'
export type AlertClosureKind = 'open' | 'within-limit' | 'replacement'

export interface CorrectionRecord {
  id: number
  reportId: string
  indicatorName: string
  kind: CorrectionKind
  /** 本次核准读数，如更正后的 48 或独立测量的 62。 */
  reading: number
  /** 被更正的原读数，如 60。 */
  originalReading: number
  upperLimit: number
  lowerLimit: number
  /** 是否经现场复核批准（核准记录）。 */
  approved: boolean
  disposition: ReadingDisposition
  /** 独立受理时指向新预警；接续时指向原预警。 */
  alertId: number | null
  /** 重复提交命中的首条记录 id，未命中为 null。 */
  duplicateOf: number | null
  /** 普通附注：只保留原字句，不带任何标记。 */
  note: string
  /** 预警依据：保留列表、换行与重点后的 HTML。 */
  basisHtml: string
  createdAt: string
}

export interface AlertReadingView {
  recordId: number
  kind: CorrectionKind
  reading: number
  disposition: ReadingDisposition
  note: string
}

export interface AlertClosureCase {
  alertId: number
  reportId: string
  indicatorName: string
  originalReading: number
  upperLimit: number
  closure: AlertClosureKind
  /** 接续/另立预警所依据的核准读数（如 62），没有则为 null。 */
  basisReading: number | null
  basisRecordId: number | null
  /** 实际发出预警的告警 id。 */
  issuedAlertId: number | null
  /** 独立受理时另立的新预警 id。 */
  newAlertId: number | null
  hasTodo: boolean
  /** 该案下挂接的全部核准记录 id（含采集更正与独立测量）。 */
  recordIds: number[]
  readings: AlertReadingView[]
}

export const DISPOSITION_LABELS: Record<ReadingDisposition, string> = {
  pending: '待受理',
  'record-only': '仅记录为更正',
  continue: '接续本次预警',
  separate: '独立受理另立预警',
}

export const CLOSURE_LABELS: Record<AlertClosureKind, string> = {
  open: '更正期间待处置',
  'within-limit': '按更正读数未超限结案',
  replacement: '凭替代测量发出预警',
}

export const KIND_LABELS: Record<CorrectionKind, string> = {
  correction: '采集更正',
  independent: '同批独立测量',
}

export function parseReading(value: string): number | null {
  if (value.trim() === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

/** 超限判定为严格大于上限：等于或低于上限都不提示超限（48 对上限 50 不超限）。 */
export function isOverLimit(reading: number, upperLimit: number): boolean {
  return reading > upperLimit
}

export function isWithinLimit(reading: number, lowerLimit: number, upperLimit: number): boolean {
  return reading >= lowerLimit && reading <= upperLimit
}

/**
 * 普通附注只留下原字句：剥掉所有标记，文字与换行照原样保留。
 */
export function normalizePlainNote(markup: string): string {
  return markup.replace(/<[^>]*>/g, '')
}

/**
 * 预警依据保留列表、换行和重点：走证据包同一套白名单（P/STRONG/EM/BR/UL/OL/LI/BLOCKQUOTE），
 * 其余标记降级为文字。
 */
export function sanitizeBasisHtml(markup: string): string {
  const holder = document.createElement('div')
  holder.append(reportContent(markup, 'review'))
  return holder.innerHTML
}

export function hasBasisContent(markup: string): boolean {
  return Boolean(reportContent(markup, 'review').textContent?.trim())
}

/**
 * 重复提交独立测量只记一次：同报告、同指标、同读数的已核准独立测量已有一条时，
 * 后续提交视为重复。
 */
export function findDuplicateIndependent(
  records: CorrectionRecord[],
  input: { reportId: string; indicatorName: string; reading: number },
): CorrectionRecord | null {
  return (
    records.find(
      (record) =>
        record.kind === 'independent' &&
        record.approved &&
        record.reportId === input.reportId &&
        record.indicatorName === input.indicatorName &&
        record.reading === input.reading,
    ) ?? null
  )
}

/**
 * 一笔核准读数能否作为预警依据：
 * 只有经现场复核批准的同批独立测量、且读数确实超限时才可作为依据。
 * 采集更正记录（48）与原读数（60）都不可能通过本规则。
 */
export function eligibleAsBasis(record: CorrectionRecord): boolean {
  return (
    record.approved &&
    record.kind === 'independent' &&
    isOverLimit(record.reading, record.upperLimit)
  )
}

/**
 * 原读数不能成为新预警依据：独立测量读数若与被更正的原读数相同，
 * 不允许借「独立测量」名义让原读数复活。
 */
export function isSupersededOriginalReading(record: {
  kind: CorrectionKind
  reading: number
  originalReading: number
}): boolean {
  return record.kind === 'independent' && record.reading === record.originalReading
}

export interface MarkEligibility {
  allowed: boolean
  reason: string
}

/**
 * 从原预警信号点「标记预警」时的资格判定：
 *  - 不属更正期间管辖的预警，沿用通用流程；
 *  - 已挂接核准替代测量（接续或另立的新预警）才允许标记；
 *  - 更正后未超限且没有替代测量接续时，只能按未超限结案，不能凭原读数标记。
 */
export function markEligibility(caseData: AlertClosureCase | null): MarkEligibility {
  if (!caseData) return { allowed: true, reason: '' }
  if (caseData.closure === 'replacement') {
    return {
      allowed: true,
      reason: `凭替代测量 ${caseData.basisReading ?? ''} 接续发出预警`,
    }
  }
  if (caseData.basisRecordId !== null && caseData.basisReading !== null) {
    return { allowed: true, reason: `凭核准独立测量 ${caseData.basisReading} 发出预警` }
  }
  if (caseData.closure === 'within-limit') {
    return {
      allowed: false,
      reason: '原预警已按更正读数未超限结案，不能再标记预警。',
    }
  }
  return {
    allowed: false,
    reason: `原读数 ${caseData.originalReading} 已被更正且更正读数未超上限 ${caseData.upperLimit}，又无接续的替代测量，不能凭原读数标记预警；请先接续替代测量或按未超限结案。`,
  }
}

/** 案件视图：从持久化记录组装两笔读数的受理去向。 */
export function buildReadingViews(records: CorrectionRecord[]): AlertReadingView[] {
  return records.map((record) => ({
    recordId: record.id,
    kind: record.kind,
    reading: record.reading,
    disposition: record.disposition,
    note: record.note,
  }))
}
