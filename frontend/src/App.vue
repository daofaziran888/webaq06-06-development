<template>
  <div class="app-shell">
    <aside class="app-side">
      <h1 class="app-title">风控报告编辑台</h1>
      <nav class="nav-list">
        <RouterLink v-for="item in navItems" :key="item.path" :to="item.path" class="nav-item">
          {{ item.label }}
        </RouterLink>
      </nav>
    </aside>
    <main class="app-main">
      <header class="app-head">
        <span class="head-desc">编辑风控评估报告，标注风险指标阈值、处置措施与复核结论，生成风控台账。</span>
      </header>
      <RouterView :key="$route.path" />
    </main>
  </div>
</template>

<script setup lang="ts">
const navItems = [{ label: "运营概览", path: "/" }, { label: "报告证据包", path: "/dossier" }, { label: "采集更正", path: "/correction" }, { label: "报告编辑", path: "/report" }, { label: "指标采集", path: "/indicator" }, { label: "预警信号", path: "/alert" }, { label: "处置措施", path: "/measure" }, { label: "复核结论", path: "/review" }, { label: "压力测试", path: "/stress" }, { label: "风险分类", path: "/category" }, { label: "数据来源", path: "/source" }, { label: "阈值配置", path: "/threshold" }, { label: "历史追溯", path: "/history" }, { label: "模板库", path: "/tpl" }, { label: "法规映射", path: "/regulation" }, { label: "跟踪整改", path: "/track" }, { label: "报告发布", path: "/publish" }, { label: "归档规则", path: "/rule" }, { label: "任务交接", path: "/handover" }, { label: "管控看板", path: "/board" }, { label: "审计追踪", path: "/audit" }]
</script>
