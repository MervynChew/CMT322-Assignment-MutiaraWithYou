import { getReportPhoto } from "@/lib/data/report-photos";

/**
 * GET /api/report-photos/<photo id>: shows one photo of a citizen report.
 * The bucket is private, so there is no link to the file itself. Each time, the server checks who is
 * asking and then passes the photo on. It only reads, so it needs no check of where the call comes from.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/report-photos/[id]">) {
  const { id } = await ctx.params;
  const photo = await getReportPhoto(id);
  // no-store: the browser keeps no copy, so nothing is left on a shared computer after sign-out.
  const headers = { "Cache-Control": "private, no-store" };
  if (!photo) return new Response("Not found", { status: 404, headers });

  return new Response(photo, {
    headers: {
      ...headers,
      // Always our own type, and "nosniff" tells the browser not to guess another one. So a file that
      // is not really a photo can never run as a web page.
      "Content-Type": "image/jpeg",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
