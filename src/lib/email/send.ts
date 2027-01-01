import "server-only";
import { createTransport } from "nodemailer";
import { ANNOUNCEMENT_PDF_BUCKET } from "@/lib/data/announcement-feed";
import { createSecretClient } from "@/lib/supabase/secret";
import { readEmailEnv, siteUrl } from "./config";
import { alertEmail, type AlertEmailRow } from "./message";
import { emptyWaitingList } from "./queue";

/** How many emails we take from the list at a time. */
const GROUP = 20;

/** Only the code of an error. The full text of a mail error can hold the address of a citizen. */
const codeOf = (error: unknown) => {
  const { code, responseCode } = (error ?? {}) as { code?: string; responseCode?: number };
  return [code, responseCode].filter(Boolean).join(" ") || "unknown";
};

/**
 * Sends the emails that wait in the database (FR-15). Call it with after(), once an announcement is
 * saved: the admin gets an answer at once, and this runs behind it. It never throws, because by then
 * nobody is there to see the error: the log tells the team, without names or addresses.
 */
export async function sendAlertEmails(): Promise<void> {
  const env = readEmailEnv();
  if (!env.ok) {
    console.warn(`[email] no alert emails sent. Missing or wrong in .env.local: ${env.wrong.join(", ")}`);
    return;
  }
  const { host, port, user, password, secretKey } = env.settings;
  const supabase = createSecretClient(secretKey);
  const pdfs = supabase.storage.from(ANNOUNCEMENT_PDF_BUCKET);
  const links = { site: siteUrl(), publicUrl: (path: string) => pdfs.getPublicUrl(path).data.publicUrl };
  const mail = createTransport({
    host,
    port,
    secure: true, // encrypted from the first byte, so the password is never readable on the way
    auth: { user, pass: password },
    pool: true, // keep a few connections open and use them again, instead of a new login for each email
    maxConnections: 3,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    // An email is only the text we give it. It may never pull in a file or a web page.
    disableFileAccess: true,
    disableUrlAccess: true,
  });

  try {
    const { sent, failed } = await emptyWaitingList<AlertEmailRow>({
      take: async () => {
        const { data, error } = await supabase.rpc("take_alert_emails", { how_many: GROUP });
        if (error) throw error;
        return data as AlertEmailRow[];
      },
      // One email per person, never one email with many addresses: nobody may see who else gets it.
      send: async (row) => {
        try {
          await mail.sendMail({ from: { name: "MutiaraWithYou", address: user }, ...alertEmail(row, links) });
          return true;
        } catch (error) {
          console.error(`[email] one alert email failed: ${codeOf(error)}`);
          return false;
        }
      },
      finish: async (sent, failed) => {
        const { error } = await supabase.rpc("finish_alert_emails", { sent, failed });
        if (error) throw error;
      },
    });
    if (sent + failed > 0) console.info(`[email] alert emails: ${sent} sent, ${failed} failed`);
  } catch (error) {
    console.error(`[email] stopped, the waiting list could not be used: ${codeOf(error)}`);
  } finally {
    mail.close();
  }
}
