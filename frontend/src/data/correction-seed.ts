import type { AlertClosureCase, CorrectionRecord } from '@/domain/correction'

/**
 * 更正期间示例（报告 REPO-0004，对应工作台预警信号 #923）：
 *   阈值上限 50；早班按原读数 60 准备标记预警（alert#923，仍在预警待办），
 *   交班时送来两笔核准记录 —— 采集更正 48（未超限）与同批独立测量 62（超限、现场复核批准）。
 *   两笔读数的受理去向均待值班员决定：接续则原单凭 62 发、48 仅记录为更正；
 *   独立受理则原单按 48 未超限结案，并由新待办为 62 另立预警。
 */
export const SEED_CORRECTION_RECORDS: CorrectionRecord[] = [
  {
    id: 1,
    reportId: 'REPO-0004',
    indicatorName: '舱内温度',
    kind: 'correction',
    reading: 48,
    originalReading: 60,
    upperLimit: 50,
    lowerLimit: 0,
    approved: true,
    disposition: 'pending',
    alertId: 923,
    duplicateOf: null,
    note: '交班更正：早班 60 系测温探头偏移，核校后更正为 48。',
    basisHtml: '',
    createdAt: '2026-12-11T06:40:00.000Z',
  },
  {
    id: 2,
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
    note: '同批第二轮独立测量，现场复核批准 62，可作本次预警的替代依据。',
    basisHtml: '',
    createdAt: '2026-12-11T06:55:00.000Z',
  },
]

export const SEED_ALERT_CASES: Record<number, AlertClosureCase> = {
  923: {
    alertId: 923,
    reportId: 'REPO-0004',
    indicatorName: '舱内温度',
    originalReading: 60,
    upperLimit: 50,
    closure: 'open',
    basisReading: null,
    basisRecordId: null,
    issuedAlertId: null,
    newAlertId: null,
    hasTodo: true,
    recordIds: [1, 2],
    readings: [
      { recordId: 1, kind: 'correction', reading: 48, disposition: 'pending', note: SEED_CORRECTION_RECORDS[0].note },
      { recordId: 2, kind: 'independent', reading: 62, disposition: 'pending', note: SEED_CORRECTION_RECORDS[1].note },
    ],
  },
}

/** 下一条待办预警的种子 id 起点（避开工作台示例告警的 id）。 */
export const NEW_ALERT_ID_SEED = 930
