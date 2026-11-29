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
    svgCoord: { x: 174, y: 152 },
    sceneFocus: "right",
    highlightParts: ["ra", "atrium-wall-right", "svc", "ivc"],
    summary: "全身组织利用氧气后，含氧较低的血经上、下腔静脉回到右心房。",
    questionPrompt: "血液从右心房向下穿过哪一扇单向瓣膜进入右心室？",
  },
  {
    id: "tricuspid",
    stepNumber: 2,
    name: "三尖瓣",
    loopType: "pulmonary",
    bloodState: "deoxy",
    svgCoord: { x: 232, y: 204 },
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
    svgCoord: { x: 174, y: 246 },
    sceneFocus: "right",
    highlightParts: ["rv", "ventricle-wall"],
    summary: "右心室肌壁较薄，只需较低压力就能把含氧较低的血泵入邻近的肺。",
    questionPrompt: "右心室收缩时，血液推开哪一扇半月瓣离开心脏？",
  },
  {
    id: "pulmonary-valve",
    stepNumber: 4,
    name: "肺动脉瓣",
    loopType: "pulmonary",
    bloodState: "deoxy",
    svgCoord: { x: 272, y: 232 },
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
    svgCoord: { x: 289, y: 150 },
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
    svgCoord: { x: 380, y: 70 },
    sceneFocus: "overview",
    highlightParts: ["pulmonary-trunk", "pv-left-superior", "pv-right-superior"],
    summary:
      "红细胞在这里排出 CO₂、拾取肺泡里的 O₂，血液由含氧较低的暗红色（演示中用蓝色示意）变为鲜红色。",
    questionPrompt: "在肺泡完成充氧后，血液通过哪组血管回到心脏？",
  },
  {
    id: "pv",
    stepNumber: 7,
    name: "肺静脉",
    loopType: "pulmonary",
    bloodState: "oxy",
    svgCoord: { x: 477, y: 126 },
    sceneFocus: "left",
    highlightParts: [
      "pv-left-superior",
      "pv-right-superior",
      "pv-left-inferior",
      "pv-right-inferior",
      "la",
    ],
    summary: "肺静脉（左右共 4 条）把含氧较高的血送回左心房后壁；因为回心，所以叫静脉。",
    questionPrompt: "四条肺静脉开口于心脏哪一个心腔的后壁？",
  },
  {
    id: "la",
    stepNumber: 8,
    name: "左心房",
    loopType: "pulmonary",
    bloodState: "oxy",
    svgCoord: { x: 514, y: 152 },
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
    svgCoord: { x: 572, y: 204 },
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
    svgCoord: { x: 514, y: 246 },
    sceneFocus: "left",
    highlightParts: ["lv", "ventricle-wall"],
    summary: "左心室肌壁厚度约为右心室的 2–3 倍，提供足够压力把血送往全身各处。",
    questionPrompt: "左心室射血时，含氧较高的血经主动脉瓣进入哪条大动脉？",
  },
  {
    id: "aorta",
    stepNumber: 11,
    name: "主动脉瓣与升主动脉",
    loopType: "systemic",
    bloodState: "oxy",
    svgCoord: { x: 655, y: 310 },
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
    svgCoord: { x: 380, y: 390 },
    sceneFocus: "overview",
    highlightParts: ["aorta", "svc", "ivc"],
    summary:
      "红细胞把 O₂ 交给肌肉和器官细胞，带走代谢产生的 CO₂，颜色变暗（演示中用蓝色示意），再经上/下腔静脉回右心房。",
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
      ra: "右心房接收的是上/下腔静脉送回的体循环含氧较低的血，肺静脉不汇入此处。",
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

export type QuizSource =
  | { kind: "structure"; id: string; label: string }
  | { kind: "ct"; windowId: string; label: string }
  | { kind: "demo"; tab: CirculationTab; label: string };

export interface QuizQuestion {
  id: string;
  prompt: string;
  options: { id: string; text: string }[];
  correctId: string;
  explanation: string;
  source?: QuizSource;
  askText?: string;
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
  source: { kind: "demo", tab: "heartbeat", label: "去心动周期看射血" },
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
      "记住核心判据“离心为动，回心为静”！另外注意：课本和示意图用蓝色代表含氧较低的血，真实人体含氧较低的静脉血呈暗红色而非蓝色。",
    source: { kind: "demo", tab: "rbc", label: "去 12 站循环看肺动脉" },
  },
  REGURGITATION_HYPOTHESIS,
  {
    id: "wall-thickness",
    prompt:
      "在示意切面上，左心室肌壁体素层数约为右心室壁的 2–3 倍，这与左心室承担的什么任务相适应？",
    options: [
      { id: "systemic", text: "要把含氧血高压泵向路途遥远、阻力更大的全身组织（体循环）" },
      { id: "pulmonary", text: "要把含氧较低的血泵向紧挨着心脏的肺部（肺循环）" },
      { id: "storage", text: "左心室要存储比右心室多 3 倍的血量" },
    ],
    correctId: "systemic",
    explanation:
      "结构与功能相适应：体循环路程覆盖全身、外周阻力大，左心室必须依靠厚实心肌产生更高血压；右心室只需泵至邻近肺部。",
    source: { kind: "structure", id: "lv", label: "去左心室展签" },
    askText: "为什么左心室壁比右心室厚？用一句话回答。",
  },
  {
    id: "tricuspid-location",
    prompt: "右心房与右心室之间的单向瓣膜叫什么？",
    options: [
      { id: "tricuspid", text: "三尖瓣" },
      { id: "mitral", text: "二尖瓣" },
      { id: "pulmonary", text: "肺动脉瓣" },
    ],
    correctId: "tricuspid",
    explanation: "三尖瓣是右心房与右心室之间的房室瓣，防止右心室收缩时血液倒流回右心房。",
    source: { kind: "structure", id: "rv", label: "去右心室展签" },
  },
  {
    id: "pulmonary-valve",
    prompt: "右心室收缩时，哪扇瓣打开让血液进入肺动脉？",
    options: [
      { id: "pulmonary", text: "肺动脉瓣" },
      { id: "tricuspid", text: "三尖瓣" },
      { id: "aortic", text: "主动脉瓣" },
    ],
    correctId: "pulmonary",
    explanation: "肺动脉瓣位于右心室与肺动脉干之间，只在右心室射血时打开。",
    source: { kind: "structure", id: "pa", label: "去肺动脉干展签" },
  },
  {
    id: "pulmonary-vein-la",
    prompt: "四条肺静脉把含氧较高的血送回哪个心腔？",
    options: [
      { id: "la", text: "左心房" },
      { id: "ra", text: "右心房" },
      { id: "lv", text: "左心室" },
    ],
    correctId: "la",
    explanation: "左右各两条肺静脉开口于左心房后壁；右心房接收的是上下腔静脉回流的体循环血。",
    source: { kind: "structure", id: "la", label: "去左心房展签" },
  },
  {
    id: "ct-window",
    prompt: "观察心脏与大血管的（伪）CT，常用哪个窗？",
    options: [
      { id: "mediastinal", text: "纵隔窗（窗宽约 350–400 HU、窗位约 40 HU）" },
      { id: "bone", text: "骨窗（窗宽约 1500–2000 HU）" },
      { id: "lung", text: "肺窗（窗宽约 1000–1500 HU）" },
    ],
    correctId: "mediastinal",
    explanation: "心脏和大血管属于纵隔软组织，纵隔窗能把心肌、心腔和血管的灰度差拉开。",
    source: { kind: "ct", windowId: "mediastinal", label: "去 CT 阅片台看纵隔窗" },
    askText: "纵隔窗的窗宽窗位大概是多少？为什么看心脏用纵隔窗？",
  },
  {
    id: "coronary-supply",
    prompt: "心肌自身的供血主要来自哪组血管？",
    options: [
      { id: "coronary", text: "冠状动脉" },
      { id: "pulmonary-artery", text: "肺动脉" },
      { id: "pulmonary-vein", text: "肺静脉" },
    ],
    correctId: "coronary",
    explanation: "冠状动脉起自主动脉根部，专门给心肌供血；肺动脉和肺静脉负责肺循环的气体交换。",
    source: { kind: "structure", id: "myo", label: "去心肌展签" },
  },
  {
    id: "heart-wall-layers",
    prompt: "心脏壁从内到外依次是哪三层？",
    options: [
      { id: "inner-mid-outer", text: "心内膜 → 心肌层 → 心外膜" },
      { id: "outer-mid-inner", text: "心外膜 → 心肌层 → 心内膜" },
      { id: "mid-inner-outer", text: "心肌层 → 心内膜 → 心外膜" },
    ],
    correctId: "inner-mid-outer",
    explanation: "心腔面是心内膜，中间最厚的是心肌层，最外面是心外膜。",
    source: { kind: "structure", id: "myo", label: "去心肌展签" },
  },
  {
    id: "systemic-start",
    prompt: "体循环从哪个心腔开始？",
    options: [
      { id: "lv", text: "左心室" },
      { id: "rv", text: "右心室" },
      { id: "la", text: "左心房" },
    ],
    correctId: "lv",
    explanation: "左心室 → 主动脉 → 全身组织 → 上下腔静脉 → 右心房，这一圈叫体循环。",
    source: { kind: "structure", id: "lv", label: "去左心室展签" },
  },
  {
    id: "mitral-closure",
    prompt: "左心室收缩射血时，二尖瓣应该处于什么状态？",
    options: [
      { id: "closed", text: "关闭，防止血液倒流回左心房" },
      { id: "open", text: "打开，让血液继续流入左心室" },
      { id: "half", text: "半开，让血液同时去两边" },
    ],
    correctId: "closed",
    explanation: "二尖瓣在左心室收缩时关闭，主动脉瓣打开，血液只能射入升主动脉。",
    source: { kind: "demo", tab: "heartbeat", label: "去心动周期看瓣膜开合" },
  },
  {
    id: "first-heart-sound",
    prompt: "第一心音主要与哪组瓣膜关闭有关？",
    options: [
      { id: "av", text: "房室瓣（二尖瓣、三尖瓣）" },
      { id: "semilunar", text: "半月瓣（主动脉瓣、肺动脉瓣）" },
      { id: "coronary", text: "冠状动脉开口" },
    ],
    correctId: "av",
    explanation:
      "第一心音主要由二尖瓣、三尖瓣关闭产生，标志心室收缩开始；第二心音与半月瓣关闭有关。",
    source: { kind: "demo", tab: "heartbeat", label: "去心动周期听瓣膜节奏" },
    askText: "第一心音和第二心音分别是怎么产生的？",
  },
];

/**
 * 从题库随机抽题：优先避开上一轮题目，保证每次打开抽到的组合不同；
 * 题库不足时退回全题库，避免返回空数组。
 */
export function pickQuizQuestions(
  bank: readonly QuizQuestion[],
  count = 3,
  random: () => number = Math.random,
  avoidIds: readonly string[] = [],
): QuizQuestion[] {
  const fresh = bank.filter((question) => !avoidIds.includes(question.id));
  const pool = [...(fresh.length >= count ? fresh : bank)];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, Math.max(0, Math.min(count, pool.length)));
}
