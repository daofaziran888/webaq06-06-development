<template>
  <section class="page correction-desk">
    <header class="page-head">
      <div>
        <h2>采集更正与预警资格</h2>
        <p class="page-desc">
          送入采集更正与同批独立测量的核准记录，核对更正读数与替代测量如何结案；
          低于或等于上限的读数不提示超限，原读数在更正生效后不能再作为任何新预警的依据。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn" type="button" @click="resetAll">恢复示例数据</button>
      </div>
    </header>

    <p role="status" class="error-text">{{ message }}</p>

    <!-- 一、送入核准记录 -->
    <form class="panel" @submit.prevent="submit">
      <h3>送入核准记录</h3>
      <div class="form-grid">
        <label>报告编号
          <select v-model="form.reportId" data-testid="form-report">
            <option v-for="row in reports" :key="String(row.id)" :value="String(row['报告编号'])">
              {{ row['报告编号'] }} · {{ row['报告标题'] }}
            </option>
          </select>
        </label>
        <label>指标名称
          <input v-model="form.indicatorName" data-testid="form-indicator" required list="indicator-options" />
          <datalist id="indicator-options">
            <option v-for="name in indicatorNames" :key="name" :value="name" />
          </datalist>
        </label>
        <label>记录类型
          <select v-model="form.kind" data-testid="form-kind">
            <option value="correction">采集更正</option>
            <option value="independent">同批独立测量</option>
          </select>
        </label>
        <label>原读数
          <input v-model="form.originalReading" data-testid="form-original" required inputmode="decimal" />
        </label>
        <label>本次核准读数
          <input v-model="form.reading" data-testid="form-reading" required inputmode="decimal" />
        </label>
        <label class="threshold-hint">适用阈值
          <span v-if="activeThreshold" data-testid="form-threshold">
            下限 {{ activeThreshold.lower }} / 上限 {{ activeThreshold.upper }}
            （{{ readingOver === null ? '待填读数' : readingOver ? '该读数超限' : '该读数未超限' }}）
          </span>
          <span v-else class="error-text" data-testid="form-threshold-missing">该指标暂无阈值配置</span>
        </label>
      </div>
      <label class="full-field">普通附注（只保留原字句，不保留任何标记）
        <textarea v-model="form.note" data-testid="form-note" rows="2" placeholder="例如：交班更正，探头偏移核校"></textarea>
      </label>
      <label class="full-field">
        预警依据（支持列表、换行与重点；普通附注请填上面一栏）
        <textarea v-model="form.basisHtml" data-testid="form-basis" rows="3"
          placeholder="<p>现场复核：<strong>62</strong> 超限</p><ul><li>第二轮独立测量</li></ul>"></textarea>
      </label>
      <button class="btn primary" data-testid="form-submit" type="submit">送入核准记录</button>
    </form>

    <!-- 二、预警待办（更正结果回写） -->
    <section class="panel" aria-label="预警待办">
      <h3>预警待办（更正结果回写）</h3>
      <p v-if="!todos.length" class="empty-state">暂无待办，所有核准记录均已受理。</p>
      <table v-else class="data-table">
        <thead>
          <tr><th>待办</th><th>报告</th><th>指标</th><th>读数</th><th>预警单</th><th>说明</th><th>打开原预警</th></tr>
        </thead>
        <tbody>
          <tr v-for="todo in todos" :key="todo.id" :data-testid="`todo-${todo.id}`">
            <td>#{{ todo.id }}</td>
            <td>{{ todo.reportId }}</td>
            <td>{{ todo.indicatorName }}</td>
            <td>{{ todo.reading }}</td>
            <td>#{{ todo.alertId }}</td>
            <td>{{ todo.reason }}</td>
            <td>
              <RouterLink class="btn" :to="`/correction?alert=${todo.alertId}`" :data-testid="`open-alert-${todo.alertId}`">
                打开原预警
              </RouterLink>
            </td>
          </tr>
        </tbody>
      </table>
    </section>

    <!-- 三、原预警案件：两笔读数的受理去向 -->
    <section class="panel" aria-label="原预警案件">
      <h3>原预警案件与读数受理去向</h3>
      <div class="case-switch">
        <label>选择预警单
          <select v-model="selectedAlertId" data-testid="case-select">
            <option v-for="caseData in cases" :key="caseData.alertId" :value="String(caseData.alertId)">
              预警 #{{ caseData.alertId }} · {{ caseData.indicatorName }} · {{ closureLabel(caseData.closure) }}
            </option>
          </select>
        </label>
      </div>

      <p v-if="!selectedCase" class="empty-state">暂无更正期间管辖的预警案件。</p>
      <article v-else class="case-card" :data-testid="`case-${selectedCase.alertId}`">
        <header class="case-head">
          <div>
            <h4>预警 #{{ selectedCase.alertId }}（{{ selectedCase.reportId }} · {{ selectedCase.indicatorName }}）</h4>
            <p>
              原读数 <strong>{{ selectedCase.originalReading }}</strong> 已被更正；上限
              {{ selectedCase.upperLimit }}，当前结论：
              <strong data-testid="case-closure">{{ closureLabel(selectedCase.closure) }}</strong>
            </p>
            <p v-if="selectedCase.issuedAlertId !== null" data-testid="case-issued">
              已凭替代测量发出预警 #{{ selectedCase.issuedAlertId }}（依据读数 {{ selectedCase.basisReading }}）
            </p>
            <p v-if="selectedCase.newAlertId !== null" data-testid="case-new-alert">
              独立受理另立的新预警：#{{ selectedCase.newAlertId }}
            </p>
          </div>
          <RouterLink class="btn" :to="`/alert`" data-testid="goto-alert">去预警信号页</RouterLink>
        </header>

        <table class="data-table">
          <thead>
            <tr><th>记录</th><th>类型</th><th>读数</th><th>是否超限</th><th>受理去向</th><th>普通附注（原字句）</th></tr>
          </thead>
          <tbody>
            <tr v-for="view in selectedCase.readings" :key="view.recordId" :data-testid="`reading-${view.recordId}`">
              <td>#{{ view.recordId }}</td>
              <td>{{ kindLabel(view.kind) }}</td>
              <td>{{ view.reading }}</td>
              <td>{{ view.reading > selectedCase.upperLimit ? '超限' : '未超限' }}</td>
              <td :data-testid="`disposition-${view.recordId}`">{{ dispositionLabel(view.disposition) }}</td>
              <td class="note-cell">{{ view.note || '—' }}</td>
            </tr>
          </tbody>
        </table>

        <!-- 待受理的超限独立测量：接续 / 独立受理 -->
        <template v-for="record in pendingIndependent" :key="record.id">
          <div class="action-row" :data-testid="`actions-${record.id}`">
            <div class="action-text">
              <strong>独立测量 {{ record.reading }}</strong>（记录 #{{ record.id }}，已核准且超限）：
              可接续本次预警作为替代依据，也可独立受理另立一笔预警。
            </div>
            <div class="action-buttons">
              <button class="btn primary" type="button" @click="openResolve(record.id, 'continue')">
                接续本次预警
              </button>
              <button class="btn" type="button" @click="openResolve(record.id, 'separate')">
                独立受理另立预警
              </button>
            </div>
          </div>
        </template>

        <!-- 待受理的采集更正：可直接按未超限结案（无待受理替代测量时） -->
        <div v-if="canCloseWithinLimit" class="action-row">
          <div class="action-text">
            没有替代测量接续：更正读数未超上限，原预警应按未超限结案，原读数
            {{ selectedCase.originalReading }} 不再作为预警依据。
          </div>
          <button class="btn" type="button" data-testid="close-within-limit" @click="closeCase">
            按未超限结案
          </button>
        </div>
      </article>
    </section>

    <!-- 四、全部核准记录留痕 -->
    <section class="panel" aria-label="核准记录留痕">
      <h3>核准记录留痕</h3>
      <table class="data-table">
        <thead>
          <tr><th>记录</th><th>报告</th><th>类型</th><th>读数</th><th>原读数</th><th>上限</th><th>受理去向</th><th>重复</th></tr>
        </thead>
        <tbody>
          <tr v-for="record in records" :key="record.id">
            <td>#{{ record.id }}</td>
            <td>{{ record.reportId }}</td>
            <td>{{ kindLabel(record.kind) }}</td>
            <td>{{ record.reading }}</td>
            <td>{{ record.originalReading }}</td>
            <td>{{ record.upperLimit }}</td>
            <td>{{ dispositionLabel(record.disposition) }}</td>
            <td>{{ record.duplicateOf ? `重复于 #${record.duplicateOf}` : '—' }}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <!-- 受理依据弹窗 -->
    <div v-if="resolveState.open" class="modal-backdrop" data-testid="resolve-modal">
      <form class="modal" @submit.prevent="confirmResolve">
        <h3>{{ resolveState.mode === 'continue' ? '接续本次预警' : '独立受理另立预警' }}</h3>
        <p>
          {{ resolveState.mode === 'continue'
            ? '原单将凭该替代测量发出预警，采集更正仅记录为更正。'
            : '原单按更正读数未超限结案，并为该替代测量生成新的预警待办。' }}
        </p>
        <label>预警依据（保留列表、换行与重点）
          <textarea v-model="resolveState.basisHtml" data-testid="resolve-basis" rows="4" required></textarea>
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="resolveState.open = false">取消</button>
          <button class="btn primary" data-testid="resolve-confirm" type="submit">确认受理</button>
        </div>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { listRows, resetRows } from '@/data/local-store'
import {
  CLOSURE_LABELS,
  DISPOSITION_LABELS,
  KIND_LABELS,
  isOverLimit,
  parseReading,
  type AlertClosureCase,
  type CorrectionRecord,
  type ReadingDisposition,
  type CorrectionKind,
} from '@/domain/correction'
import {
  closeWithinLimit,
  listAlertCases,
  listCorrectionRecords,
  listTodos,
  resetCorrections,
  resolveIndependent,
  submitApprovedReading,
  type CorrectionTodo,
} from '@/domain/correction-service'

const route = useRoute()
const message = ref('')
const reports = listRows('report')
const indicatorNames = [...new Set(listRows('threshold').map((row) => String(row['指标名称'] ?? '').trim()).filter(Boolean))]

const form = reactive({
  reportId: String(reports.find((row) => row['报告编号'] === 'REPO-0004')?.['报告编号'] ?? reports[0]?.['报告编号'] ?? ''),
  indicatorName: '舱内温度',
  kind: 'correction' as CorrectionKind,
  reading: '',
  originalReading: '',
  note: '',
  basisHtml: '',
})

const records = ref<CorrectionRecord[]>([])
const todos = ref<CorrectionTodo[]>([])
const cases = ref<AlertClosureCase[]>([])
const selectedAlertId = ref(String(Number(route.query.alert) || 923))

const resolveState = reactive<{ open: boolean; recordId: number | null; mode: 'continue' | 'separate'; basisHtml: string }>({
  open: false,
  recordId: null,
  mode: 'continue',
  basisHtml: '',
})

function refresh() {
  records.value = listCorrectionRecords()
  todos.value = listTodos()
  cases.value = listAlertCases()
  if (!cases.value.some((caseData) => String(caseData.alertId) === selectedAlertId.value) && cases.value.length) {
    selectedAlertId.value = String(cases.value[0].alertId)
  }
}
refresh()

const selectedCase = computed<AlertClosureCase | null>(
  () => cases.value.find((caseData) => String(caseData.alertId) === selectedAlertId.value) ?? null,
)

const activeThreshold = computed(() => {
  const row = listRows('threshold').find(
    (item) => String(item['指标名称'] ?? '').trim() === form.indicatorName.trim() && item.status === '已核准',
  ) ?? listRows('threshold').find((item) => String(item['指标名称'] ?? '').trim() === form.indicatorName.trim())
  if (!row) return null
  const upper = parseReading(String(row['上限值'] ?? ''))
  const lower = parseReading(String(row['下限值'] ?? ''))
  if (upper === null || lower === null) return null
  return { upper, lower }
})

const readingOver = computed(() => {
  const value = parseReading(form.reading)
  if (value === null || !activeThreshold.value) return null
  return isOverLimit(value, activeThreshold.value.upper)
})

const pendingIndependent = computed(() => {
  if (!selectedCase.value) return []
  return records.value.filter(
    (record) =>
      selectedCase.value?.recordIds.includes(record.id) &&
      record.kind === 'independent' &&
      record.disposition === 'pending',
  )
})

const canCloseWithinLimit = computed(
  () => selectedCase.value?.closure === 'open' && pendingIndependent.value.length === 0 &&
    records.value.some((record) => selectedCase.value?.recordIds.includes(record.id) && record.disposition === 'pending'),
)

function kindLabel(kind: CorrectionKind): string {
  return KIND_LABELS[kind]
}
function dispositionLabel(disposition: ReadingDisposition): string {
  return DISPOSITION_LABELS[disposition]
}
function closureLabel(closure: AlertClosureCase['closure']): string {
  return CLOSURE_LABELS[closure]
}

function submit() {
  const result = submitApprovedReading({ ...form })
  message.value = result.message
  if (result.ok) {
    form.reading = ''
    form.originalReading = ''
    form.note = ''
    form.basisHtml = ''
    if (result.alertId) selectedAlertId.value = String(result.alertId)
    refresh()
  }
}

function openResolve(recordId: number, mode: 'continue' | 'separate') {
  resolveState.open = true
  resolveState.recordId = recordId
  resolveState.mode = mode
  resolveState.basisHtml = ''
}

function confirmResolve() {
  if (resolveState.recordId === null) return
  const result = resolveIndependent(resolveState.recordId, resolveState.mode, resolveState.basisHtml)
  message.value = result.message
  resolveState.open = false
  if (result.ok && result.alertId) selectedAlertId.value = String(result.alertId)
  refresh()
}

function closeCase() {
  if (!selectedCase.value) return
  const result = closeWithinLimit(selectedCase.value.alertId)
  message.value = result.message
  refresh()
}

function resetAll() {
  resetCorrections()
  resetRows('alert')
  resetRows('indicator')
  resetRows('threshold')
  resetRows('report')
  message.value = '已恢复更正期间示例数据。'
  selectedAlertId.value = '923'
  refresh()
}
</script>

<style scoped>
.correction-desk { display: grid; gap: 1rem; }
.panel { border: 1px solid #c3c8d2; border-radius: 8px; padding: 1rem; background: #fff; display: grid; gap: .8rem; }
.form-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .8rem; }
.form-grid label, .full-field { display: grid; gap: .3rem; font-size: .9rem; }
.full-field textarea, .form-grid input, .form-grid select, .modal textarea { width: 100%; }
.threshold-hint { color: #444; }
.case-switch { display: flex; gap: .6rem; align-items: center; }
.case-card { border: 1px solid #d8dce4; border-radius: 6px; padding: .8rem; display: grid; gap: .8rem; }
.case-head { display: flex; justify-content: space-between; gap: 1rem; align-items: flex-start; }
.action-row { display: flex; justify-content: space-between; gap: 1rem; align-items: center; border-top: 1px dashed #c3c8d2; padding-top: .7rem; }
.action-text { flex: 1; }
.action-buttons { display: flex; gap: .5rem; }
.note-cell { white-space: pre-line; max-width: 22rem; }
.error-text { color: #b42318; min-height: 1.2em; }
.empty-state { color: #667085; }
</style>
