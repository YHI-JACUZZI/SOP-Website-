import { type NextRequest, NextResponse } from "next/server";
import { PREVIEW_COOKIE, safePath } from "@/lib/previewTarget";

// Ends the preview and goes back to being yourself, on the same page.
export async function POST(request: NextRequest) {
  const back = safePath((await request.formData()).get("back"));
  const response = NextResponse.redirect(new URL(back, request.url), { status: 303 });
  response.cookies.delete(PREVIEW_COOKIE);
  return response;
}
