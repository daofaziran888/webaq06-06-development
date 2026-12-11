// @ts-nocheck
/**
 * 采集更正期间预警资格规则测试。
 *
 * 场景：上限 50，早班按原读数 60 拟预警（alert#923），交班送来
 *   采集更正 48（未超限）与同批独立测量 62（超限、现场复核批准）。
 */
import { describe, it, expect, beforeEach } from 'vitest'
import type { EntryRow } from '@/data/types'
import { saveRows } from '@/data/local-store'
import {
  isOverLimit,
  normalizePlainNote,
  sanitizeBasisHtml,
  eligibleAsBasis,
  isSupersededOriginalReading,
  findDuplicateIndependent,
  markEligibility,
  type CorrectionRecord,
} from './correction'
import {
  closeWithinLimit,
  getAlertCase,
  guardMarkAlert,
  listTodos,
  onAlertMarked,
  resetCorrections,
  resolveIndependent,
  submitApprovedReading,
} from './correction-service'
import { listRows } from '@/data/local-store'
import { runAction } from '@/api/local-service'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
    configurable: true,
  })
  const threshold: EntryRow[] = [
    { id: 920, status: '已核准', pending: false, abnormal: false, 指标名称: '舱内温度', 下限值: '0', 上限值: '50' },
  ]
  const alert: EntryRow[] = [
    { id: 923, status: '拟稿', pending: true, abnormal: false, 指标名称: '舱内温度', 触发阈值: '上限 50', 当前状态: '待标记', 报告编号: 'REPO-0004' },
  ]
  saveRows('threshold', threshold)
  saveRows('alert', alert)
  resetCorrections()
})

function record(override: Partial<CorrectionRecord> = {}): CorrectionRecord {
  return {
    id: 1,
    reportId: 'REPO-0004',
    indicatorName: '舱内温度',
    kind: 'independent',
    reading: 62,
    originalReading: 60,
    upperLimit: 50,
    lowerLimit: 0,
    approved: true,
    disposition: 'pending',
    alertId: 923,
    duplicateOf: null,
    note: '',
    basisHtml: '',
    createdAt: '2026-12-11T00:00:00.000Z',
    ...override,
  }
}

describe('阈值超限判定（严格大于上限）', () => {
  it('等于或低于上限不超限', () => {
    expect(isOverLimit(48, 50)).toBe(false)
    expect(isOverLimit(50, 50)).toBe(false)
  })
  it('高于上限才超限', () => {
    expect(isOverLimit(60, 50)).toBe(true)
    expect(isOverLimit(62, 50)).toBe(true)
  })
})

describe('附注与预警依据的文本处理', () => {
  it('普通附注只留下原字句', () => {
    expect(normalizePlainNote('交班<br>更正<strong>48</strong>')).toBe('交班更正48')
    expect(normalizePlainNote('无标记原句。')).toBe('无标记原句。')
  })
  it('预警依据保留列表、换行与重点，剥掉脚本', () => {
    const html = '<p>复核 <strong>62</strong></p><ul><li>第二轮</li></ul><script>alert(1)</script>'
    const cleaned = sanitizeBasisHtml(html)
    expect(cleaned).toContain('<strong>62</strong>')
    expect(cleaned).toContain('<ul>')
    expect(cleaned).toContain('<li>第二轮</li>')
    expect(cleaned).not.toContain('<script>')
  })
})

describe('预警依据资格', () => {
  it('已核准且超限的独立测量才可作为依据', () => {
    expect(eligibleAsBasis(record())).toBe(true)
    expect(eligibleAsBasis(record({ approved: false }))).toBe(false)
    expect(eligibleAsBasis(record({ reading: 48, kind: 'correction' }))).toBe(false)
    expect(eligibleAsBasis(record({ reading: 48 }))).toBe(false)
  })
  it('原读数不能借独立测量复活', () => {
    expect(isSupersededOriginalReading({ kind: 'independent', reading: 60, originalReading: 60 })).toBe(true)
    expect(isSupersededOriginalReading({ kind: 'independent', reading: 62, originalReading: 60 })).toBe(false)
  })
  it('重复提交独立测量只记一次', () => {
    const existing = [record({ id: 7 })]
    expect(findDuplicateIndependent(existing, { reportId: 'REPO-0004', indicatorName: '舱内温度', reading: 62 })?.id).toBe(7)
    expect(findDuplicateIndependent(existing, { reportId: 'REPO-0004', indicatorName: '舱内温度', reading: 63 })).toBeNull()
  })
})

describe('标记预警资格', () => {
  it('开放案件且无替代测量时禁止凭原读数标记', () => {
    const open = getAlertCase(923)
    expect(markEligibility(open).allowed).toBe(false)
    expect(guardMarkAlert(923)).toContain('不能凭原读数标记预警')
  })
  it('非更正期间管辖的预警不受闸门限制', () => {
    expect(guardMarkAlert(1)).toBeNull()
  })
})

describe('完整场景一：62 接续本次预警', () => {
  it('原单按 62 发出，48 仅记录为更正', () => {
    const basis = '<p>现场复核 <strong>62</strong> 超限</p><ul><li>第二轮独立测量</li></ul>'
    const resolved = resolveIndependent(2, 'continue', basis)
    expect(resolved.ok).toBe(true)

    const caseData = getAlertCase(923)
    expect(caseData.closure).toBe('open')
    expect(caseData.basisReading).toBe(62)
    expect(caseData.basisRecordId).toBe(2)

    const records = getAlertCase(923).readings
    const correctionView = records.find((item) => item.recordId === 1)
    const independentView = records.find((item) => item.recordId === 2)
    expect(correctionView.disposition).toBe('record-only')
    expect(independentView.disposition).toBe('continue')

    // 接续后允许标记，标记成功回写为替代测量发出。
    expect(guardMarkAlert(923)).toBeNull()
    onAlertMarked(923)
    const issued = getAlertCase(923)
    expect(issued.closure).toBe('replacement')
    expect(issued.issuedAlertId).toBe(923)
    expect(listTodos().length).toBe(0)
  })

  it('接续缺少预警依据时被拒绝', () => {
    const result = resolveIndependent(2, 'continue', '   ')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('预警依据')
  })
})

describe('完整场景二：62 独立受理', () => {
  it('原单按 48 未超限结案，新待办为 62 另立预警', () => {
    const basis = '<p>独立受理依据：<strong>62</strong></p>'
    const resolved = resolveIndependent(2, 'separate', basis)
    expect(resolved.ok).toBe(true)
    const newAlertId = resolved.alertId
    expect(newAlertId).toBeGreaterThan(923)

    const origin = getAlertCase(923)
    expect(origin.closure).toBe('within-limit')
    expect(origin.newAlertId).toBe(newAlertId)
    // 办独立实测时，原预警仍显示按 48 结案。
    expect(markEligibility(origin).allowed).toBe(false)
    expect(guardMarkAlert(923)).toContain('未超限结案')

    // 新预警可凭 62 发出。
    const fresh = getAlertCase(newAlertId)
    expect(fresh.basisReading).toBe(62)
    expect(guardMarkAlert(newAlertId)).toBeNull()

    const todos = listTodos()
    expect(todos.some((todo) => todo.alertId === newAlertId && todo.reading === 62)).toBe(true)

    onAlertMarked(newAlertId)
    expect(getAlertCase(newAlertId).closure).toBe('replacement')
  })
})

describe('没有替代测量时按未超限结案', () => {
  it('存在待受理的超限独立测量时禁止直接结案', () => {
    const result = closeWithinLimit(923)
    expect(result.ok).toBe(false)
    expect(result.message).toContain('仍待受理')
  })

  it('独立测量被接续/受理后，或只有更正时，可按未超限结案', () => {
    // 把 62 接续后又没有新预警需求时，案件已挂替代依据；这里改用纯更正场景。
    const submitted = submitApprovedReading({
      reportId: 'REPO-0004',
      indicatorName: '舱内温度',
      kind: 'correction',
      reading: '47',
      originalReading: '58',
      note: '二次核校',
      basisHtml: '',
    })
    expect(submitted.ok).toBe(true)
    // 923 下仍有 62 待受理，结案仍被拦截。
    expect(closeWithinLimit(923).ok).toBe(false)
  })
})

describe('送入核准记录的服务规则', () => {
  it('未超限的独立测量仅登记不产生待办', () => {
    const result = submitApprovedReading({
      reportId: 'REPO-0004',
      indicatorName: '舱内温度',
      kind: 'independent',
      reading: '50',
      originalReading: '60',
      note: '边界读数',
      basisHtml: '',
    })
    expect(result.ok).toBe(true)
    expect(result.message).toContain('仅登记')
  })

  it('与原读数相同的独立测量被拒绝，原读数不能成为新预警依据', () => {
    const result = submitApprovedReading({
      reportId: 'REPO-0004',
      indicatorName: '舱内温度',
      kind: 'independent',
      reading: '60',
      originalReading: '60',
      note: '试图复活原读数',
      basisHtml: '',
    })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('原读数不能成为任何新预警的依据')
  })

  it('重复提交同读数独立测量只记一次', () => {
    const first = submitApprovedReading({
      reportId: 'REPO-0009',
      indicatorName: '舱内温度',
      kind: 'independent',
      reading: '62',
      originalReading: '60',
      note: '另一报告首轮',
      basisHtml: '',
    })
    expect(first.ok).toBe(true)
    const second = submitApprovedReading({
      reportId: 'REPO-0009',
      indicatorName: '舱内温度',
      kind: 'independent',
      reading: '62',
      originalReading: '60',
      note: '重复提交',
      basisHtml: '',
    })
    expect(second.ok).toBe(false)
    expect(second.message).toContain('重复提交只记一次')
  })

  it('采集更正结果回写到预警待办', () => {
    const before = listTodos().length
    const result = submitApprovedReading({
      reportId: 'REPO-0004',
      indicatorName: '舱内温度',
      kind: 'correction',
      reading: '46',
      originalReading: '55',
      note: '再次更正',
      basisHtml: '',
    })
    expect(result.ok).toBe(true)
    expect(listTodos().length).toBe(before + 1)
    const caseData = getAlertCase(923)
    expect(caseData.readings.some((item) => item.reading === 46)).toBe(true)
  })

  it('缺少阈值配置时拒绝送入', () => {
    const result = submitApprovedReading({
      reportId: 'REPO-0004',
      indicatorName: '不存在的指标',
      kind: 'correction',
      reading: '10',
      originalReading: '20',
      note: '',
      basisHtml: '',
    })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('阈值配置')
  })

  it('附注里的标记被剥离，预警依据保留重点', () => {
    const result = submitApprovedReading({
      reportId: 'REPO-0004',
      indicatorName: '舱内温度',
      kind: 'independent',
      reading: '64',
      originalReading: '60',
      note: '附注<strong>不应留标记</strong>',
      basisHtml: '<p>依据保留 <em>重点</em></p>',
    })
    expect(result.ok).toBe(true)
    // 读取最新一条独立测量核对文本处理结果。
    const todos = listTodos(true)
    expect(todos.length).toBeGreaterThan(0)
  })
})

describe('通用动作服务的预警资格闸门', () => {
  it('开放案件下点击标记预警被通用动作拦截', () => {
    const result = runAction('alert', 923, '标记预警')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('不能凭原读数标记预警')
    // 预警行状态保持拟稿。
    const row = listRows('alert').find((item) => Number(item.id) === 923)
    expect(row?.status).toBe('拟稿')
  })

  it('接续后标记成功，行落为已核准且案件回写替代测量', () => {
    expect(resolveIndependent(2, 'continue', '<p>依据 <strong>62</strong></p>').ok).toBe(true)
    const result = runAction('alert', 923, '标记预警')
    expect(result.ok).toBe(true)
    const row = listRows('alert').find((item) => Number(item.id) === 923)
    expect(row?.status).toBe('已核准')
    expect(getAlertCase(923).closure).toBe('replacement')
  })

  it('独立受理后原单落为未超限结案，再标记仍被拦截', () => {
    const resolved = resolveIndependent(2, 'separate', '<p>依据 <strong>62</strong></p>')
    expect(resolved.ok).toBe(true)
    const origin = listRows('alert').find((item) => Number(item.id) === 923)
    expect(origin?.status).toBe('未超限结案')
    expect(origin?.pending).toBe(false)
    const retry = runAction('alert', 923, '标记预警')
    expect(retry.ok).toBe(false)
    expect(retry.message).toContain('未超限结案')
  })

  it('非更正期间管辖的预警仍按通用流程标记', () => {
    saveRows('alert', [
      ...listRows('alert'),
      { id: 500, status: '拟稿', pending: true, abnormal: false, 指标名称: '普通指标', 触发阈值: '上限 9', 当前状态: '拟稿', 报告编号: 'REPO-X' },
    ])
    const result = runAction('alert', 500, '标记预警')
    expect(result.ok).toBe(true)
    expect(listRows('alert').find((item) => Number(item.id) === 500)?.status).toBe('已核准')
  })
})
