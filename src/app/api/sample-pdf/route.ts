import { NextResponse } from "next/server";
import { buildSamplePdf } from "@/lib/sample-pdf";
import { SAMPLE_FILE_NAME } from "@/lib/sample-rft";

export const runtime = "nodejs";

export async function GET() {
  const bytes = await buildSamplePdf();
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${SAMPLE_FILE_NAME}"`,
      "Cache-Control": "public, max-age=3600",
    },
  });
}
