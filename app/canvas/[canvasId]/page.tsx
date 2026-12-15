import { ReactFlowProvider } from "@xyflow/react";
import { CanvasEditor } from "@/components/canvas/CanvasEditor";

export default async function CanvasPage({
  params,
}: {
  params: Promise<{ canvasId: string }>;
}) {
  const { canvasId } = await params;
  return (
    <ReactFlowProvider>
      <CanvasEditor canvasId={canvasId} />
    </ReactFlowProvider>
  );
}
