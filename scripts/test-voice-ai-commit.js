const assert = require("node:assert/strict");
const fs = require("node:fs");

const html = fs.readFileSync("index.html", "utf8");
const start = html.indexOf("function voiceAICommit(){");
const end = html.indexOf("\nwindow.__marketVoiceAIParse", start);
assert.ok(start >= 0 && end > start, "voiceAICommit must exist in index.html");
const source = html.slice(start, end);

function runCommit(entries, options = {}) {
  const messages = [];
  const confirmations = [];
  let saves = 0;
  const data = options.data ?? [];
  const venues = options.venues ?? [["奇岩", 7]];
  const commit = new Function(
    "voiceAIEntries", "location", "voiceStatus", "V", "data",
    "fee", "save", "monday", "$", "draw", "confirm", "voiceIsoDate", "iso",
    `return (${source});`,
  )(
    entries,
    { hostname: "localhost" },
    (message) => messages.push(message),
    venues,
    data,
    () => 0,
    () => { saves++; return true; },
    () => "",
    () => ({ value: "" }),
    () => {},
    (message) => { confirmations.push(String(message)); return options.confirm ?? true; },
    (year, month, day) => {
      const date = new Date(year, month - 1, day, 12);
      if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
      return [year, String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
    },
    (date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-"),
  );
  const handled = commit();
  return { handled, messages, confirmations, saves };
}

const date = "2026-12-31";
const vendor = (name) => ({ date, venue: "奇岩", vendors: [name] });

{
  const result = runCommit([vendor("甲攤"), vendor("乙攤")]);
  assert.equal(result.handled, true);
  assert.equal(result.saves, 0, "duplicate date/venue blocks must not save");
  assert.match(result.messages[0], /資料不完整或格式不正確/);
}

{
  const result = runCommit([{ date, venue: "奇岩", vendors: ["甲攤", "甲攤"] }]);
  assert.equal(result.saves, 0, "duplicate vendor names within a session must not save");
  assert.match(result.messages[0], /資料不完整或格式不正確/);
}

{
  const result = runCommit([{ date: "2026-02-31", venue: "奇岩", vendors: ["甲攤"] }]);
  assert.equal(result.saves, 0, "impossible dates must not save");
  assert.match(result.messages[0], /資料不完整或格式不正確/);
}

{
  const result = runCommit([{ date, venue: "奇岩", vendors: Array.from({ length: 8 }, (_, i) => `攤商${i + 1}`) }]);
  assert.equal(result.saves, 0, "plans exceeding venue capacity must not save");
  assert.match(result.messages[0], /空位不足/);
}

{
  const result = runCommit(
    [{ date, venue: "奇岩", vendors: ["新攤商"] }],
    { data: [{ date, venue: "奇岩", slot: 1, vendor: "既有攤商" }] },
  );
  assert.equal(result.saves, 1, "a valid plan within remaining capacity should reach save");
}

{
  const result = runCommit(
    [{ date, venue: "奇岩", vendors: ["新攤商"] }],
    { data: [{ date, venue: "奇岩", slot: 8, vendor: "異常既有攤商" }] },
  );
  assert.equal(result.saves, 0, "existing slots outside venue capacity must block the whole plan");
  assert.match(result.messages[0], /現有攤位編號有異常或重複/);
}

{
  const result = runCommit(
    [{ date, venue: "奇岩", vendors: ["新攤商"] }],
    { data: [
      { date, venue: "奇岩", slot: 2, vendor: "既有攤商甲" },
      { date, venue: "奇岩", slot: 2, vendor: "既有攤商乙" },
    ] },
  );
  assert.equal(result.saves, 0, "duplicate existing slots must block the whole plan");
  assert.match(result.messages[0], /現有攤位編號有異常或重複/);
}

{
  const result = runCommit(
    [{ date, venue: "奇岩", vendors: ["已排班攤商"] }],
    {
      data: [{ date, venue: "奇岩", slot: 1, vendor: "已排班攤商" }],
      confirm: false,
    },
  );
  assert.equal(result.saves, 0, "declining the same-day duplicate warning must cancel the write");
}



{
  const result = runCommit(
    [{ date, venue: "奇岩", vendors: ["甲攤", "甲攤"] }],
  );
  assert.equal(result.saves, 0, "case-insensitive duplicate names in one session must not save");
  assert.match(result.messages[0], /資料不完整或格式不正確/);
}

{
  const result = runCommit(
    [{ date, venue: "奇岩", vendors: ["x".repeat(81)] }],
  );
  assert.equal(result.saves, 0, "vendor names over the 80-character limit must not save");
  assert.match(result.messages[0], /資料不完整或格式不正確/);
}

{
  const result = runCommit(
    [
      { date, venue: "奇岩", vendors: ["同日攤商"] },
      { date, venue: "芝山", vendors: ["同日攤商"] },
    ],
    { venues: [["奇岩", 7], ["芝山", 4]], confirm: false },
  );
  assert.equal(result.saves, 0, "declining a same-day cross-session duplicate warning must cancel the whole plan");
  assert.equal(result.handled, true, "declining a duplicate warning should be handled without saving");
  assert.equal(result.confirmations.length, 1, "cross-session same-day duplicates must show a confirmation warning");
  assert.match(result.confirmations[0], /本次辨識結果重複/);
}

{
  const result = runCommit(
    [
      { date, venue: "奇岩", vendors: ["同日攤商"] },
      { date, venue: "芝山", vendors: ["同日攤商"] },
    ],
    { venues: [["奇岩", 7], ["芝山", 4]], confirm: true },
  );
  assert.equal(result.handled, true, "accepting a same-day cross-session duplicate warning should continue");
  assert.equal(result.confirmations.length, 1, "accepted cross-session duplicates must still show a warning");
  assert.match(result.confirmations[0], /本次辨識結果重複/);
  assert.equal(result.saves, 1, "accepting the warning should save the complete plan once");
}

console.log("AI commit guard tests passed (12 cases).");
