const assert = require("node:assert/strict");
const fs = require("node:fs");

const html = fs.readFileSync("index.html", "utf8");
const start = html.indexOf("async function syncCloudData(){");
const end = html.indexOf("\nconst marketColorPalette=", start);
assert.ok(start >= 0 && end > start, "syncCloudData must exist in index.html");
const source = html.slice(start, end);

const bookingId = "11111111-1111-4111-8111-111111111111";
const session = { id: "session-1", capacity: 4 };
const localBooking = {
  id: bookingId,
  date: "2027-01-03",
  venue: "奇岩",
  vendor: "測試攤商",
  status: "unpaid",
  paid: false,
  note: "本機修改",
  fee: 100,
  slot: 1,
  color: null,
};
const baseline = {
  date: localBooking.date,
  venue: localBooking.venue,
  vendor: localBooking.vendor,
  status: localBooking.status,
  note: "原備註",
  fee: localBooking.fee,
  slot: localBooking.slot,
  color: null,
  version: 3,
};

function createHarness({ updateResult, remoteResult }) {
  const calls = [];
  const status = new Map();
  const storage = new Map();
  const sb = {
    from(table) {
      return {
        select(columns) {
          const query = { table, action: "select", columns, filters: [] };
          calls.push(query);
          return builder(query);
        },
        update(payload) {
          const query = { table, action: "update", payload, filters: [] };
          calls.push(query);
          return builder(query);
        },
      };
    },
  };
  function resultFor(query) {
    if (query.action === "update") return updateResult;
    if (query.filters.some(([key]) => key === "session_id")) {
      return { data: [{ id: bookingId, slot_number: 1 }], error: null };
    }
    return remoteResult;
  }
  function builder(query) {
    return {
      eq(key, value) {
        query.filters.push([key, value]);
        return this;
      },
      select(columns) {
        query.returning = columns;
        return this;
      },
      maybeSingle() {
        return Promise.resolve(resultFor(query));
      },
      then(resolve, reject) {
        return Promise.resolve(resultFor(query)).then(resolve, reject);
      },
    };
  }

  const values = {
    sb,
    $: (id) => {
      if (!status.has(id)) status.set(id, { textContent: "" });
      return status.get(id);
    },
    navigator: { onLine: true },
    localStorage: { setItem: (key, value) => storage.set(key, value) },
    data: [structuredClone(localBooking)],
    rates: [],
    V: [["奇岩", 4, 100, 100]],
    cloudReady: true,
    cloudSyncBusy: false,
    cloudSyncAgain: false,
    pendingCapacityChanges: [],
    pendingMarketSort: null,
    pendingMarketCreates: [],
    pendingMarketRemovals: [],
    cloudSessionsByVenue: new Map([["奇岩", session]]),
    cloudUnverifiedLocalBookingIds: new Set(),
    cloudBookingBaseline: new Map([[bookingId, structuredClone(baseline)]]),
    cloudRateBaseline: new Map(),
    cloudRateIdsBySession: new Map(),
    cloudKnownBookingIds: new Set([bookingId]),
    cloudBookingSlots: new Map([[bookingId, 1]]),
    cloudUserId: "owner-test",
    pendingBookingDeletes: new Set(),
    cloudRefreshPending: false,
    scheduleCloudRefresh: () => {},
    migrationUuid: async (value) => value,
  };
  const names = Object.keys(values);
  const runtime = new Function(...names, `${source}; return { run: syncCloudData, state: () => ({ cloudBookingBaseline, cloudSyncBusy }) };`)(
    ...Object.values(values),
  );
  return { ...runtime, calls, status, storage };
}

async function testConflictDoesNotAdvanceBaseline() {
  const harness = createHarness({
    updateResult: { data: null, error: null },
    remoteResult: {
      data: { ...baseline, id: bookingId, session_id: session.id, booking_date: baseline.date, slot_number: 1, rent_amount: 100, payment_status: "unpaid", notes: "另一裝置的修改", vendor_name_snapshot: baseline.vendor, color_override: null },
      error: null,
    },
  });

  await harness.run();

  assert.equal(harness.calls.filter((call) => call.action === "update").length, 1);
  assert.equal(harness.state().cloudBookingBaseline.get(bookingId).note, baseline.note);
  assert.equal(harness.state().cloudBookingBaseline.get(bookingId).version, baseline.version);
  assert.match(harness.status.get("cloudSyncStatus").textContent, /資料衝突/);
  assert.equal(harness.state().cloudSyncBusy, false);
}

async function testConfirmedUpdateAdvancesBaseline() {
  const harness = createHarness({
    updateResult: { data: { id: bookingId, version: 4 }, error: null },
    remoteResult: { data: null, error: null },
  });

  await harness.run();

  assert.equal(harness.calls.filter((call) => call.action === "update").length, 1);
  assert.equal(harness.state().cloudBookingBaseline.get(bookingId).note, localBooking.note);
  assert.equal(harness.state().cloudBookingBaseline.get(bookingId).version, 4);
  assert.match(harness.status.get("cloudSyncStatus").textContent, /雲端同步完成/);
  assert.equal(harness.state().cloudSyncBusy, false);
}

function testRealtimeChannelReconnectsAfterError() {
  const realtimeStart = html.indexOf("function subscribeCloudChanges(){");
  const realtimeEnd = html.indexOf("\ndocument.addEventListener(\"visibilitychange\"", realtimeStart);
  assert.ok(realtimeStart >= 0 && realtimeEnd > realtimeStart, "subscribeCloudChanges must exist in index.html");
  const realtimeSource = html.slice(realtimeStart, realtimeEnd);
  const channels = [];
  const timers = [];
  const status = new Map();
  const sb = {
    channel(name) {
      const channel = {
        name,
        on() { return this; },
        subscribe(callback) { this.callback = callback; return this; },
      };
      channels.push(channel);
      return channel;
    },
    removeChannel() {},
  };
  const $ = (id) => {
    if (!status.has(id)) status.set(id, { textContent: "" });
    return status.get(id);
  };
  const runtime = new Function(
    "sb", "$", "cloudReady", "cloudUserId", "cloudRealtimeChannel", "cloudRefreshPending",
    "cloudLastRealtimeEventAt", "cloudLastRealtimeKind", "cloudRealtimeReconnectTimer", "navigator",
    "setTimeout", "clearTimeout",
    `${realtimeSource}; return { subscribeCloudChanges };`,
  )(
    sb, $, true, "owner-test", null, false, 0, "", null, { onLine: true },
    (callback, delay) => { const timer = { callback, delay }; timers.push(timer); return timer; },
    () => {},
  );

  runtime.subscribeCloudChanges();
  assert.equal(channels.length, 1);
  channels[0].callback("CHANNEL_ERROR", { message: "mock disconnect" });
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delay, 10000);
  timers[0].callback();
  assert.equal(channels.length, 2, "a transient Realtime error should create a replacement subscription");
  assert.match(status.get("cloudRealtimeDiagnostic").textContent, /連線成功|連線失敗/);
}

(async () => {
  await testConflictDoesNotAdvanceBaseline();
  await testConfirmedUpdateAdvancesBaseline();
  testRealtimeChannelReconnectsAfterError();
  console.log("Online sync and Realtime guard tests passed (3 cases).");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

