/** 结构血流上下游映射与定性解剖对比文案，帮助初中生直接从“血从哪里来、往哪里去”理解每个结构。 */

export interface FlowEndpoint {
  label: string;
  /** 若该节点在首页 9 个可选结构目录内，提供 targetId 以便一键点击跳转。 */
  targetId?: string;
}

export interface StructureFlowInfo {
  upstream: FlowEndpoint;
  current: string;
  downstream: FlowEndpoint;
  routeSummary: string;
  oxygenNote: string;
}

export const VENTRICLE_THICKNESS_NOTE =
  "切面定性对比：左心室肌壁体素层数约为右心室壁的 3 倍——厚实肌壁支撑体循环高压泵血至全身，右心室仅需低阻力泵血至邻近肺部。";

export const STRUCTURE_FLOW_MAP: Record<string, StructureFlowInfo> = {
  lv: {
    upstream: { label: "左心房", targetId: "la" },
    current: "左心室",
    downstream: { label: "升主动脉", targetId: "aorta" },
    routeSummary: "经主动脉瓣泵往全身组织",
    oxygenNote: "含氧较高（动脉血）",
  },
  la: {
    upstream: { label: "肺静脉", targetId: "pv" },
    current: "左心房",
    downstream: { label: "左心室", targetId: "lv" },
    routeSummary: "接收肺部充氧血，经二尖瓣流入左心室",
    oxygenNote: "含氧较高（动脉血）",
  },
  aorta: {
    upstream: { label: "左心室", targetId: "lv" },
    current: "升主动脉",
    downstream: { label: "全身组织毛细血管网" },
    routeSummary: "把含氧较高的血输送至全身器官与肌肉",
    oxygenNote: "含氧较高（体循环动脉）",
  },
  pv: {
    upstream: { label: "肺泡毛细血管网" },
    current: "肺静脉",
    downstream: { label: "左心房", targetId: "la" },
    routeSummary: "把刚拾取 O₂ 的含氧血送回左心房后壁",
    oxygenNote: "含氧较高（回心肺静脉血）",
  },
  ra: {
    upstream: { label: "上/下腔静脉" },
    current: "右心房",
    downstream: { label: "右心室", targetId: "rv" },
    routeSummary: "接收全身回流的低氧血，经三尖瓣流入右心室",
    oxygenNote: "含氧较低（静脉血）",
  },
  rv: {
    upstream: { label: "右心房", targetId: "ra" },
    current: "右心室",
    downstream: { label: "肺动脉干", targetId: "pa" },
    routeSummary: "经肺动脉瓣将低氧血泵往肺部换气",
    oxygenNote: "含氧较低（静脉血）",
  },
  pa: {
    upstream: { label: "右心室", targetId: "rv" },
    current: "肺动脉干",
    downstream: { label: "肺泡毛细血管网" },
    routeSummary: "离心动脉：把低氧血送入左右肺拾取氧气",
    oxygenNote: "含氧较低（肺动脉内流静脉血）",
  },
  lxa: {
    upstream: { label: "左心房主腔", targetId: "la" },
    current: "左心耳",
    downstream: { label: "左心室", targetId: "lv" },
    routeSummary: "左心房前外侧盲端，随左心房舒缩缓冲血流",
    oxygenNote: "含氧较高（动脉血）",
  },
  myo: {
    upstream: { label: "左心室腔", targetId: "lv" },
    current: "心肌",
    downstream: { label: "右心室腔", targetId: "rv" },
    routeSummary: "收缩产生泵血动力，左室肌壁厚度约右室 3 倍",
    oxygenNote: "由冠状动脉供血供氧",
  },
};

export function structureFlowFor(id: string): StructureFlowInfo | undefined {
  return Object.hasOwn(STRUCTURE_FLOW_MAP, id) ? STRUCTURE_FLOW_MAP[id] : undefined;
}
