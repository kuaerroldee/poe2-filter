import type { VisualPreset } from '../types';

function rgba(arr: number[] | undefined, fallback: string) {
  if (!arr || arr.length < 3) return fallback;
  const a = arr.length >= 4 ? Number((arr[3] / 255).toFixed(2)) : 1;
  return `rgba(${arr[0]}, ${arr[1]}, ${arr[2]}, ${a})`;
}

interface Props {
  label: string;
  visual: VisualPreset;
  compact?: boolean;
}

export function GroundLabelPreview({ label, visual, compact = false }: Props) {
  const fontPx = compact
    ? Math.max(12, Math.min(15, Math.round(visual.fontSize * 0.34)))
    : Math.max(14, Math.min(24, Math.round(visual.fontSize * 0.5)));

  return (
    <span
      className="ground-label"
      style={{
        color: rgba(visual.text, '#efe7d6'),
        backgroundColor: rgba(visual.bg, '#151821'),
        border: `2px solid ${rgba(visual.border, '#d9a74a')}`,
        fontSize: `${fontPx}px`,
      }}
      title={
        visual.iconShape
          ? `Minimap: ${visual.iconColor} ${visual.iconShape}${visual.beam ? ` | Beam: ${visual.beam}` : ''}${visual.soundId ? ` | Sound #${visual.soundId}` : ''}`
          : undefined
      }
    >
      {label}
    </span>
  );
}
