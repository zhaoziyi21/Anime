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
      mock: m.mock,
      pricing: m.pricing,
    })),
  });
}
