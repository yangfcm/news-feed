import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeEntities, durationToSeconds, excerpt, htmlToText, isoSeconds, parseDate } from "../src/text.ts";

describe("decodeEntities", () => {
  it("decodes named and numeric entities, and leaves unknown ones", () => {
    assert.equal(decodeEntities("A &amp; B &#8217; &#x4E2D; &unknown;"), "A & B ’ 中 &unknown;");
  });
});

describe("htmlToText", () => {
  it("keeps paragraphs apart and drops scripts", () => {
    assert.deepEqual(htmlToText("<p>One</p><p>Two</p><script>alert(1)</script>"), { text: "One\n\nTwo", image: null });
  });
  it("adds no space where an inline tag was, in English or Chinese", () => {
    assert.equal(htmlToText("本杂志<a href='/'>开源</a>，欢迎").text, "本杂志开源，欢迎");
    assert.equal(htmlToText("a <em>great</em> piece").text, "a great piece");
  });
});

describe("excerpt", () => {
  it("leaves a short text whole, on one line", () => {
    assert.equal(excerpt("Line one\nline two"), "Line one line two");
  });
  it("cuts English at a space", () => {
    assert.equal(excerpt("The quick brown fox jumps", 12), "The quick…");
  });
  it("cuts Chinese at the limit", () => {
    assert.equal(excerpt("这里记录每周值得分享的科技内容", 6), "这里记录每周…");
  });
  it("never splits an emoji", () => {
    assert.equal(excerpt("🎉🎉🎉🎉", 2), "🎉🎉…");
  });
  it("is null for no text", () => {
    assert.equal(excerpt("   "), null);
  });
});

describe("durationToSeconds", () => {
  it("reads every spelling", () => {
    assert.deepEqual(["875", "14:35", "1:02:03", "PT14M35S", "", "soon"].map(durationToSeconds), [875, 875, 3723, 875, null, null]);
  });
});

describe("dates", () => {
  it("reads RFC 822 and ISO 8601, and a space instead of the T", () => {
    assert.equal(isoSeconds(parseDate("Tue, 29 Dec 2026 09:00:00 +1100")!), "2026-12-28T22:00:00Z");
    assert.equal(isoSeconds(parseDate("2026-12-29T09:00:00.123Z")!), "2026-12-29T09:00:00Z");
    assert.equal(isoSeconds(parseDate("2026-10-28 16:00:00+11:00")!), "2026-10-28T05:00:00Z");
    assert.equal(parseDate("not a date"), null);
  });
});
