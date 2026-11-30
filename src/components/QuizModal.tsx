import { useRef, useState } from "react";
import {
  MASCOT_QUIZ_BANK,
  pickQuizQuestions,
  type CirculationTab,
  type QuizQuestion,
  type QuizSource,
} from "../data/circulationLoop";
import { useModalA11y } from "../hooks/useModalA11y";
import { UiIcon } from "./UiIcon";

const QUIZ_LAST_KEY = "anatomy-sketch-quiz-last";
const QUIZ_COUNT = 3;

interface Props {
  onClose: () => void;
  onLaunchCirculation: (tab: CirculationTab) => void;
  onOpenSource?: (source: QuizSource) => void;
  onAskAssistant?: (text: string) => void;
  initialQuestions?: readonly QuizQuestion[];
}

function lastQuizIds(): string[] {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(QUIZ_LAST_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** “小心考官”不计时科学闯关弹窗：每题都能回到站内展签、CT 或循环演示核对。 */
export function QuizModal({
  onClose,
  onLaunchCirculation,
  onOpenSource,
  onAskAssistant,
  initialQuestions,
}: Props) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const [questions] = useState<readonly QuizQuestion[]>(() => {
    if (initialQuestions) return initialQuestions;
    const picked = pickQuizQuestions(MASCOT_QUIZ_BANK, QUIZ_COUNT, Math.random, lastQuizIds());
    try {
      sessionStorage.setItem(QUIZ_LAST_KEY, JSON.stringify(picked.map((item) => item.id)));
    } catch {
      // 隐私模式下无法记忆上一轮，只是可能连续抽到相同组合。
    }
    return picked;
  });
  const [index, setIndex] = useState(0);
  const [pickedById, setPickedById] = useState<Record<string, string>>({});

  useModalA11y(backdropRef, true, onClose);

  const total = questions.length;
  const question = questions[index] ?? questions[0]!;
  const picked = pickedById[question.id];
  const isCorrect = picked === question.correctId;
  const correctCount = questions.filter((q) => pickedById[q.id] === q.correctId).length;
  const verifyTab =
    question.source?.kind === "demo" ? question.source.tab : index === 1 ? "heartbeat" : "rbc";

  return (
    <div
      className="quiz-backdrop"
      role="presentation"
      ref={backdropRef}
      tabIndex={-1}
      onClick={onClose}
    >
      <section
        className="quiz-modal hud-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quiz-modal-heading"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="quiz-head">
          <div>
            <p className="eyebrow">小心考官 · 不计时科学闯关</p>
            <h2 id="quiz-modal-heading">
              第 {index + 1} / {total} 题（已答对 {correctCount} 题）
            </h2>
          </div>
          <button
            type="button"
            className="detail-close"
            aria-label="关闭科学闯关"
            onClick={onClose}
          >
            <UiIcon name="close" />
          </button>
        </header>

        <div className="quiz-tabs" role="tablist" aria-label="闯关题目切换">
          {questions.map((item, i) => {
            const done = pickedById[item.id] === item.correctId;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={i === index}
                className={`quiz-tab${done ? " is-done" : ""}`}
                onClick={() => setIndex(i)}
              >
                第 {i + 1} 题{done && <UiIcon name="check" />}
              </button>
            );
          })}
        </div>

        <p className="quiz-prompt">{question.prompt}</p>

        <div className="quiz-options" role="group" aria-label="选项">
          {question.options.map((opt) => {
            const chosen = picked === opt.id;
            const stateClass = chosen
              ? opt.id === question.correctId
                ? " is-right"
                : " is-wrong"
              : "";
            return (
              <button
                key={opt.id}
                type="button"
                className={`quiz-option${stateClass}`}
                aria-pressed={chosen}
                onClick={() => setPickedById((prev) => ({ ...prev, [question.id]: opt.id }))}
              >
                {opt.text}
              </button>
            );
          })}
        </div>

        {picked && (
          <div className={`quiz-feedback${isCorrect ? " is-right" : " is-wrong"}`} role="status">
            <strong>{isCorrect ? "回答正确！" : "再想一想："}</strong>
            <span>{question.explanation}</span>
          </div>
        )}

        {(question.source ?? onAskAssistant) && (
          <div className="quiz-actions">
            {question.source && onOpenSource && (
              <button
                type="button"
                className="quiz-source-btn"
                onClick={() => onOpenSource(question.source!)}
              >
                {question.source.label} <UiIcon name="chevron-right" />
              </button>
            )}
            {onAskAssistant && (
              <button
                type="button"
                className="quiz-ask-btn"
                onClick={() => onAskAssistant(question.askText ?? question.prompt)}
              >
                问小心：这题为什么？ <UiIcon name="chevron-right" />
              </button>
            )}
          </div>
        )}

        <footer className="quiz-foot">
          <button
            type="button"
            className="quiz-verify-btn"
            onClick={() => {
              onClose();
              onLaunchCirculation(verifyTab);
            }}
          >
            去血液循环演示亲眼验证 <UiIcon name="chevron-right" />
          </button>
          <div className="quiz-nav">
            <button type="button" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>
              上一题
            </button>
            <button
              type="button"
              disabled={index >= total - 1}
              onClick={() => setIndex((i) => i + 1)}
            >
              下一题
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
