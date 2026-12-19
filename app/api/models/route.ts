import { NextResponse } from "next/server";
import { MODELS } from "@/lib/models.config";

export async function GET() {
  return NextResponse.json({
    models: MODELS.map((m) => ({
      id: m.id,
      name: m.name,
      vendor: m.vendor,
      capability: m.capability,
      strong: m.strong,
      maxVideoSeconds: m.maxVideoSeconds,
      videoResolutions: m.videoResolutions,
      supportsReferenceVideo: m.supportsReferenceVideo,
      supportsReferenceAudio: m.supportsReferenceAudio,
      supportsVision: m.supportsVision,
      mock: m.mock,
      pricing: m.pricing,
    })),
  });
}
