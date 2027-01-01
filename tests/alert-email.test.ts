import { describe, expect, test } from "bun:test";
import { readEmailEnv, siteUrl } from "@/lib/email/config";
import { alertEmail, type AlertEmailRow } from "@/lib/email/message";
import { emptyWaitingList } from "@/lib/email/queue";

const row: AlertEmailRow = {
  id: "11111111-0000-4000-8000-000000000001",
  kind: "new",
  email: "aisyah@example.com",
  full_name: "Aisyah binti Ahmad",
  title: "Night works at Jelutong",
  body: "One lane closes at 10 pm.\nPlease use Jalan Dua.",
  priority: "urgent",
  area_ids: ["jelutong", "gelugor"],
  period_start: "2027-01-05",
  period_end: "2027-01-09",
  pdf_path: "abc.pdf",
  pdf_name: "Plan A.pdf",
};
const links = { site: "https://mutiara.example", publicUrl: (path: string) => `https://files.example/${path}` };
const write = (change: Partial<AlertEmailRow> = {}) => alertEmail({ ...row, ...change }, links);

describe("alertEmail: what the citizen reads", () => {
  test("a new announcement and an edited one have a different subject", () => {
    expect(write().subject).toBe("New announcement: Night works at Jelutong");
    expect(write({ kind: "updated" }).subject).toBe("Announcement updated: Night works at Jelutong");
  });

  test("an edited one also says so inside, and never calls itself new", () => {
    const { text, html } = write({ kind: "updated" });
    for (const part of [text, html]) {
      expect(part).toContain("Announcement updated");
      expect(part).not.toContain("New announcement");
    }
  });

  test("an edited one tells people that it was changed; a new one does not", () => {
    const note = "This announcement was changed. Here is the latest version.";
    for (const part of [write({ kind: "updated" }).text, write({ kind: "updated" }).html]) expect(part).toContain(note);
    for (const part of [write().text, write().html]) expect(part).not.toContain("was changed");
  });

  test("a very long PDF name is cut in the middle, so the start and the ending stay readable", () => {
    const pdf_name = `Jelutong night works ${"very ".repeat(40)}long final.pdf`;
    const { html, text } = write({ pdf_name });
    expect(html).not.toContain(pdf_name);
    expect(html).toMatch(/>Jelutong night works[^<]{0,10}…[^<]{0,10}final\.pdf</);
    expect(text).toContain(pdf_name); // plain text has room for all of it
  });

  test("cutting a name never breaks an emoji into two halves", () => {
    const { html } = write({ pdf_name: `${"🚧".repeat(60)}.pdf` });
    expect(html.isWellFormed()).toBe(true);
  });

  test("the inbox shows the place and the dates next to the subject", () => {
    const body = (html: string) => html.slice(html.indexOf("<body"));
    const firstWords = (html: string) => body(html).replace(/<[^>]*>/g, "").trim();
    expect(firstWords(write().html)).toStartWith("Jelutong, Gelugor · 5 Jan – 9 Jan 2027 · One lane closes at 10 pm.");
    expect(firstWords(write({ period_start: null, period_end: null }).html)).toStartWith("Jelutong, Gelugor · One lane");
  });

  test("it goes to one person, with their name", () => {
    expect(write().to).toBe("aisyah@example.com");
    expect(write().text).toStartWith("Hi Aisyah binti Ahmad,");
  });

  test("the whole announcement is in it: text, location, dates, priority and PDF", () => {
    const { text, html } = write();
    for (const part of [text, html]) {
      expect(part).toContain("One lane closes at 10 pm.");
      expect(part).toContain("Jelutong, Gelugor");
      expect(part).toContain("5 Jan – 9 Jan 2027");
      expect(part).toContain("Urgent");
      expect(part).toContain("Plan A.pdf");
      expect(part).toContain("https://files.example/abc.pdf");
    }
  });

  test("without dates or a PDF, those lines are left out", () => {
    const { text, html } = write({ period_start: null, period_end: null, pdf_path: null, pdf_name: null });
    for (const part of [text, html]) {
      expect(part).not.toContain("Effective period");
      expect(part).not.toContain("PDF");
    }
  });

  test("no areas means all areas", () => {
    expect(write({ area_ids: [] }).text).toContain("All areas");
  });

  test("it says how to stop the emails, with a link to the profile page", () => {
    const { text, html } = write();
    for (const part of [text, html]) expect(part).toContain("https://mutiara.example/profile");
  });

  test("typed text can never become HTML", () => {
    const evil = `<img src=x onerror="alert(1)"> & 'x'`;
    const { html, text } = write({ title: evil, body: evil, full_name: evil, pdf_name: evil });
    expect(html).not.toContain("<img");
    expect(html).not.toContain(`onerror="`);
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;x&#39;");
    expect(text).toContain(evil); // plain text needs no change
  });

  test("line breaks of the announcement stay", () => {
    expect(write().html).toContain("One lane closes at 10 pm.<br>Please use Jalan Dua.");
  });

  test("a line break in a title cannot add its own line to the head of the email", () => {
    expect(write({ title: "Hello\r\nBcc: someone@example.com" }).subject).toBe("New announcement: Hello Bcc: someone@example.com");
  });
});

describe("readEmailEnv: the settings for sending", () => {
  const good = { EMAIL_USER: "project@example.com", EMAIL_PASSWORD: "abcd efgh ijkl mnop", SUPABASE_SECRET_KEY: "sb_secret_example" };

  test("Gmail is the default, and the spaces Google shows in an app password are removed", () => {
    expect(readEmailEnv(good)).toEqual({
      ok: true,
      settings: { host: "smtp.gmail.com", port: 465, user: "project@example.com", password: "abcdefghijklmnop", secretKey: "sb_secret_example" },
    });
  });

  test("another mail server can be set", () => {
    expect(readEmailEnv({ ...good, EMAIL_HOST: "mail.example.com", EMAIL_PORT: "2465" })).toMatchObject({ settings: { host: "mail.example.com", port: 2465 } });
  });

  test("an empty line in .env.local counts as not set", () => {
    expect(readEmailEnv({ ...good, EMAIL_HOST: "", EMAIL_PORT: "" })).toMatchObject({ settings: { host: "smtp.gmail.com", port: 465 } });
  });

  test("nothing set: it names what is missing, and never throws", () => {
    expect(readEmailEnv({})).toEqual({ ok: false, wrong: ["EMAIL_USER", "EMAIL_PASSWORD", "SUPABASE_SECRET_KEY"] });
  });

  test("the publishable key in the place of the secret key is refused", () => {
    expect(readEmailEnv({ ...good, SUPABASE_SECRET_KEY: "sb_publishable_example" })).toEqual({ ok: false, wrong: ["SUPABASE_SECRET_KEY"] });
  });

  test("the answer about a mistake never holds the password or the key", () => {
    const answer = JSON.stringify(readEmailEnv({ ...good, EMAIL_USER: "not an address" }));
    expect(answer).toBe('{"ok":false,"wrong":["EMAIL_USER"]}');
  });
});

describe("siteUrl: the address in the links", () => {
  test("SITE_URL wins, without a slash at the end", () => {
    expect(siteUrl({ SITE_URL: "https://mutiara.example/", VERCEL_PROJECT_PRODUCTION_URL: "x.vercel.app" })).toBe("https://mutiara.example");
  });
  test("on Vercel it is the address of the project", () => {
    expect(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "mutiara.vercel.app" })).toBe("https://mutiara.vercel.app");
  });
  test("on a laptop it is localhost, also when SITE_URL is empty or not a web address", () => {
    expect(siteUrl({})).toBe("http://localhost:3000");
    expect(siteUrl({ SITE_URL: "" })).toBe("http://localhost:3000");
    expect(siteUrl({ SITE_URL: "javascript:alert(1)" })).toBe("http://localhost:3000");
  });
});

describe("emptyWaitingList: sends everything that waits", () => {
  type Item = { id: string };
  /** A pretend database list and mail server, which write down what happens. */
  function setup(ids: string[], fails: (id: string) => boolean = () => false, size = 2) {
    const waiting = ids.map((id) => ({ id }));
    const log: string[] = [];
    return {
      log,
      parts: {
        take: async () => waiting.splice(0, size),
        send: async (item: Item) => {
          const ok = !fails(item.id);
          log.push(`${ok ? "sent" : "failed"} ${item.id}`);
          return ok;
        },
        finish: async (sent: string[], failed: string[]) => void log.push(`report sent=[${sent}] failed=[${failed}]`),
      },
    };
  }

  test("nothing waits: nothing happens", async () => {
    const { log, parts } = setup([]);
    expect(await emptyWaitingList(parts)).toEqual({ sent: 0, failed: 0 });
    expect(log).toEqual([]);
  });

  test("it goes on until the list is empty, and reports after each group", async () => {
    const { log, parts } = setup(["a", "b", "c"]);
    expect(await emptyWaitingList(parts)).toEqual({ sent: 3, failed: 0 });
    expect(log).toEqual(["sent a", "sent b", "report sent=[a,b] failed=[]", "sent c", "report sent=[c] failed=[]"]);
  });

  test("one bad address does not stop the others, and goes back on the list only at the end", async () => {
    const { log, parts } = setup(["a", "bad", "c"], (id) => id === "bad");
    expect(await emptyWaitingList(parts)).toEqual({ sent: 2, failed: 1 });
    expect(log).toEqual(["sent a", "failed bad", "report sent=[a] failed=[]", "sent c", "report sent=[c] failed=[]", "report sent=[] failed=[bad]"]);
  });

  test("the mail server is down: it stops after one group, so the other lines keep their tries", async () => {
    const { log, parts } = setup(["a", "b", "c", "d"], () => true);
    expect(await emptyWaitingList(parts)).toEqual({ sent: 0, failed: 2 });
    expect(log).toEqual(["failed a", "failed b", "report sent=[] failed=[a,b]"]);
  });

  test("it stops in time, before the hosting ends our server", async () => {
    const { parts } = setup(["a", "b", "c", "d", "e"]);
    let clock = 0;
    const slow = { ...parts, now: () => (clock += 100_000) };
    expect(await emptyWaitingList(slow)).toEqual({ sent: 4, failed: 0 });
  });

  test("the database fails halfway: what failed to send still goes back on the list", async () => {
    const { log, parts } = setup(["a", "bad", "c"], (id) => id === "bad");
    let calls = 0;
    const take = async () => {
      if (++calls === 2) throw new Error("database down");
      return parts.take();
    };
    await expect(emptyWaitingList({ ...parts, take })).rejects.toThrow("database down");
    expect(log.at(-1)).toBe("report sent=[] failed=[bad]");
  });
});
