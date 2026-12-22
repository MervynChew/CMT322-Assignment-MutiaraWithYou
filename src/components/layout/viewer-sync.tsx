import { getViewer } from "@/lib/data/viewer";
import { ViewerHydrator } from "./viewer-hydrator";

/**
 * Server part: checks who is signed in, then hands the answer to the browser.
 * It reads cookies, so the root layout renders it inside <Suspense>: the rest of the
 * page is prerendered and loads at once, and only this small part waits for the request.
 */
export async function ViewerSync() {
  const viewer = await getViewer();
  return <ViewerHydrator viewer={viewer} />;
}
