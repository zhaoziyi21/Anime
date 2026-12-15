"use client";

import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useReactFlow,
  type EdgeProps,
} from "@xyflow/react";
import { X } from "lucide-react";

/**
 * 自定义连线：选中后在中点显示删除按钮，并高亮连线。
 * 删除走 React Flow 的 deleteElements，统一触发 onDelete（撤销栈只记一次）。
 */
export function EdgeView({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  selected,
}: EdgeProps) {
  const { deleteElements } = useReactFlow();

  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{
          stroke: selected ? "#c96442" : "#a8a296",
          strokeWidth: selected ? 2.5 : 1.5,
        }}
      />
      {selected && (
        <EdgeLabelRenderer>
          <button
            type="button"
            title="删除连线"
            aria-label="删除连线"
            onClick={(e) => {
              e.stopPropagation();
              void deleteElements({ edges: [{ id }] });
            }}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: "all",
            }}
            className="flex h-5 w-5 items-center justify-center rounded-full border border-red-200 bg-white text-red-500 shadow-soft transition hover:bg-red-50 hover:text-red-600"
          >
            <X className="h-3 w-3" />
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
