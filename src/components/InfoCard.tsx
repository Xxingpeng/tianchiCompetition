import { structureFlowFor } from "../data/flow";
import type { StructureRecord } from "../types";

interface Props {
  structure: StructureRecord;
  availableIds?: ReadonlySet<string>;
  onSelectStructure?: (id: string) => void;
}

/** 信息卡：先看“血从哪来、往哪去”与核心功能，再折叠底层几何与体素元数据（US-3）。 */
export function InfoCard({ structure, availableIds, onSelectStructure }: Props) {
  const flow = structureFlowFor(structure.id);

  function renderNode(label: string, targetId?: string) {
    const canJump =
      Boolean(targetId) &&
      Boolean(onSelectStructure) &&
      (!availableIds || (targetId !== undefined && availableIds.has(targetId)));
    if (canJump && targetId && onSelectStructure) {
      return (
        <button type="button" className="flow-node-btn" onClick={() => onSelectStructure(targetId)}>
          {label}
        </button>
      );
    }
    return <span className="flow-node-static">{label}</span>;
  }

  return (
    <section className="info-card" aria-labelledby="info-heading">
      <h3 id="info-heading">
        <span className="swatch" style={{ backgroundColor: structure.color }} aria-hidden="true" />
        {structure.name}
      </h3>

      {flow && (
        <div className="flow-breadcrumb" aria-label="血流上下游导航">
          <div className="flow-chain">
            <span className="flow-prefix">血从</span>
            {renderNode(flow.upstream.label, flow.upstream.targetId)}
            <span className="flow-arrow" aria-hidden="true">
              →
            </span>
            <strong className="flow-current">{flow.current}</strong>
            <span className="flow-arrow" aria-hidden="true">
              →
            </span>
            {renderNode(flow.downstream.label, flow.downstream.targetId)}
          </div>
          <p className="flow-summary">
            {flow.routeSummary} · <span className="flow-oxygen">{flow.oxygenNote}</span>
          </p>
        </div>
      )}

      <dl>
        <dt>学习说明</dt>
        <dd>{structure.description}</dd>

        <dt>上级结构</dt>
        <dd>{structure.parent}</dd>

        <dt>英文名</dt>
        <dd lang="en">{structure.en_name}</dd>

        <dt>常见别名</dt>
        <dd>{structure.aliases.join("、")}</dd>
      </dl>

      <details className="info-meta-fold">
        <summary>解剖模型来源与体素参数</summary>
        <dl className="info-meta-dl">
          <dt>几何来源</dt>
          <dd>{structure.provenance}</dd>

          <dt>体素数</dt>
          <dd className="num">{structure.stats.voxels.toLocaleString("zh-CN")}</dd>
        </dl>
      </details>
    </section>
  );
}
