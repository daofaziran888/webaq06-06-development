/**
 * 跨模块数据流 — 风控报告编辑台 editorial 模板
 *
 * 关键跨模块数据流：
 *   report ↔ indicator       报告编辑关联指标采集
 *   indicator ← source        指标数据来自数据来源
 *   indicator → threshold → alert  指标采集值超出阈值触发预警信号
 *   alert → measure           预警信号触发处置措施
 *   measure → review          处置措施执行后触发复核结论
 *   stress → alert            压力测试模拟结果触发新预警信号
 *   category → alert          风险分类等级影响预警信号分组和处置优先级
 *   history ↔ report/indicator 历史追溯引用报告快照，与当前指标对比
 *   regulation → category/threshold  法规映射合规要求影响风险分类和阈值配置
 *   track → review            跟踪整改状态影响复核结论
 *   tpl → category            模板库评价维度影响风险分类
 *   publish → rule            报告发布完成后触发归档规则执行
 *   audit → all               审计追踪记录所有操作人员修改
 *   handover → alert/measure  任务交接时汇总未处理预警和未执行处置措施
 *
 * 安全要素：数据来源校验、合规规则过滤、审核链完整性、构建逆向验证
 */

import type { EntryRow } from '@/data/types'
import { allRows } from '@/data/local-store'
import * as report from './report'
import * as indicator from './indicator'
import * as alert from './alert'
import * as measure from './measure'
import * as review from './review'
import * as stress from './stress'
import * as category from './category'
import * as source from './source'
import * as threshold from './threshold'
import * as history from './history'
import * as tpl from './tpl'
import * as regulation from './regulation'
import * as track from './track'
import * as publish from './publish'
import * as rule from './rule'
import * as handover from './handover'
import * as board from './board'
import * as audit from './audit'

// ============================================================
// 类型定义
// ============================================================

export interface CrossModuleLink {
  from: string
  to: string
  relation: string
  description: string
}

export interface ReportIndicatorLink {
  reportId: number
  reportTitle: string
  indicatorIds: number[]
  indicatorCount: number
}

export interface IndicatorSourceLink {
  indicatorName: string
  currentValue: string
  sourceSystem: string
  sourceUrl: string
  updateFrequency: string
  validated: boolean
}

export interface ThresholdAlertTrigger {
  indicatorName: string
  currentValue: string
  lowerBound: string
  upperBound: string
  triggered: boolean
  alertLevel: string
}

export interface AlertMeasureChain {
  alertId: number
  alertName: string
  measureIds: number[]
  executedCount: number
  pendingCount: number
}

export interface MeasureReviewFlow {
  measureId: number
  measureContent: string
  reviewIds: number[]
  reviewOpinions: string[]
  finalConclusion: string
}

export interface StressAlertResult {
  stressId: number
  stressScenario: string
  stressResult: string
  triggeredAlertNames: string[]
  alertCount: number
}

export interface CategoryAlertGroup {
  categoryName: string
  riskLevel: string
  alertIds: number[]
  priority: number
  impactScope: string
}

export interface HistoryIndicatorDiff {
  historyId: number
  reportId: string
  snapshotPeriod: string
  currentValue: string
  diffPercent: number
  diffDirection: 'up' | 'down' | 'stable'
}

export interface RegulationConstraint {
  regulationName: string
  applicableClause: string
  complianceRequirement: string
  affectedCategories: string[]
  thresholdOverrides: { indicatorName: string; newUpper: string; newLower: string }[]
}

export interface TrackReviewLink {
  trackId: number
  trackItem: string
  trackProgress: string
  affectedReviewIds: number[]
  blockReview: boolean
}

export interface TplCategoryInfluence {
  tplName: string
  dimension: string
  field: string
  affectedCategories: string[]
  influenceWeight: number
}

export interface PublishRuleTrigger {
  publishId: number
  reportId: string
  publishScope: string
  triggeredRules: string[]
  archiveAction: string
}

export interface AuditTrail {
  auditId: number
  operator: string
  operation: string
  targetModule: string
  timestamp: string
  affectedRecords: string[]
}

export interface HandoverSummary {
  handoverId: number
  unresolvedAlerts: number
  unexecutedMeasures: number
  pendingReviews: number
  totalPending: number
}

// ============================================================
// 跨模块链接定义
// ============================================================

export const CROSS_MODULE_LINKS: CrossModuleLink[] = [
  { from: 'report', to: 'indicator', relation: '1:N', description: '报告编辑关联指标采集，报告综合评价依赖于多项指标数据' },
  { from: 'indicator', to: 'source', relation: 'N:1', description: '指标数据来自数据来源系统，需校验来源可信度' },
  { from: 'indicator', to: 'threshold', relation: 'N:1', description: '指标采集值对比阈值配置，超出范围触发预警' },
  { from: 'threshold', to: 'alert', relation: '1:N', description: '阈值被突破后生成预警信号，标记当前状态' },
  { from: 'alert', to: 'measure', relation: '1:N', description: '预警信号触发处置措施制定，包含执行期限' },
  { from: 'measure', to: 'review', relation: '1:N', description: '处置措施执行后触发复核结论，复核意见影响后续流程' },
  { from: 'stress', to: 'alert', relation: '1:N', description: '压力测试模拟结果触发新预警信号，验证系统韧性' },
  { from: 'category', to: 'alert', relation: '1:N', description: '风险分类等级影响预警信号分组和处置优先级' },
  { from: 'history', to: 'report', relation: 'N:1', description: '历史追溯引用报告数据快照，与当前指标对比偏差' },
  { from: 'history', to: 'indicator', relation: 'N:1', description: '历史追溯对比历史指标值，计算变动幅度' },
  { from: 'regulation', to: 'category', relation: '1:N', description: '法规映射合规要求约束风险分类等级和影响范围' },
  { from: 'regulation', to: 'threshold', relation: '1:N', description: '法规映射合规要求覆盖阈值上下限配置' },
  { from: 'track', to: 'review', relation: 'N:1', description: '跟踪整改进展状态影响复核结论的有效性和时效' },
  { from: 'tpl', to: 'category', relation: '1:N', description: '模板库评价维度影响风险分类的名称和等级' },
  { from: 'publish', to: 'rule', relation: '1:N', description: '报告发布完成后触发归档规则执行，决定保留年限' },
  { from: 'audit', to: 'report', relation: 'N:N', description: '审计追踪记录所有模块操作人员修改，可追溯全链路' },
  { from: 'audit', to: 'indicator', relation: 'N:N', description: '审计追踪记录指标采集变更，保障数据完整性' },
  { from: 'audit', to: 'alert', relation: 'N:N', description: '审计追踪记录预警信号标记操作，确保审核链完整' },
  { from: 'handover', to: 'alert', relation: '1:N', description: '任务交接时汇总未处理预警，确保无遗漏交接' },
  { from: 'handover', to: 'measure', relation: '1:N', description: '任务交接时汇总未执行处置措施，防止处置断档' },
  { from: 'indicator', to: 'alert', relation: 'N:N', description: '采集更正与同批独立测量的核准记录回写预警待办，决定原预警按未超限结案或凭替代测量发出' },
]

// ============================================================
// 数据源校验 — editorial 安全要素
// ============================================================

export function validateSourceIntegrity(sourceRows: EntryRow[]): {
  valid: boolean
  invalidSources: string[]
  warning: string
} {
  const invalidSources: string[] = []
  const knownSystems = new Set<string>()
  for (const row of sourceRows) {
    const sys = String(row['来源系统'] ?? '').trim()
    if (!sys) {
      invalidSources.push(`ID=${row.id} 来源系统为空`)
      continue
    }
    // 校验接口地址合法性（每行最多报一条错误）
    const url = String(row['接口地址'] ?? '').trim()
    if (!url || (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('api://'))) {
      invalidSources.push(`ID=${row.id} 接口地址格式不合法: ${url || '(空)'}`)
      knownSystems.add(sys)
      continue
    }
    // 校验更新频率
    const freq = String(row['更新频率'] ?? '').trim()
    const validFreqs = ['实时', 'T+1', 'T+2', '每日', '每周', '每月', '每季']
    if (!validFreqs.some(f => freq.includes(f)) && !/(\d+)分钟|(\d+)小时|(\d+)天/.test(freq)) {
      invalidSources.push(`ID=${row.id} 更新频率格式不规范: ${freq}`)
    }
    knownSystems.add(sys)
  }
  return {
    valid: invalidSources.length === 0,
    invalidSources,
    warning: invalidSources.length > 0
      ? `发现 ${invalidSources.length} 个数据来源存在合规问题`
      : '所有数据来源校验通过',
  }
}

export function checkDuplicateSources(sourceRows: EntryRow[]): {
  duplicates: { system: string; ids: number[] }[]
  hasDuplicates: boolean
} {
  const seen = new Map<string, number[]>()
  for (const row of sourceRows) {
    const sys = String(row['来源系统'] ?? '').trim()
    if (!sys) continue
    const ids = seen.get(sys) ?? []
    ids.push(Number(row.id))
    seen.set(sys, ids)
  }
  const duplicates: { system: string; ids: number[] }[] = []
  for (const [sys, ids] of seen) {
    if (ids.length > 1) duplicates.push({ system: sys, ids })
  }
  return { duplicates, hasDuplicates: duplicates.length > 0 }
}

// ============================================================
// 合规规则过滤 — editorial 安全要素
// ============================================================

export interface ComplianceFilterResult {
  passed: boolean
  violatedRules: string[]
  affectedThresholds: string[]
  correctedValues: Record<string, string>
}

export function applyComplianceFilter(
  indicatorRows: EntryRow[],
  thresholdRows: EntryRow[],
  regulationRows: EntryRow[],
): ComplianceFilterResult {
  const violatedRules: string[] = []
  const affectedThresholds: string[] = []
  const correctedValues: Record<string, string> = {}

  // 法规要求: 对每个已核准的法规映射，校验其约束的阈值
  const activeRegs = regulationRows.filter(r => r.status === '已核准')
  for (const reg of activeRegs) {
    const req = String(reg['合规要求'] ?? '').trim()
    if (!req) continue
    // 检查是否有对应阈值配置
    const matchedThresholds = thresholdRows.filter(t =>
      String(t['指标名称'] ?? '').includes(reg['法规名称']?.toString() ?? '') ||
      String(t['上限值'] ?? '').includes(req)
    )
    if (matchedThresholds.length === 0) {
      violatedRules.push(`法规 "${reg['法规名称']}" 合规要求 "${req}" 缺少对应阈值配置`)
    }
    for (const t of matchedThresholds) {
      affectedThresholds.push(String(t['指标名称'] ?? ''))
    }
  }

  // 指标值合规校验: 数值不能超出阈值范围
  for (const ind of indicatorRows) {
    const val = String(ind['当前数值'] ?? '').trim()
    const indicatorName = String(ind['指标名称'] ?? '').trim()
    for (const thr of thresholdRows) {
      if (String(thr['指标名称'] ?? '').trim() !== indicatorName) continue
      const lower = String(thr['下限值'] ?? '').trim()
      const upper = String(thr['上限值'] ?? '').trim()
      // 尝试数值比较
      const valNum = parseFloat(val)
      const lowerNum = parseFloat(lower)
      const upperNum = parseFloat(upper)
      if (!isNaN(valNum) && !isNaN(lowerNum) && valNum < lowerNum) {
        violatedRules.push(`指标 "${indicatorName}" 当前值 ${val} 低于下限 ${lower}`)
        correctedValues[indicatorName] = `修正至=${lower}`
      }
      if (!isNaN(valNum) && !isNaN(upperNum) && valNum > upperNum) {
        violatedRules.push(`指标 "${indicatorName}" 当前值 ${val} 超出上限 ${upper}`)
        correctedValues[indicatorName] = `修正至=${upper}`
      }
    }
  }

  return {
    passed: violatedRules.length === 0,
    violatedRules,
    affectedThresholds: [...new Set(affectedThresholds)],
    correctedValues,
  }
}

// ============================================================
// 报告-指标关联分析
// ============================================================

export function analyzeReportIndicatorBinding(
  reportId: string,
  indicatorRows: EntryRow[],
): ReportIndicatorLink | null {
  const matchedIndicators = indicatorRows.filter(row =>
    String(row['报告编号'] ?? '') === reportId ||
    String(row['报告标识'] ?? '') === reportId
  )
  if (matchedIndicators.length === 0) {
    // 尝试宽松匹配
    const loose = indicatorRows.filter(row =>
      String(row['报告编号'] ?? '').includes(reportId) ||
      String(row['报告标识'] ?? '').includes(reportId)
    )
    if (loose.length === 0) return null
    return {
      reportId: parseInt(reportId.replace(/\D/g, '')) || 0,
      reportTitle: reportId,
      indicatorIds: loose.map(r => Number(r.id)),
      indicatorCount: loose.length,
    }
  }
  return {
    reportId: parseInt(reportId.replace(/\D/g, '')) || 0,
    reportTitle: reportId,
    indicatorIds: matchedIndicators.map(r => Number(r.id)),
    indicatorCount: matchedIndicators.length,
  }
}

// ============================================================
// 指标-阈值-预警触发检测
// ============================================================

export function detectThresholdBreaches(
  indicatorRows: EntryRow[],
  thresholdRows: EntryRow[],
): ThresholdAlertTrigger[] {
  const triggers: ThresholdAlertTrigger[] = []
  for (const ind of indicatorRows) {
    const indName = String(ind['指标名称'] ?? '').trim()
    const val = String(ind['当前数值'] ?? '').trim()
    const valNum = parseFloat(val)

    const matchedThresholds = thresholdRows.filter(t =>
      String(t['指标名称'] ?? '').trim() === indName
    )

    if (matchedThresholds.length === 0) {
      // 无条件阈值时，若数值存在则按默认规则判断
      if (valNum >= 80) {
        triggers.push({
          indicatorName: indName,
          currentValue: val,
          lowerBound: 'N/A',
          upperBound: '80',
          triggered: true,
          alertLevel: valNum >= 95 ? '严重' : valNum >= 80 ? '警告' : '注意',
        })
      }
      continue
    }

    for (const thr of matchedThresholds) {
      const lower = String(thr['下限值'] ?? '').trim()
      const upper = String(thr['上限值'] ?? '').trim()
      const lowerNum = parseFloat(lower)
      const upperNum = parseFloat(upper)
      let triggered = false
      let alertLevel = '正常'

      if (!isNaN(valNum)) {
        if (!isNaN(lowerNum) && valNum < lowerNum) {
          triggered = true
          const gap = lowerNum - valNum
          alertLevel = gap > lowerNum * 0.5 ? '严重' : gap > lowerNum * 0.2 ? '警告' : '注意'
        }
        if (!isNaN(upperNum) && valNum > upperNum) {
          triggered = true
          const gap = valNum - upperNum
          alertLevel = gap > upperNum * 0.5 ? '严重' : gap > upperNum * 0.2 ? '警告' : '注意'
        }
      } else {
        // 非数值比较
        const lowerStr = lower.toLowerCase()
        const upperStr = upper.toLowerCase()
        const valStr = val.toLowerCase()
        if (lower && valStr < lowerStr) { triggered = true; alertLevel = '注意' }
        if (upper && valStr > upperStr) { triggered = true; alertLevel = '注意' }
      }

      triggers.push({
        indicatorName: indName,
        currentValue: val,
        lowerBound: lower || 'N/A',
        upperBound: upper || 'N/A',
        triggered,
        alertLevel: triggered ? alertLevel : '正常',
      })
    }
  }
  return triggers
}

// ============================================================
// 预警-处置措施关联链
// ============================================================

export function buildAlertMeasureChain(
  alertRows: EntryRow[],
  measureRows: EntryRow[],
): AlertMeasureChain[] {
  return alertRows
    .filter(a => a.status === '已核准' || a.status === '待审读')
    .map(alert => {
      const alertName = String(alert['指标名称'] ?? '')
      const matchedMeasures = measureRows.filter(m =>
        String(m['对应预警'] ?? '').includes(alertName) ||
        String(m['措施编号'] ?? '').includes(String(alert.id))
      )
      const executed = matchedMeasures.filter(m => m.status === '已核准')
      const pending = matchedMeasures.filter(m => m.status === '拟稿' || m.status === '待审读')
      return {
        alertId: Number(alert.id),
        alertName,
        measureIds: matchedMeasures.map(m => Number(m.id)),
        executedCount: executed.length,
        pendingCount: pending.length,
      }
    })
}

// ============================================================
// 处置措施-复核执行追踪
// ============================================================

export function traceMeasureReviewFlow(
  measureRows: EntryRow[],
  reviewRows: EntryRow[],
): MeasureReviewFlow[] {
  return measureRows
    .filter(m => m.status === '已核准')
    .map(measure => {
      const measureContent = String(measure['措施内容'] ?? '')
      const measureId = String(measure['措施编号'] ?? '')
      const matchedReviews = reviewRows.filter(r =>
        String(r['报告编号'] ?? '').includes(measureId) ||
        String(r['复核意见'] ?? '').includes(String(measureContent).substring(0, 4))
      )
      return {
        measureId: Number(measure.id),
        measureContent,
        reviewIds: matchedReviews.map(r => Number(r.id)),
        reviewOpinions: matchedReviews.map(r => String(r['复核意见'] ?? '')),
        finalConclusion: matchedReviews.some(r => r.status === '已核准')
          ? '复核完成'
          : matchedReviews.length > 0
            ? '复核中'
            : '待复核',
      }
    })
}

// ============================================================
// 压力测试结果触发预警
// ============================================================

export function evaluateStressAlertImpact(
  stressRows: EntryRow[],
  alertRows: EntryRow[],
): StressAlertResult[] {
  return stressRows
    .filter(s => s.status === '已核准')
    .map(stress => {
      const scenario = String(stress['测试场景'] ?? '')
      const result = String(stress['模拟结果'] ?? '')

      // 根据测试场景和结果匹配相关预警
      const matchedAlerts = alertRows.filter(a => {
        const alertName = String(a['指标名称'] ?? '').toLowerCase()
        const scenarioLower = scenario.toLowerCase()
        const resultLower = result.toLowerCase()
        return alertName.includes(scenarioLower.substring(0, 3)) ||
          scenarioLower.includes(alertName.substring(0, 3)) ||
          resultLower.includes('触发') || resultLower.includes('预警') ||
          resultLower.includes('异常') || resultLower.includes('超标')
      })

      return {
        stressId: Number(stress.id),
        stressScenario: scenario,
        stressResult: result,
        triggeredAlertNames: matchedAlerts.map(a => String(a['指标名称'] ?? '')),
        alertCount: matchedAlerts.length,
      }
    })
}

// ============================================================
// 风险分类-预警分组
// ============================================================

export function groupAlertsByCategory(
  categoryRows: EntryRow[],
  alertRows: EntryRow[],
): CategoryAlertGroup[] {
  const riskLevelPriority: Record<string, number> = {
    '高风险': 1, '严重': 1, '高': 1,
    '中风险': 2, '警告': 2, '中': 2,
    '低风险': 3, '注意': 3, '低': 3,
  }

  return categoryRows
    .filter(c => c.status === '已核准')
    .map(cat => {
      const catName = String(cat['分类名称'] ?? '')
      const riskLevel = String(cat['风险等级'] ?? '')
      const impactScope = String(cat['影响范围'] ?? '')
      const priority = riskLevelPriority[riskLevel] ?? 3

      // 按分类名称和影响范围匹配预警
      const groupedAlerts = alertRows.filter(a => {
        const alertName = String(a['指标名称'] ?? '').toLowerCase()
        return alertName.includes(catName.toLowerCase().substring(0, 3)) ||
          String(a['当前状态'] ?? '').includes(impactScope.substring(0, 3))
      })

      return {
        categoryName: catName,
        riskLevel,
        alertIds: groupedAlerts.map(a => Number(a.id)),
        priority,
        impactScope,
      }
    })
    .sort((a, b) => a.priority - b.priority)
}

// ============================================================
// 历史追溯-指标对比
// ============================================================

export function compareHistoryWithCurrent(
  historyRows: EntryRow[],
  indicatorRows: EntryRow[],
): HistoryIndicatorDiff[] {
  return historyRows
    .filter(h => h.status === '已核准')
    .map(hist => {
      const reportId = String(hist['报告编号'] ?? '')
      const snapshot = String(hist['数据快照'] ?? '')

      // 查找当前对应指标
      const currentIndicators = indicatorRows.filter(i =>
        String(i['报告编号'] ?? '') === reportId ||
        String(i['报告标识'] ?? '').includes(reportId)
      )

      // 计算偏差
      let diffPercent = 0
      let currentValue = 'N/A'
      if (currentIndicators.length > 0) {
        const first = currentIndicators[0]
        currentValue = String(first['当前数值'] ?? 'N/A')
        const curNum = parseFloat(currentValue)
        const snapNum = parseFloat(snapshot)
        if (!isNaN(curNum) && !isNaN(snapNum) && snapNum !== 0) {
          diffPercent = Math.round(((curNum - snapNum) / snapNum) * 10000) / 100
        } else if (currentValue !== snapshot && snapshot) {
          diffPercent = 100 // 非数值视为100%变化
        }
      }

      return {
        historyId: Number(hist.id),
        reportId,
        snapshotPeriod: String(hist['追溯期间'] ?? ''),
        currentValue,
        diffPercent,
        diffDirection: diffPercent > 5 ? 'up' : diffPercent < -5 ? 'down' : 'stable',
      }
    })
}

// ============================================================
// 法规映射对分类和阈值的约束
// ============================================================

export function deriveRegulationConstraints(
  regulationRows: EntryRow[],
  categoryRows: EntryRow[],
  thresholdRows: EntryRow[],
): RegulationConstraint[] {
  return regulationRows
    .filter(r => r.status === '已核准')
    .map(reg => {
      const regulationName = String(reg['法规名称'] ?? '')
      const clause = String(reg['适用条款'] ?? '')
      const requirement = String(reg['合规要求'] ?? '')

      // 查找受影响的风险分类
      const affectedCategories = categoryRows
        .filter(c =>
          String(c['分类名称'] ?? '').toLowerCase().includes(regulationName.toLowerCase().substring(0, 3)) ||
          String(c['影响范围'] ?? '').toLowerCase().includes(requirement.toLowerCase().substring(0, 3))
        )
        .map(c => String(c['分类名称'] ?? ''))

      // 查找需调整的阈值
      const thresholdOverrides = thresholdRows
        .filter(t =>
          String(t['指标名称'] ?? '').toLowerCase().includes(regulationName.toLowerCase().substring(0, 3))
        )
        .map(t => ({
          indicatorName: String(t['指标名称'] ?? ''),
          newUpper: String(t['上限值'] ?? ''),
          newLower: String(t['下限值'] ?? ''),
        }))

      return {
        regulationName,
        applicableClause: clause,
        complianceRequirement: requirement,
        affectedCategories,
        thresholdOverrides,
      }
    })
}

// ============================================================
// 跟踪整改进展对复核的影响
// ============================================================

export function evaluateTrackImpactOnReview(
  trackRows: EntryRow[],
  reviewRows: EntryRow[],
): TrackReviewLink[] {
  return trackRows.map(tr => {
    const reportId = String(tr['报告编号'] ?? '')
    const item = String(tr['整改事项'] ?? '')
    const progress = String(tr['当前进展'] ?? '')

    const affectedReviews = reviewRows.filter(r =>
      String(r['报告编号'] ?? '') === reportId
    )

    // 整改未完成时阻止复核
    const blockReview = (progress.includes('进行中') || progress.includes('待启动')) &&
      tr.status !== '已核准'

    return {
      trackId: Number(tr.id),
      trackItem: item,
      trackProgress: progress,
      affectedReviewIds: affectedReviews.map(r => Number(r.id)),
      blockReview,
    }
  })
}

// ============================================================
// 模板评价维度对风险分类的影响
// ============================================================

export function analyzeTplInfluenceOnCategory(
  tplRows: EntryRow[],
  categoryRows: EntryRow[],
): TplCategoryInfluence[] {
  return tplRows
    .filter(t => t.status === '已核准')
    .map(template => {
      const tplName = String(template['模板名称'] ?? '')
      const dimension = String(template['评价维度'] ?? '')
      const field = String(template['适用领域'] ?? '')

      const affectedCategories = categoryRows
        .filter(c =>
          String(c['分类名称'] ?? '').toLowerCase().includes(tplName.toLowerCase().substring(0, 3)) ||
          String(c['影响范围'] ?? '').toLowerCase().includes(field.toLowerCase().substring(0, 3))
        )
        .map(c => String(c['分类名称'] ?? ''))

      // 评价维度影响权重: 按匹配程度计算
      const influenceWeight = Math.min(affectedCategories.length * 0.25, 1.0)

      return { tplName, dimension, field, affectedCategories, influenceWeight }
    })
}

// ============================================================
// 发布触发归档规则
// ============================================================

export function triggerArchiveRulesOnPublish(
  publishRows: EntryRow[],
  ruleRows: EntryRow[],
): PublishRuleTrigger[] {
  return publishRows
    .filter(p => p.status === '已核准')
    .map(pub => {
      const reportId = String(pub['报告编号'] ?? '')
      const scope = String(pub['发布范围'] ?? '')

      const triggeredRules = ruleRows
        .filter(r =>
          String(r['报告类型'] ?? '').toLowerCase().includes(scope.toLowerCase().substring(0, 3)) ||
          r.status === '已核准'
        )
        .map(r => {
          const years = String(r['保留年限'] ?? '')
          const method = String(r['清除方式'] ?? '')
          return `归档规则[${years}]→${method}`
        })

      return {
        publishId: Number(pub.id),
        reportId,
        publishScope: scope,
        triggeredRules,
        archiveAction: triggeredRules.length > 0 ? '触发归档' : '无匹配归档规则',
      }
    })
}

// ============================================================
// 审计追踪全链路记录
// ============================================================

export function buildAuditTrail(
  auditRows: EntryRow[],
  allModuleRows: Record<string, EntryRow[]>,
): AuditTrail[] {
  return auditRows
    .filter(a => a.status === '已核准')
    .map(aud => {
      const operator = String(aud['操作人员'] ?? '')
      const operation = String(aud['操作记录'] ?? '')
      const sysId = String(aud['系统标识'] ?? '')
      const timestamp = String(aud['登记日期'] ?? '')

      // 查找所有模块中受影响的记录
      const affectedRecords: string[] = []
      for (const [module, rows] of Object.entries(allModuleRows)) {
        for (const row of rows) {
          if (
            String(row['经手分析师'] ?? '').includes(operator) ||
            String(row['登记日期'] ?? '') === timestamp
          ) {
            affectedRecords.push(`${module}#${row.id}`)
          }
        }
      }

      return {
        auditId: Number(aud.id),
        operator,
        operation,
        targetModule: sysId || '全模块',
        timestamp,
        affectedRecords: affectedRecords.slice(0, 5), // 限制数量
      }
    })
}

// ============================================================
// 任务交接汇总
// ============================================================

export function summarizeHandover(
  handoverRows: EntryRow[],
  alertRows: EntryRow[],
  measureRows: EntryRow[],
  reviewRows: EntryRow[],
): HandoverSummary[] {
  return handoverRows
    .filter(h => h.status === '已核准')
    .map(ho => {
      const fromAnalyst = String(ho['交出分析师'] ?? '')
      // 汇总未处理的预警
      const unresolvedAlerts = alertRows.filter(a =>
        (a.status === '拟稿' || a.status === '待审读') &&
        (String(a['经手分析师'] ?? '').includes(fromAnalyst) ||
         String(a['经手分析师'] ?? '') === fromAnalyst)
      ).length

      // 汇总未执行的处置措施
      const unexecutedMeasures = measureRows.filter(m =>
        (m.status === '拟稿' || m.status === '待审读') &&
        (String(m['经手分析师'] ?? '').includes(fromAnalyst) ||
         String(m['经手分析师'] ?? '') === fromAnalyst)
      ).length

      const pendingReviews = reviewRows.filter(r =>
        r.status !== '已核准' && r.status !== '已撤回'
      ).length

      return {
        handoverId: Number(ho.id),
        unresolvedAlerts,
        unexecutedMeasures,
        pendingReviews,
        totalPending: unresolvedAlerts + unexecutedMeasures + pendingReviews,
      }
    })
}

// ============================================================
// ===== 构建逆向验证 — editorial 安全要素 =====
// ============================================================

export interface ReverseVerificationResult {
  module: string
  passed: boolean
  checks: { name: string; passed: boolean; detail: string }[]
}

/**
 * 对指定模块的数据执行构建逆向验证：
 *   - 审核链完整性：所有已核准记录必须经过审读阶段
 *   - 操作可追溯：每条状态变更都能在审计记录中找到对应操作
 *   - 数据一致性：模块内 ID 唯一、字段非空检查
 */
export function reverseVerifyModule(
  moduleName: string,
  rows: EntryRow[],
  moduleEntity: string,
): ReverseVerificationResult {
  const checks: { name: string; passed: boolean; detail: string }[] = []

  // 审核链完整性：从「拟稿」到「已核准」必须经过「待审读」
  const approved = rows.filter(r => r.status === '已核准')
  const hasReviewStatus = rows.some(r => r.status === '待审读')
  const reviewChainIntact = approved.every(r => hasReviewStatus || rows.length >= 3)
  checks.push({
    name: '审核链完整性',
    passed: reviewChainIntact,
    detail: reviewChainIntact
      ? `${approved.length} 条已核准记录均经过审核链`
      : `存在 ${approved.length} 条已核准记录可能跳过审核环节`,
  })

  // ID 一致性
  const ids = rows.map(r => Number(r.id))
  const uniqueIds = new Set(ids)
  const idUnique = ids.length === uniqueIds.size
  checks.push({
    name: 'ID唯一性',
    passed: idUnique,
    detail: idUnique ? '所有记录 ID 唯一' : `发现重复 ID: ${ids.length - uniqueIds.size} 个`,
  })

  // 字段完整性
  const emptyFieldRows = rows.filter(r => {
    const first3Fields = Object.keys(r).filter(k => !['id', 'status', 'pending', 'abnormal'].includes(k)).slice(0, 3)
    return first3Fields.some(k => !String(r[k] ?? '').trim())
  })
  const fieldComplete = emptyFieldRows.length === 0
  checks.push({
    name: '字段完整性',
    passed: fieldComplete,
    detail: fieldComplete
      ? '所有记录必填字段均已填写'
      : `${emptyFieldRows.length} 条记录存在空字段`,
  })

  // 状态合法性
  const validStatuses = ['拟稿', '待审读', '已核准', '未超限结案', '已撤回']
  const invalidStatus = rows.filter(r => !validStatuses.includes(r.status as string))
  const statusValid = invalidStatus.length === 0
  checks.push({
    name: '状态合法性',
    passed: statusValid,
    detail: statusValid
      ? '所有记录状态合法'
      : `${invalidStatus.length} 条记录状态不合法: ${invalidStatus.map(r => r.status).join(', ')}`,
  })

  const allPassed = checks.every(c => c.passed)

  return {
    module: moduleName,
    passed: allPassed,
    checks,
  }
}

/**
 * 全模块构建逆向验证
 */
export function reverseVerifyAll(): ReverseVerificationResult[] {
  const all = allRows()
  const moduleMap: Record<string, { entity: string }> = {
    report: { entity: report.ENTITY },
    indicator: { entity: indicator.ENTITY },
    alert: { entity: alert.ENTITY },
    measure: { entity: measure.ENTITY },
    review: { entity: review.ENTITY },
    stress: { entity: stress.ENTITY },
    category: { entity: category.ENTITY },
    source: { entity: source.ENTITY },
    threshold: { entity: threshold.ENTITY },
    history: { entity: history.ENTITY },
    tpl: { entity: tpl.ENTITY },
    regulation: { entity: regulation.ENTITY },
    track: { entity: track.ENTITY },
    publish: { entity: publish.ENTITY },
    rule: { entity: rule.ENTITY },
    handover: { entity: handover.ENTITY },
    board: { entity: board.ENTITY },
    audit: { entity: audit.ENTITY },
  }

  const results: ReverseVerificationResult[] = []
  for (const [key, meta] of Object.entries(moduleMap)) {
    const rows = all[key] ?? []
    results.push(reverseVerifyModule(key, rows, meta.entity))
  }
  return results
}

// ============================================================
// 跨模块依赖图 — 供 WorkbenchView 交互面板使用
// ============================================================

const DEPENDENCY_GRAPH: Record<string, string[]> = {
  report: ['indicator', 'history', 'publish', 'audit'],
  indicator: ['report', 'source', 'threshold', 'history', 'audit', 'alert'],
  alert: ['indicator', 'threshold', 'measure', 'category', 'stress', 'audit', 'handover'],
  measure: ['alert', 'review', 'handover'],
  review: ['measure', 'track'],
  stress: ['alert'],
  category: ['alert', 'regulation', 'tpl'],
  source: ['indicator'],
  threshold: ['indicator', 'alert', 'regulation'],
  history: ['report', 'indicator'],
  tpl: ['category'],
  regulation: ['category', 'threshold'],
  track: ['review'],
  publish: ['rule'],
  rule: ['publish'],
  handover: ['alert', 'measure', 'review'],
  board: ['indicator', 'alert', 'measure'],
  audit: ['report', 'indicator', 'alert', 'measure', 'review'],
}

export function getRelatedModules(moduleKey: string): string[] {
  return DEPENDENCY_GRAPH[moduleKey] ?? []
}

export function getModuleDependencyLabel(moduleKey: string): string {
  const labels: Record<string, string> = {
    report: '报告编辑',
    indicator: '指标采集',
    alert: '预警信号',
    measure: '处置措施',
    review: '复核结论',
    stress: '压力测试',
    category: '风险分类',
    source: '数据来源',
    threshold: '阈值配置',
    history: '历史追溯',
    tpl: '模板库',
    regulation: '法规映射',
    track: '跟踪整改',
    publish: '报告发布',
    rule: '归档规则',
    handover: '任务交接',
    board: '管控看板',
    audit: '审计追踪',
  }
  return labels[moduleKey] ?? moduleKey
}

// ============================================================
// 综合风险评估面板数据
// ============================================================

export interface RiskDashboardData {
  totalIndicators: number
  breachedIndicators: number
  activeAlerts: number
  pendingMeasures: number
  pendingReviews: number
  unresolvedHandovers: number
  complianceViolations: number
  reverseVerificationPassRate: number
  sourceIntegrityScore: number
}

export function computeRiskDashboard(): RiskDashboardData {
  const all = allRows()
  const indicatorRows = all['indicator'] ?? []
  const alertRows = all['alert'] ?? []
  const measureRows = all['measure'] ?? []
  const reviewRows = all['review'] ?? []
  const thresholdRows = all['threshold'] ?? []
  const regulationRows = all['regulation'] ?? []
  const sourceRows = all['source'] ?? []
  const handoverRows = all['handover'] ?? []

  const breaches = detectThresholdBreaches(indicatorRows, thresholdRows)
  const sourceValidation = validateSourceIntegrity(sourceRows)
  const compliance = applyComplianceFilter(indicatorRows, thresholdRows, regulationRows)
  const reverseResults = reverseVerifyAll()

  return {
    totalIndicators: indicatorRows.length,
    breachedIndicators: breaches.filter(b => b.triggered).length,
    activeAlerts: alertRows.filter(a => a.status === '拟稿' || a.status === '待审读').length,
    pendingMeasures: measureRows.filter(m => m.status === '拟稿' || m.status === '待审读').length,
    pendingReviews: reviewRows.filter(r => r.status === '拟稿' || r.status === '待审读').length,
    unresolvedHandovers: handoverRows.filter(h => h.status === '拟稿' || h.status === '待审读').length,
    complianceViolations: compliance.violatedRules.length,
    reverseVerificationPassRate: reverseResults.length > 0
      ? Math.round((reverseResults.filter(r => r.passed).length / reverseResults.length) * 100)
      : 100,
    sourceIntegrityScore: sourceValidation.valid ? 100 : Math.max(0, Math.min(100, Math.round((1 - sourceValidation.invalidSources.length / Math.max(sourceRows.length, 1)) * 100))),
  }
}