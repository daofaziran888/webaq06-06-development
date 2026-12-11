import type { EntryRow } from '@/data/types'

export const MODULE = 'alert'
export const ENTITY = '预警信号'
export const NAME = '预警信号'
export const OPERATION_TERM = "标记预警"
export const FIELDS = ["指标名称", "触发阈值", "当前状态", "报告编号", "报告标识", "经手分析师", "登记日期", "备注"]
export const REQUIRED_FIELDS = ["指标名称", "触发阈值", "当前状态"]
export const STATUS_ORDER = ["拟稿", "待审读", "已核准", "未超限结案", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"标记预警": "已核准", "送交审读": "待审读", "申请撤回": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
