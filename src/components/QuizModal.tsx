import { useEffect, useRef, useState } from "react";
import { MASCOT_QUIZ_BANK } from "../data/circulationLoop";

interface Props {
  onClose: () => void;
  onLaunchCirculation: (tab: "heartbeat" | "rbc" | "sketch" | "oxygen") => void;
}

/** “小心考官”不计时科学闯关弹窗：聚焦因果理解与常见误区纠偏。 */
export function QuizModal({ onClose, onLaunchCirculation }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [index, setIndex] = useState(0);
  const [pickedById, setPickedById] = useState<Record<string, string>>({});

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => closeRef.current?.focus(), 0);
    function onKey(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [onClose]);

  const question = MASCOT_QUIZ_BANK[index] ?? MASCOT_QUIZ_BANK[0]!;
  const picked = pickedById[question.id];
  const isCorrect = picked === question.correctId;
  const correctCount = MASCOT_QUIZ_BANK.filter((q) => pickedById[q.id] === q.correctId).length;

  return (
    <div className="quiz-backdrop" role="presentation" onClick={onClose}>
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
              第 {index + 1} / {MASCOT_QUIZ_BANK.length} 题（已答对 {correctCount} 题）
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="detail-close"
            aria-label="关闭科学闯关"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <div className="quiz-tabs" role="tablist" aria-label="闯关题目切换">
          {MASCOT_QUIZ_BANK.map((item, i) => {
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
                第 {i + 1} 题{done ? " ✓" : ""}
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

        <footer className="quiz-foot">
          <button
            type="button"
            className="quiz-verify-btn"
            onClick={() => {
              onClose();
              onLaunchCirculation(index === 1 ? "heartbeat" : "rbc");
            }}
          >
            去血液循环演示亲眼验证 →
          </button>
          <div className="quiz-nav">
            <button
              type="button"
              disabled={index === 0}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
            >
              上一题
            </button>
            <button
              type="button"
              disabled={index >= MASCOT_QUIZ_BANK.length - 1}
              onClick={() => setIndex((i) => Math.min(MASCOT_QUIZ_BANK.length - 1, i + 1))}
            >
              下一题
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
