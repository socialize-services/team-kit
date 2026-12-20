import { describe, expect, it } from "vitest";
import { formatAmount, formatQAR, lineTotal, qarInWords, qarInWordsAr, round2 } from "./money.js";
import { COUNTRIES, digits, format, parse, whatsappLink } from "./phone.js";
import { jobFinished, watched } from "./cron.js";
import * as sentryAlias from "./sentry.js";
import { render } from "./telegram.js";
import { digitsOnly, sendTemplate } from "./whatsapp.js";

describe("money", () => {
  it("rounds without a floating-point tail", () => {
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(round2(1.005)).toBe(1.01);
    expect(round2(2.675)).toBe(2.68);
  });

  it("prints riyals the way a paper does", () => {
    expect(formatQAR(1250)).toBe("QAR 1,250.00");
    expect(formatQAR(0)).toBe("QAR 0.00");
    expect(formatAmount(99.5)).toBe("99.50");
  });

  it("says the amount out loud", () => {
    expect(qarInWords(1250)).toBe(
      "Qatari Riyals One Thousand Two Hundred Fifty Only",
    );
    expect(qarInWords(0)).toBe("Qatari Riyals Zero Only");
    expect(qarInWords(15)).toBe("Qatari Riyals Fifteen Only");
    expect(qarInWords(100)).toBe("Qatari Riyals One Hundred Only");
  });

  it("carries dirhams when there are any (the riyal is 100 dirhams)", () => {
    expect(qarInWords(10.5)).toBe("Qatari Riyals Ten and Fifty Dirhams Only");
  });

  it("says the amount in Arabic, with the noun the number takes", () => {
    const ar = (n: number) => qarInWordsAr(n).replace(/^فقط /, "").replace(/ لا غير$/, "");
    expect(qarInWordsAr(1250)).toBe("فقط ألف ومائتان وخمسون ريالاً قطرياً لا غير");
    expect(ar(0)).toBe("صفر ريال قطري");
    expect(ar(1)).toBe("ريال قطري واحد");
    expect(ar(2)).toBe("ريالان قطريان");
    expect(ar(3)).toBe("ثلاثة ريالات قطرية");
    expect(ar(10)).toBe("عشرة ريالات قطرية");
    expect(ar(11)).toBe("أحد عشر ريالاً قطرياً");
    expect(ar(12)).toBe("اثنا عشر ريالاً قطرياً");
    expect(ar(25)).toBe("خمسة وعشرون ريالاً قطرياً");
    expect(ar(100)).toBe("مائة ريال قطري");
    expect(ar(103)).toBe("مائة وثلاثة ريالات قطرية");
    expect(ar(115)).toBe("مائة وخمسة عشر ريالاً قطرياً");
  });

  it("drops the dual's ن before a noun, and counts thousands the Arabic way", () => {
    const ar = (n: number) => qarInWordsAr(n).replace(/^فقط /, "").replace(/ لا غير$/, "");
    expect(ar(200)).toBe("مائتا ريال قطري");
    expect(ar(1000)).toBe("ألف ريال قطري");
    expect(ar(1200)).toBe("ألف ومائتا ريال قطري");
    expect(ar(2000)).toBe("ألفا ريال قطري");
    expect(ar(2500)).toBe("ألفان وخمسمائة ريال قطري");
    expect(ar(3000)).toBe("ثلاثة آلاف ريال قطري");
    expect(ar(10000)).toBe("عشرة آلاف ريال قطري");
    expect(ar(25000)).toBe("خمسة وعشرون ألف ريال قطري");
    expect(ar(25500)).toBe("خمسة وعشرون ألفاً وخمسمائة ريال قطري");
    expect(ar(25015)).toBe("خمسة وعشرون ألفاً وخمسة عشر ريالاً قطرياً");
    expect(ar(200000)).toBe("مائتا ألف ريال قطري");
    expect(ar(1_000_000)).toBe("مليون ريال قطري");
    expect(ar(2_000_000)).toBe("مليونا ريال قطري");
    expect(ar(2_990_000)).toBe("مليونان وتسعمائة وتسعون ألف ريال قطري");
  });

  it("carries dirhams in Arabic too", () => {
    expect(qarInWordsAr(10.5)).toBe("فقط عشرة ريالات قطرية وخمسون درهماً لا غير");
    // Alone, the dirham names its country: a bare درهم reads as the UAE's.
    expect(qarInWordsAr(0.25)).toBe("فقط خمسة وعشرون درهماً قطرياً لا غير");
    expect(qarInWordsAr(0.01)).toBe("فقط درهم قطري واحد لا غير");
    expect(qarInWordsAr(1.01)).toBe("فقط ريال قطري واحد ودرهم واحد لا غير");
  });

  it("multiplies a line without drifting", () => {
    expect(lineTotal(3, 33.33)).toBe(99.99);
    expect(lineTotal(0, 500)).toBe(0);
  });
});

describe("phone", () => {
  it("keeps only digits", () => {
    expect(digits("+974 5500 0000")).toBe("97455000000");
    expect(digits("(974) 5500-0000")).toBe("97455000000");
  });

  it("splits a stored number back apart", () => {
    const parsed = parse("+97455000000");
    expect(parsed?.country.iso).toBe("QA");
    expect(parsed?.national).toBe("55000000");
  });

  it("prefers the longest dial code", () => {
    // 974 must win over 97 and 9 — a shorter match would misread Qatar.
    expect(parse("97455000000")?.country.iso).toBe("QA");
    expect(parse("13105551234")?.country.iso).toBe("US");
  });

  it("writes a Qatari number as two fours", () => {
    expect(format("97455000000")).toBe("+974 5500 0000");
  });

  it("still shows an unknown country as digits", () => {
    expect(format("99999999999")).toMatch(/^\+/);
    expect(format("")).toBe("");
  });

  it("builds a wa.me link", () => {
    expect(whatsappLink("+974 5500 0000")).toBe("https://wa.me/97455000000");
    expect(whatsappLink("97455000000", "hi there")).toContain("?text=hi%20there");
  });

  it("has no duplicate dial codes or isos", () => {
    const isos = COUNTRIES.map((c) => c.iso);
    expect(new Set(isos).size).toBe(isos.length);
  });
});

describe("telegram", () => {
  it("escapes what HTML mode would swallow", () => {
    expect(render({ chatId: "1", title: "A & B <tag>" })).toContain(
      "A &amp; B &lt;tag&gt;",
    );
  });

  it("assembles title, facts and note in order", () => {
    const text = render({
      chatId: "1",
      emoji: "💰",
      title: "Payment received",
      subtitle: "Leona Cafe",
      lines: [{ icon: "🧾", label: "Invoice", value: "INV-2026-014" }],
      note: "by Damine",
    });
    expect(text).toBe(
      "💰 <b>Payment received</b>\n<i>Leona Cafe</i>\n\n🧾  <b>Invoice</b> INV-2026-014\n\n<i>by Damine</i>",
    );
  });
});

describe("whatsapp", () => {
  it("hands Meta bare digits", () => {
    expect(digitsOnly("+974 5500 0000")).toBe("97455000000");
  });

  it("strips a number exactly as phone.digits does", () => {
    const inputs = [
      "+974 5500 0000",
      "(974) 5500-0000",
      "+97455000000",
      "97455000000",
      "13105551234",
      "99999999999",
      "",
    ];
    for (const input of inputs) {
      expect(digitsOnly(input)).toBe(digits(input));
    }
    expect(digitsOnly).toBe(digits);
  });

  it("sends the recipient to Meta as bare digits", async () => {
    let sent: { to?: string } = {};
    globalThis.fetch = (async (_url: string, init: { body?: string }) => {
      sent = JSON.parse(init.body ?? "{}");
      return new Response(JSON.stringify({ messages: [{ id: "wamid.1" }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const result = await sendTemplate({ token: "t", phoneNumberId: "1" }, "+974 5500 0000", {
      name: "doc_ready",
    });
    expect(result).toEqual({ ok: true, id: "wamid.1" });
    expect(sent.to).toBe("97455000000");
  });
});

describe("cron import paths", () => {
  it("still answers at the v2.0 import path", () => {
    expect(sentryAlias.watched).toBe(watched);
  });
});

describe("healthchecks crons", () => {
  const calls: string[] = [];
  const stub = () => {
    calls.length = 0;
    globalThis.fetch = (async (url: string) => {
      calls.push(url);
      return new Response("OK", { status: 200 });
    }) as unknown as typeof fetch;
  };
  const hc = { healthchecks: { pingKey: "pk_123" } };

  it("pings start, then success, on one run id", async () => {
    stub();
    await watched(hc, "socialize-finance-sweep", "0 5 * * *", async () => new Response(null, { status: 200 }));
    expect(calls).toHaveLength(2);
    const [start, done] = calls;
    const rid = start.match(/\?rid=([0-9a-f-]{36})$/)?.[1];
    expect(rid).toBeDefined();
    expect(start).toBe(`https://hc-ping.com/pk_123/socialize-finance-sweep/start?rid=${rid}`);
    expect(done).toBe(`https://hc-ping.com/pk_123/socialize-finance-sweep?rid=${rid}`);
  });

  it("pings /fail on a 5xx and on a throw", async () => {
    stub();
    await watched(hc, "sweep", "0 5 * * *", async () => new Response(null, { status: 503 }));
    expect(calls[1]).toMatch(/^https:\/\/hc-ping\.com\/pk_123\/sweep\/fail\?rid=/);
    stub();
    await expect(
      watched(hc, "sweep", "0 5 * * *", async () => {
        throw new Error("database is gone");
      }),
    ).rejects.toThrow("database is gone");
    expect(calls[1]).toMatch(/\/sweep\/fail\?rid=/);
  });

  it("says nothing without a ping key", async () => {
    stub();
    await watched({ healthchecks: { pingKey: " " } }, "sweep", "0 5 * * *", async () => new Response(null));
    await watched({}, "sweep", "0 5 * * *", async () => new Response(null));
    expect(calls).toHaveLength(0);
  });

  it("still reports a finish that has no run id", async () => {
    stub();
    await jobFinished(hc, "sweep", false);
    expect(calls).toEqual(["https://hc-ping.com/pk_123/sweep/fail"]);
  });

  it("never fails the job when the watcher is down", async () => {
    globalThis.fetch = (async () => {
      throw new Error("network unreachable");
    }) as unknown as typeof fetch;
    const response = await watched(hc, "sweep", "0 5 * * *", async () => new Response("done", { status: 200 }));
    expect(await response.text()).toBe("done");
  });
});
