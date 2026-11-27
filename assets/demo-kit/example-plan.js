window.DEMO_PLAN = {
  "title": "需求交付清单 · demo-kit",
  "source": "example-plan.md",
  "generated_at": "2026-11-27 16:22",
  "tasks": [
    {
      "id": "T1",
      "requirement": "PRD 3.1 列表需展示智能体名称与描述\n现状：只有名称，无描述",
      "deliverable": "列表展示名称与描述，提供卡片与表格两种方案供评审",
      "dependency": "无",
      "acceptance": "进入列表页，能看到每个智能体的名称和描述",
      "status": "设计中",
      "brief": "briefs/T1.md"
    },
    {
      "id": "T2",
      "requirement": "PRD 3.2 支持在列表页新建智能体\n现状：只能从模板页创建",
      "deliverable": "列表页右上角新建，保存后新智能体出现在列表顶部",
      "dependency": "T1",
      "acceptance": "点击新建、输入名称、保存，列表顶部出现新智能体并提示成功",
      "status": "设计中",
      "brief": "briefs/T2.md"
    },
    {
      "id": "T3",
      "requirement": "PRD 3.4 支持批量删除\n现状：只能逐个删除",
      "deliverable": "表格方案支持勾选后批量删除",
      "dependency": "T1",
      "acceptance": "勾选多个智能体后删除，列表更新并提示",
      "status": "待排期"
    }
  ]
};
