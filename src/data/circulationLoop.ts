import type { SceneFocus } from "./heartScene";

export type CirculationTab = "heartbeat" | "rbc" | "sketch" | "oxygen";

export type BloodState = "deoxy" | "oxygenating" | "oxy" | "deoxygenating";

export interface RbcStation {
  id: string;
  stepNumber: number;
  name: string;
  loopType: "pulmonary" | "systemic" | "exchange";
  bloodState: BloodState;
  svgCoord: { x: number; y: number };
  sceneFocus: SceneFocus;
  highlightParts: readonly string[];
  summary: string;
  questionPrompt: string;
}

export const RBC_STATIONS: readonly RbcStation[] = [
  {
    id: "ra",
    stepNumber: 1,
    name: "右心房",
    loopType: "systemic",
    bloodState: "deoxy",
    svgCoord: { x: 216, y: 201 },
    sceneFocus: "right",
    highlightParts: ["ra", "atrium-wall-right", "svc", "ivc"],
    summary: "上、下腔静脉把全身组织用过氧气的含氧较低的血送回右心房。",
    questionPrompt: "血液从右心房向下穿过哪一扇单向瓣膜进入右心室？",
  },
  {
    id: "tricuspid",
    stepNumber: 2,
    name: "三尖瓣",
    loopType: "pulmonary",
    bloodState: "deoxy",
    svgCoord: { x: 226, y: 249 },
    sceneFocus: "right",
    highlightParts: ["ra", "rv"],
    summary: "三尖瓣是右心房与右心室之间的单向阀，舒张时打开、心室收缩时紧闭防倒流。",
    questionPrompt: "穿过三尖瓣后，血液进入哪个负责把血泵往肺部的心腔？",
  },
  {
    id: "rv",
    stepNumber: 3,
    name: "右心室",
    loopType: "pulmonary",
    bloodState: "deoxy",
    svgCoord: { x: 216, y: 299 },
    sceneFocus: "right",
    highlightParts: ["rv", "ventricle-wall"],
    summary: "右心室肌壁较薄，只需要把含氧较低的血低阻力地泵进邻近的肺部。",
    questionPrompt: "右心室收缩时，血液推开哪一扇半月瓣离开心脏？",
  },
  {
    id: "pulmonary-valve",
    stepNumber: 4,
    name: "肺动脉瓣",
    loopType: "pulmonary",
    bloodState: "deoxy",
    svgCoord: { x: 358, y: 242 },
    sceneFocus: "right",
    highlightParts: ["rv", "pulmonary-trunk"],
    summary: "肺动脉瓣只在右心室射血期打开，保证血液只进肺动脉干不倒流。",
    questionPrompt: "出右心室后，这股含氧较低的血沿着哪条“离心动脉”前往肺部？",
  },
  {
    id: "pa",
    stepNumber: 5,
    name: "肺动脉干",
    loopType: "pulmonary",
    bloodState: "deoxy",
    svgCoord: { x: 358, y: 126 },
    sceneFocus: "right",
    highlightParts: ["pulmonary-trunk"],
    summary: "虽然流的是含氧较低的血，但因为它是离开心脏的血管，所以仍叫动脉。",
    questionPrompt: "肺动脉把血液送进肺里的哪个微小血管网进行气体交换？",
  },
  {
    id: "lungs",
    stepNumber: 6,
    name: "肺泡毛细血管网",
    loopType: "exchange",
    bloodState: "oxygenating",
    svgCoord: { x: 380, y: 62 },
    sceneFocus: "overview",
    highlightParts: ["pulmonary-trunk", "pv-left-superior", "pv-right-superior"],
    summary: "红细胞在这里排出 CO₂、拾取肺泡里的 O₂，血液由暗红（示意蓝）变为鲜红色。",
    questionPrompt: "在肺泡完成充氧后，血液通过哪组血管回到心脏？",
  },
  {
    id: "pv",
    stepNumber: 7,
    name: "肺静脉",
    loopType: "pulmonary",
    bloodState: "oxy",
    svgCoord: { x: 478, y: 112 },
    sceneFocus: "left",
    highlightParts: [
      "pv-left-superior",
      "pv-right-superior",
      "pv-left-inferior",
      "pv-right-inferior",
      "la",
    ],
    summary: "肺静脉（左右共 4 条）把含氧较高的动脉血送回心脏背面；因为回心，所以叫静脉。",
    questionPrompt: "四条肺静脉开口于心脏哪一个心腔的后壁？",
  },
  {
    id: "la",
    stepNumber: 8,
    name: "左心房",
    loopType: "pulmonary",
    bloodState: "oxy",
    svgCoord: { x: 544, y: 201 },
    sceneFocus: "left",
    highlightParts: ["la", "atrium-wall-left", "pv-left-superior", "pv-right-superior"],
    summary: "左心房接收刚从肺部换气回来的含氧较高的血，标志肺循环结束、准备进入体循环。",
    questionPrompt: "左心房与左心室之间由哪一扇两叶房室瓣把关？",
  },
  {
    id: "mitral",
    stepNumber: 9,
    name: "二尖瓣",
    loopType: "systemic",
    bloodState: "oxy",
    svgCoord: { x: 534, y: 249 },
    sceneFocus: "left",
    highlightParts: ["la", "lv"],
    summary: "二尖瓣（左房室瓣）在充盈期打开，射血期紧闭，确保左心室收缩时不向后倒流。",
    questionPrompt: "含氧较高的血穿过二尖瓣后进入哪个肌壁最厚的心腔？",
  },
  {
    id: "lv",
    stepNumber: 10,
    name: "左心室",
    loopType: "systemic",
    bloodState: "oxy",
    svgCoord: { x: 544, y: 299 },
    sceneFocus: "left",
    highlightParts: ["lv", "ventricle-wall"],
    summary: "左心室肌壁厚度约为右心室 3 倍，提供足够压力把血送往全身各处。",
    questionPrompt: "左心室射血时，含氧较高的血经主动脉瓣进入哪条大动脉？",
  },
  {
    id: "aorta",
    stepNumber: 11,
    name: "主动脉瓣与升主动脉",
    loopType: "systemic",
    bloodState: "oxy",
    svgCoord: { x: 402, y: 162 },
    sceneFocus: "left",
    highlightParts: ["aorta", "lv"],
    summary: "主动脉瓣开放，含氧较高的血高压射入升主动脉，分流至大脑、躯干与四肢肌肉。",
    questionPrompt: "升主动脉输送的含氧血最终到达哪里交出氧气？",
  },
  {
    id: "systemic-capillaries",
    stepNumber: 12,
    name: "全身组织毛细血管网",
    loopType: "exchange",
    bloodState: "deoxygenating",
    svgCoord: { x: 380, y: 398 },
    sceneFocus: "overview",
    highlightParts: ["aorta", "svc", "ivc"],
    summary:
      "红细胞把 O₂ 交给肌肉和器官细胞，带走代谢产生的 CO₂，变暗红（示意蓝）后经上/下腔静脉回右心房。",
    questionPrompt: "交出氧气后，血液通过上、下腔静脉回到循环起点——哪一个心腔？",
  },
];

export function nextStationIndex(index: number, delta: 1 | -1): number {
  const len = RBC_STATIONS.length;
  return (((index + delta) % len) + len) % len;
}

export interface SketchCase {
  id: string;
  title: string;
  wrongDescription: string;
  fromLabel: string;
  wrongTargetId: string;
  wrongTargetLabel: string;
  correctTargetId: string;
  correctTargetLabel: string;
  evidencePrompt: string;
  evidenceFocus: SceneFocus;
  evidenceParts: readonly string[];
  wrongFeedback: Record<string, string>;
  successSummary: string;
}

export const SKETCH_CASES: readonly SketchCase[] = [
  {
    id: "pv-to-la",
    title: "连接辨析 #1：肺静脉汇入哪个心房？",
    wrongDescription: "待纠错示意图：「肺泡毛细血管网 → 肺静脉 ⇢ ❌ 右心房」",
    fromLabel: "肺静脉",
    wrongTargetId: "ra",
    wrongTargetLabel: "右心房",
    correctTargetId: "la",
    correctTargetLabel: "左心房",
    evidencePrompt: "提示：点「🔍 去 3D 心脏核对」，转动心脏观察背侧 4 条肺静脉的真实汇入口。",
    evidenceFocus: "left",
    evidenceParts: [
      "la",
      "pv-left-superior",
      "pv-right-superior",
      "pv-left-inferior",
      "pv-right-inferior",
    ],
    wrongFeedback: {
      ra: "右心房接收的是上/下腔静脉送回的体循环低氧血，肺静脉不汇入此处。",
      rv: "右心室出口为肺动脉干，不接收肺静脉回流。",
      lv: "肺静脉先汇入左心房，再经二尖瓣流入左心室，不会直接跨过心房。",
    },
    successSummary: "修正正确：左右共 4 条肺静脉开口于左心房后壁，将含氧较高的血液送回左心。",
  },
  {
    id: "rv-to-pa",
    title: "连接辨析 #2：右心室射出的血液进入哪条大血管？",
    wrongDescription: "待纠错示意图：「右心室 ⇢ ❌ 升主动脉」",
    fromLabel: "右心室",
    wrongTargetId: "aorta",
    wrongTargetLabel: "升主动脉",
    correctTargetId: "pa",
    correctTargetLabel: "肺动脉干",
    evidencePrompt: "提示：点「🔍 去 3D 心脏核对」，观察右心室向前上方延续出的肺动脉干。",
    evidenceFocus: "right",
    evidenceParts: ["rv", "pulmonary-trunk", "aorta"],
    wrongFeedback: {
      aorta: "升主动脉起自左心室，负责向全身输送高氧血；右心室射血进入肺循环。",
      pv: "肺静脉是回流进左心房的静脉血管，不从右心室发出。",
      ra: "右心室与右心房之间有三尖瓣单向阻隔，正常收缩时不会逆流回右心房。",
    },
    successSummary: "修正正确：右心室经肺动脉瓣将含氧较低的血液泵入肺动脉干前往肺部。",
  },
];

export type OxygenTag = "unmarked" | "oxy" | "deoxy";

export interface BlindSegment {
  id: string;
  label: string;
  directionHint: string;
  expected: "oxy" | "deoxy";
  explanation: string;
}

export const BLIND_SEGMENTS: readonly BlindSegment[] = [
  {
    id: "pa",
    label: "肺动脉干（右心室 → 肺）",
    directionHint: "离心去往肺泡换气",
    expected: "deoxy",
    explanation: "从右心室出发去肺部换气，此时尚未获得氧气，含氧较低（但因离心仍叫动脉）。",
  },
  {
    id: "pv",
    label: "肺静脉（肺 → 左心房）",
    directionHint: "从肺泡毛细血管回心",
    expected: "oxy",
    explanation: "刚在肺泡拾取充足氧气并回流左心房，含氧较高（但因回心仍叫静脉）。",
  },
  {
    id: "aorta",
    label: "升主动脉（左心室 → 全身）",
    directionHint: "离心去往全身组织",
    expected: "oxy",
    explanation: "左心室把来自肺静脉的高氧血高压泵入升主动脉，输送至全身。",
  },
  {
    id: "vc",
    label: "上/下腔静脉（全身 → 右心房）",
    directionHint: "从组织毛细血管回心",
    expected: "deoxy",
    explanation: "氧气已在全身组织毛细血管网交付给细胞，回流右心房的血含氧较低。",
  },
];

export interface BlindEvalResult {
  allMarked: boolean;
  allCorrect: boolean;
  correctCount: number;
  total: number;
  details: { id: string; ok: boolean; explanation: string }[];
}

export function evaluateBlindTest(answers: Record<string, OxygenTag>): BlindEvalResult {
  let correctCount = 0;
  let allMarked = true;
  const details = BLIND_SEGMENTS.map((seg) => {
    const picked = answers[seg.id] ?? "unmarked";
    if (picked === "unmarked") allMarked = false;
    const ok = picked === seg.expected;
    if (ok) correctCount += 1;
    return { id: seg.id, ok, explanation: seg.explanation };
  });
  return {
    allMarked,
    allCorrect: correctCount === BLIND_SEGMENTS.length,
    correctCount,
    total: BLIND_SEGMENTS.length,
    details,
  };
}

export type MuscleTarget = "muscle" | "vein";

export function checkMuscleSplit(
  oxygenTarget: MuscleTarget | null,
  rbcTarget: MuscleTarget | null,
): { complete: boolean; correct: boolean; message: string } {
  if (!oxygenTarget || !rbcTarget) {
    return {
      complete: false,
      correct: false,
      message: "请为 O₂ 和脱氧后的红细胞分别选择去向。",
    };
  }
  if (oxygenTarget === "muscle" && rbcTarget === "vein") {
    return {
      complete: true,
      correct: true,
      message:
        "完全正确！O₂ 穿过毛细血管壁进入小腿肌肉细胞供能；红细胞只是“运输车”，卸下 O₂、带上部分 CO₂ 后留在血管内经下腔静脉流回右心房。",
    };
  }
  if (oxygenTarget === "vein") {
    return {
      complete: true,
      correct: false,
      message:
        "如果 O₂ 不离开毛细血管进入肌肉，小腿肌肉细胞就得不到呼吸供能！试着把 O₂ 送进肌肉细胞。",
    };
  }
  return {
    complete: true,
    correct: false,
    message: "正常情况下红细胞太大，不会钻出完整血管进入肌肉细胞，它会继续留在血管里回流右心房。",
  };
}

export interface QuizQuestion {
  id: string;
  prompt: string;
  options: { id: string; text: string }[];
  correctId: string;
  explanation: string;
}

export const REGURGITATION_HYPOTHESIS: QuizQuestion = {
  id: "mitral-regurg",
  prompt:
    "实验猜想：如果左心房和左心室之间的「二尖瓣」关不严，当左心室全力收缩（04 射血）时，血液除了去升主动脉，还会被推回哪里？",
  options: [
    { id: "la", text: "倒流回左心房" },
    { id: "rv", text: "直接挤进右心室" },
    { id: "pv", text: "直接反流进肺动脉" },
  ],
  correctId: "la",
  explanation:
    "二尖瓣位于左心房与左心室之间。关闭不全时，左心室收缩高压会把部分含氧血逆向推回左心房，降低向前泵向全身的效率。",
};

export const MASCOT_QUIZ_BANK: readonly QuizQuestion[] = [
  {
    id: "artery-vs-vein",
    prompt: "肺动脉里流淌的血含氧较低，为什么它依然被称为「动脉」而不是「静脉」？",
    options: [
      { id: "direction", text: "因为它是从心室出发“离开心脏”的血管（离心为动，回心为静）" },
      { id: "color", text: "因为它在真实人体里是蓝色的，只是习惯叫动脉" },
      { id: "pressure", text: "因为只要血管壁厚就一律叫动脉" },
    ],
    correctId: "direction",
    explanation:
      "记住核心判据“离心为动，回心为静”！另外注意：课本和示意图用蓝色代表含氧较低的血，真实人体低氧静脉血呈暗红色而非蓝色。",
  },
  REGURGITATION_HYPOTHESIS,
  {
    id: "wall-thickness",
    prompt: "在切面上能看出左心室肌壁体素层数约为右心室壁的 3 倍，这与左心室承担的什么任务相适应？",
    options: [
      { id: "systemic", text: "要把含氧血高压泵向路途遥远、阻力更大的全身组织（体循环）" },
      { id: "pulmonary", text: "要把低氧血泵向紧挨着心脏的肺部（肺循环）" },
      { id: "storage", text: "左心室要存储比右心室多 3 倍的血量" },
    ],
    correctId: "systemic",
    explanation:
      "结构与功能相适应：体循环路程覆盖全身、外周阻力大，左心室必须依靠厚实心肌产生更高血压；右心室只需泵至邻近肺部。",
  },
];
