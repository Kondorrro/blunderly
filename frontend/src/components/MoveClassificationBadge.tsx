import type { MoveClassification } from "../types/analysis";

interface ClassificationMeta {
  label: string;
  shortLabel: string;
  color: string;
  textColor: string;
}

export const CLASSIFICATION_META: Record<MoveClassification, ClassificationMeta> = {
  brilliant: {
    label: "Brilliant",
    shortLabel: "!!",
    color: "#1baca6",
    textColor: "#ffffff",
  },
  best: {
    label: "Best move",
    shortLabel: "★",
    color: "#22c55e",
    textColor: "#052e16",
  },
  excellent: {
    label: "Excellent",
    shortLabel: "!",
    color: "#81b64c",
    textColor: "#ffffff",
  },
  good: {
    label: "Good move",
    shortLabel: "✓",
    color: "#95b776",
    textColor: "#052e16",
  },
  inaccuracy: {
    label: "Inaccuracy",
    shortLabel: "?!",
    color: "#eab308",
    textColor: "#111317",
  },
  mistake: {
    label: "Mistake",
    shortLabel: "?",
    color: "#f97316",
    textColor: "#ffffff",
  },
  blunder: {
    label: "Blunder",
    shortLabel: "??",
    color: "#ef4444",
    textColor: "#ffffff",
  },
};

function renderBadgeGraphic(classification: MoveClassification) {
  if (classification === "best") {
    return (
      <svg viewBox="0 0 24 24" className="move-badge__svg" aria-hidden="true">
        <path
          fill="currentColor"
          d="M12 2.5l2.85 5.77 6.37.93-4.61 4.49 1.09 6.35L12 17.04l-5.7 3 1.09-6.35-4.61-4.49 6.37-.93L12 2.5z"
        />
      </svg>
    );
  }

  if (classification === "good") {
    return (
      <svg viewBox="0 0 24 24" className="move-badge__svg" aria-hidden="true">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M5 12.5l4.5 4.5L19 7.5"
        />
      </svg>
    );
  }

  const text = CLASSIFICATION_META[classification].shortLabel;
  return <span className="move-badge__text">{text}</span>;
}

interface MoveClassificationBadgeProps {
  classification: MoveClassification;
  variant?: "board" | "inline";
}

export function MoveClassificationBadge({
  classification,
  variant = "board",
}: MoveClassificationBadgeProps) {
  const meta = CLASSIFICATION_META[classification];
  return (
    <span
      className={`move-badge move-badge--${variant}`}
      style={{ backgroundColor: meta.color, color: meta.textColor }}
      title={meta.label}
      aria-label={meta.label}
    >
      {renderBadgeGraphic(classification)}
    </span>
  );
}

const LEGEND_ORDER: MoveClassification[] = [
  "brilliant",
  "best",
  "excellent",
  "good",
  "inaccuracy",
  "mistake",
  "blunder",
];

export function MoveClassificationLegend() {
  return (
    <section className="card">
      <h2>Move Legend</h2>
      <div className="move-legend">
        {LEGEND_ORDER.map((classification) => (
          <div key={classification} className="move-legend__item">
            <MoveClassificationBadge classification={classification} variant="inline" />
            <span>{CLASSIFICATION_META[classification].label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
