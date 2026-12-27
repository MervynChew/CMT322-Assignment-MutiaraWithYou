import { describe, expect, test } from "bun:test";
import { AREAS } from "@/lib/areas";
import {
  ALL_AREAS,
  ANNOUNCEMENT_PDF_MAX_BYTES,
  announcementFields,
  announcementFormData,
  announcementSchema,
  MAX_POST_ANNOUNCEMENTS,
  parseAnnouncement,
  parsePost,
  pdfDisplayName,
  pdfProblem,
  postFormData,
  postSizeProblem,
} from "@/lib/validation/announcement";

const GOOD = {
  title: "Weekend closure at Jalan Macallum",
  body: "Both lanes close from 10pm Friday. Use Jalan Perak instead.",
  priority: "important",
  areaIds: ["macallum"],
  periodStart: "2027-01-05",
  periodEnd: "2027-01-07",
};

/** The first problem the server finds, and the spot on the form it belongs to, or null when fine. */
function problem(input: unknown): { field: unknown; message: string } | null {
  const result = parseAnnouncement(input);
  return result.ok ? null : { field: result.field, message: result.message };
}

describe("announcementSchema: what the server accepts from the admin's form", () => {
  test("a good announcement is accepted, with the extra spaces removed", () => {
    expect(announcementSchema.parse({ ...GOOD, title: "  Weekend closure at Jalan Macallum  " })).toEqual({
      title: "Weekend closure at Jalan Macallum",
      body: GOOD.body,
      priority: "important",
      areaIds: ["macallum"],
      periodStart: "2027-01-05",
      periodEnd: "2027-01-07",
    });
  });

  test("blank dates mean 'no period' and are saved as null", () => {
    expect(announcementSchema.parse({ ...GOOD, periodStart: "", periodEnd: " " })).toMatchObject({
      periodStart: null,
      periodEnd: null,
    });
  });

  test("a start date without an end date is fine (an open-ended notice)", () => {
    expect(announcementSchema.parse({ ...GOOD, periodEnd: "" })).toMatchObject({ periodStart: "2027-01-05", periodEnd: null });
  });

  test("the same rules as the form: title at least 5 letters, details at least 10", () => {
    expect(problem({ ...GOOD, title: " Hi " })).toEqual({ field: "title", message: "Title needs at least 5 characters." });
    expect(problem({ ...GOOD, body: "Closed." })).toEqual({ field: "body", message: "Add a few details." });
  });

  test("the same limits as the database: title 120, details 2000", () => {
    expect(problem({ ...GOOD, title: "a".repeat(121) })).toEqual({ field: "title", message: "Keep the title to 120 characters or fewer." });
    expect(problem({ ...GOOD, body: "a".repeat(2001) })).toEqual({ field: "body", message: "Keep the details to 2,000 characters or fewer." });
    expect(problem({ ...GOOD, title: "a".repeat(120), body: "a".repeat(2000) })).toBeNull();
  });

  test("only the three priorities exist", () => {
    expect(problem({ ...GOOD, priority: "critical" })).toEqual({ field: "priority", message: "Pick a priority." });
  });

  test("an end date before the start date is refused", () => {
    expect(problem({ ...GOOD, periodStart: "2027-01-07", periodEnd: "2027-01-05" })).toEqual({
      field: "period",
      message: "Period end must be after the start.",
    });
    // One-day notice: the end may be the same day.
    expect(problem({ ...GOOD, periodEnd: "2027-01-05" })).toBeNull();
  });

  test("an end date with no start date is refused (the popup could not show it)", () => {
    expect(problem({ ...GOOD, periodStart: "" })).toEqual({ field: "period", message: "Add the effective date too." });
  });

  test("dates that do not exist, or are not in YYYY-MM-DD form, are refused", () => {
    for (const bad of ["2027-02-30", "2027-13-01", "05/01/2027", "2027-1-5", "tomorrow", "1999-12-31", "2100-01-01"]) {
      expect(problem({ ...GOOD, periodStart: bad, periodEnd: "" })).toEqual({ field: "period", message: "Pick a real date." });
    }
  });

  test("a field that is missing or is a file is refused, not crashed on", () => {
    expect(problem({ ...GOOD, title: undefined })?.field).toBe("title");
    expect(problem({ ...GOOD, body: new File(["x"], "x.txt") })?.field).toBe("body");
  });

  test("fields the form does not have (author, created_by, id) are dropped", () => {
    const parsed = announcementSchema.parse({ ...GOOD, author_name: "Someone else", created_by: "x", id: "y" });
    expect(Object.keys(parsed).sort()).toEqual(["areaIds", "body", "periodEnd", "periodStart", "priority", "title"]);
  });
});

describe("the affected location", () => {
  const PICK = { field: "areaIds", message: "Pick the affected location, or All areas." };
  const saved = (areaIds: unknown) => announcementSchema.parse({ ...GOOD, areaIds }).areaIds;

  test("one area or several areas are saved, in the order of our list, each one once", () => {
    expect(saved(["jelutong"])).toEqual(["jelutong"]);
    expect(saved(["gelugor", "jelutong", "gelugor"])).toEqual(["jelutong", "gelugor"]);
  });

  test("'All areas' is saved as an empty list", () => {
    expect(saved([ALL_AREAS])).toEqual([]);
  });

  test("picking all 11 areas one by one is the same as 'All areas'", () => {
    expect(saved(AREAS.map((a) => a.id))).toEqual([]);
  });

  test("picking nothing is refused: a forgotten location must never become 'All areas'", () => {
    expect(problem({ ...GOOD, areaIds: [] })).toEqual(PICK);
    expect(problem({ ...GOOD, areaIds: undefined })).toEqual(PICK);
  });

  test.each([
    ["an area that does not exist", ["kuala-lumpur"]],
    ["a real area next to one that does not exist", ["jelutong", "kuala-lumpur"]],
    ["'All areas' together with one area", [ALL_AREAS, "jelutong"]],
    ["one area together with 'All areas'", ["jelutong", ALL_AREAS]],
    ["a file instead of an area", [new File(["x"], "x.txt")]],
    ["a text instead of a list", "jelutong"],
  ])("refuses %s", (_label, areaIds) => {
    expect(problem({ ...GOOD, areaIds })).toEqual(PICK);
  });

  test("'All areas' travels from the form to the server and back to an empty list", () => {
    const form = announcementFormData({ title: GOOD.title, body: GOOD.body, priority: "info", areaIds: [] });
    expect(form.getAll("areaIds")).toEqual([ALL_AREAS]);
    expect(parseAnnouncement(announcementFields(form))).toMatchObject({ ok: true, data: { areaIds: [] } });
  });
});

describe("announcementFields: reading the form the browser sent", () => {
  test("takes every field; a missing text becomes an empty text", () => {
    const form = new FormData();
    form.set("title", GOOD.title);
    form.set("body", GOOD.body);
    form.set("priority", "urgent");
    form.append("areaIds", "jelutong");
    form.append("areaIds", "gelugor");
    form.set("periodStart", "2027-01-05");
    expect(announcementFields(form)).toEqual({
      title: GOOD.title,
      body: GOOD.body,
      priority: "urgent",
      areaIds: ["jelutong", "gelugor"],
      periodStart: "2027-01-05",
      periodEnd: "",
    });
  });
});

describe("announcementFormData: what the browser sends to the server", () => {
  const values = {
    title: GOOD.title,
    body: GOOD.body,
    priority: "important" as const,
    areaIds: ["macallum", "jelutong"],
    // The form keeps days as the start of that day in Malaysia: 5 Jan 2027, 00:00 in Penang.
    periodStart: "2027-01-04T16:00:00.000Z",
    periodEnd: undefined,
  };

  test("the values go into their fields, each day as YYYY-MM-DD in Malaysia time", () => {
    const form = announcementFormData(values);
    expect(announcementFields(form)).toEqual({
      title: GOOD.title,
      body: GOOD.body,
      priority: "important",
      areaIds: ["macallum", "jelutong"],
      periodStart: "2027-01-05",
      periodEnd: "",
    });
    expect(form.get("pdf")).toBeNull();
    expect(form.get("removePdf")).toBeNull();
  });

  test("a newly picked PDF goes in as the file 'pdf'", () => {
    const file = new File(["%PDF-1.7"], "plan.pdf", { type: "application/pdf" });
    const sent = announcementFormData({ ...values, pdfFile: file }).get("pdf");
    expect(sent).toBeInstanceOf(File);
    expect((sent as File).name).toBe("plan.pdf");
  });

  test("taking the old PDF off is sent as removePdf=true", () => {
    expect(announcementFormData(values, { removePdf: true }).get("removePdf")).toBe("true");
  });

  test("what the browser sends is exactly what the server accepts", () => {
    expect(parseAnnouncement(announcementFields(announcementFormData(values)))).toEqual({
      ok: true,
      data: { title: GOOD.title, body: GOOD.body, priority: "important", areaIds: ["macallum", "jelutong"], periodStart: "2027-01-05", periodEnd: null },
    });
  });
});

const PDF_HEAD = new TextEncoder().encode("%PDF-1.7\n");

describe("pdfProblem: is this upload a real PDF we can keep?", () => {
  test("a small real PDF is fine", () => {
    expect(pdfProblem({ size: 20_000 }, PDF_HEAD)).toBeNull();
  });

  test("the limit is 4 MB, so a request stays under Vercel's 4.5 MB limit", () => {
    expect(ANNOUNCEMENT_PDF_MAX_BYTES).toBe(4 * 1024 * 1024);
    expect(pdfProblem({ size: ANNOUNCEMENT_PDF_MAX_BYTES }, PDF_HEAD)).toBeNull();
    expect(pdfProblem({ size: ANNOUNCEMENT_PDF_MAX_BYTES + 1 }, PDF_HEAD)).toBe("The PDF must be 4 MB or smaller.");
  });

  test("an empty file is refused", () => {
    expect(pdfProblem({ size: 0 }, new Uint8Array())).toBe("That PDF is empty.");
  });

  test("a file that does not start with %PDF- is refused, whatever its name says", () => {
    const html = new TextEncoder().encode("<html><script>alert(1)</script>");
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
    expect(pdfProblem({ size: 100 }, html)).toBe("That file is not a PDF.");
    expect(pdfProblem({ size: 100 }, png)).toBe("That file is not a PDF.");
    expect(pdfProblem({ size: 100 }, new TextEncoder().encode("%PD"))).toBe("That file is not a PDF.");
  });
});

describe("pdfDisplayName: the file name people see", () => {
  test("a normal name stays as it is", () => {
    expect(pdfDisplayName("TMP-Jelutong-Rev3.pdf")).toBe("TMP-Jelutong-Rev3.pdf");
  });

  test("folder parts from the admin's computer are removed", () => {
    expect(pdfDisplayName("C:\\Users\\aisyah\\Desktop\\plan.pdf")).toBe("plan.pdf");
    expect(pdfDisplayName("../../etc/plan.pdf")).toBe("plan.pdf");
  });

  test("hidden control characters and direction tricks are removed", () => {
    expect(pdfDisplayName("plan\u0000\u0007.pdf")).toBe("plan.pdf");
    expect(pdfDisplayName("report\u202Efdp.exe")).toBe("reportfdp.exe.pdf");
  });

  test("the name always ends in .pdf", () => {
    expect(pdfDisplayName("site plan")).toBe("site plan.pdf");
    expect(pdfDisplayName("PLAN.PDF")).toBe("PLAN.pdf");
  });

  test("a very long name is cut to 120 characters, keeping .pdf", () => {
    const name = pdfDisplayName(`${"a".repeat(300)}.pdf`);
    expect(name.length).toBe(120);
    expect(name.endsWith(".pdf")).toBe(true);
  });

  test("an empty name gets a plain one", () => {
    expect(pdfDisplayName("   .pdf")).toBe("Attachment.pdf");
    expect(pdfDisplayName("")).toBe("Attachment.pdf");
  });
});

// The Post tab sends all its queued announcements in ONE request, so they are saved together or not at all.
describe("a whole post: postFormData (browser) and parsePost (server)", () => {
  const MB = 1024 * 1024;
  const pdf = (name: string, size = 1000) => new File([new Uint8Array(size)], name, { type: "application/pdf" });
  const first = { title: GOOD.title, body: GOOD.body, priority: "urgent" as const, areaIds: [], periodStart: undefined, periodEnd: undefined, pdfFile: pdf("plan.pdf") };
  const second = { title: "Bus stop moved to Jalan Anson", body: "The stop moves 50 m north from Monday.", priority: "info" as const, areaIds: ["george-town"], periodStart: undefined, periodEnd: undefined };

  /** The message parsePost gives, or null when the post is fine. `roadblocks`: how many roadblock changes are in the post. */
  function postProblem(form: FormData, roadblocks = 0): string | null {
    const result = parsePost(form, roadblocks);
    return result.ok ? null : result.message;
  }

  test("two announcements, one with a PDF, arrive as two checked items in the same order", () => {
    const result = parsePost(postFormData([first, second]), 0);
    if (!result.ok) throw new Error(result.message);
    expect(result.items.map((i) => i.data.title)).toEqual([GOOD.title, "Bus stop moved to Jalan Anson"]);
    expect(result.items[0].data).toEqual({ title: GOOD.title, body: GOOD.body, priority: "urgent", areaIds: [], periodStart: null, periodEnd: null });
    expect(result.items[1].data.areaIds).toEqual(["george-town"]);
    expect(result.items[0].pdf).toBeInstanceOf(File);
    expect(result.items[0].pdf?.name).toBe("plan.pdf");
    expect(result.items[1].pdf).toBeNull();
  });

  test("a post without roadblocks needs at least one announcement", () => {
    expect(postProblem(postFormData([]))).toBe("Add at least one announcement.");
    expect(postProblem(new FormData())).toBe("Add at least one announcement.");
  });

  test("a post with roadblocks may go without an announcement (the switch in the Post tab)", () => {
    expect(parsePost(postFormData([]), 1)).toEqual({ ok: true, items: [] });
  });

  test("but a form that does not say how many announcements it has is refused", () => {
    expect(postProblem(new FormData(), 1)).toBe("Add at least one announcement.");
  });

  test("a post can have at most 5 announcements", () => {
    expect(MAX_POST_ANNOUNCEMENTS).toBe(5);
    expect(postProblem(postFormData(Array(5).fill(second)))).toBeNull();
    expect(postProblem(postFormData(Array(6).fill(second)))).toBe("A post can have at most 5 announcements.");
  });

  test("a count that is not a whole number is refused", () => {
    for (const bad of ["abc", "1.5", "-1", "", " "]) {
      const form = postFormData([second]);
      form.set("count", bad);
      expect(postProblem(form, 1)).toBe("Add at least one announcement.");
    }
  });

  test("each announcement is checked with the same rules, and the message says which one", () => {
    expect(postProblem(postFormData([second, { ...second, title: "Hi" }]))).toBe("Announcement 2: Title needs at least 5 characters.");
  });

  test("a text sent where a PDF belongs is refused", () => {
    const form = postFormData([second]);
    form.set("0.pdf", "not a file");
    expect(postProblem(form)).toBe("Announcement 1: That file is not a PDF.");
  });

  test("only the announcements counted are read; extra fields are ignored", () => {
    const form = postFormData([second]);
    form.set("1.title", "Sneaked in");
    const result = parsePost(form, 0);
    expect(result.ok && result.items.length).toBe(1);
  });

  test("all PDFs in one post together can be 4 MB at most", () => {
    const big = { ...second, pdfFile: pdf("a.pdf", 2.5 * MB) };
    expect(postProblem(postFormData([{ ...second, pdfFile: pdf("a.pdf", 2 * MB) }, { ...second, pdfFile: pdf("b.pdf", 2 * MB) }]))).toBeNull();
    expect(postProblem(postFormData([big, { ...big, pdfFile: pdf("b.pdf", 2.5 * MB) }]))).toBe(
      "The PDFs in one post can be 4 MB in total. Publish the extra one from the Announcements page.",
    );
  });
});

describe("postSizeProblem: the Post tab checks before adding a draft to the post", () => {
  const MB = 1024 * 1024;
  const withPdf = (size: number) => ({ pdfFile: { size } });

  test("a draft fits when the post stays within 5 announcements and 4 MB of PDFs", () => {
    expect(postSizeProblem([withPdf(1 * MB), {}, withPdf(3 * MB)])).toBeNull();
  });

  test("the sixth draft does not fit", () => {
    expect(postSizeProblem(Array(6).fill({}))).toEqual({ message: "A post can have at most 5 announcements." });
  });

  test("a PDF that takes the post over 4 MB does not fit, and the message belongs to the PDF", () => {
    expect(postSizeProblem([withPdf(3 * MB), withPdf(1.5 * MB)])).toEqual({
      message: "The PDFs in one post can be 4 MB in total. Publish the extra one from the Announcements page.",
      field: "pdf",
    });
  });
});
