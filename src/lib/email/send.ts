import "server-only";
import { createTransport } from "nodemailer";
import { ANNOUNCEMENT_PDF_BUCKET } from "@/lib/data/announcement-feed";
import { createSecretClient } from "@/lib/supabase/secret";
import { readEmailEnv, siteUrl } from "./config";
import { alertEmail, type AlertEmailRow } from "./message";
import { emptyWaitingList } from "./queue";
import { reportEmail, type ReportEmailRow } from "./report-message";

/** How many emails we take from the list at a time. */
const GROUP = 20;

/** Only the code of an error. The full text of a mail error can hold somebody's address. */
const codeOf = (error: unknown) => {
  const { code, responseCode } = (error ?? {}) as { code?: string; responseCode?: number };
  return [code, responseCode].filter(Boolean).join(" ") || "unknown";
};

/** One email, ready to send. */
type Message = { to: string; subject: string; text: string; html: string };

/**
 * Sends the emails that wait in the database (FR-15): about announcements to citizens, and about new
 * reports to admins. Call it with after(), once an announcement or a report is saved: the person gets
 * an answer at once, and this runs behind it. It never throws, because by then nobody is there to see
 * the error: the log tells the team, without names or addresses.
 */
export async function sendWaitingEmails(): Promise<void> {
  const env = readEmailEnv();
  if (!env.ok) {
    console.warn(`[email] no emails sent. Missing or wrong in .env.local: ${env.wrong.join(", ")}`);
    return;
  }
  const { host, port, user, password, secretKey } = env.settings;
  const supabase = createSecretClient(secretKey);
  const pdfs = supabase.storage.from(ANNOUNCEMENT_PDF_BUCKET);
  const site = siteUrl();
  const links = { site, publicUrl: (path: string) => pdfs.getPublicUrl(path).data.publicUrl };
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

  /** Empties one waiting list, through its two functions in the database: take_…_emails and finish_…_emails. */
  async function send<Row extends { id: string }>(list: "alert" | "report", write: (row: Row) => Message) {
    try {
      const { sent, failed } = await emptyWaitingList<Row>({
        take: async () => {
          const { data, error } = await supabase.rpc(`take_${list}_emails`, { how_many: GROUP });
          if (error) throw error;
          return data as Row[];
        },
        // One email per person, never one email with many addresses: nobody may see who else gets it.
        send: async (row) => {
          try {
            await mail.sendMail({ from: { name: "MutiaraWithYou", address: user }, ...write(row) });
            return true;
          } catch (error) {
            console.error(`[email] one ${list} email failed: ${codeOf(error)}`);
            return false;
          }
        },
        finish: async (sent, failed) => {
          const { error } = await supabase.rpc(`finish_${list}_emails`, { sent, failed });
          if (error) throw error;
        },
      });
      if (sent + failed > 0) console.info(`[email] ${list} emails: ${sent} sent, ${failed} failed`);
    } catch (error) {
      console.error(`[email] stopped, the waiting list of ${list} emails could not be used: ${codeOf(error)}`);
    }
  }

  // Side by side, so a problem with one list never holds back the other.
  await Promise.all([
    send<AlertEmailRow>("alert", (row) => alertEmail(row, links)),
    send<ReportEmailRow>("report", (row) => reportEmail(row, site)),
  ]);
  mail.close();
}
