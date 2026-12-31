import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Supabase Edge Function: AI natural-language schedule parsing.
// The OpenAI key is read only from server-side Supabase secrets.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const allowedVenues = [
  "奇岩", "唭哩岸早餐", "唭哩岸晚餐",
  "芝山", "天母午餐", "天母晚餐", "東新", "直敬",
];

const schema = {
  type: "object",
  properties: {
    entries: {
      type: "array",
      items: {
        type: "object",
        properties: {
          date: { type: "string", description: "排班日期，格式 YYYY-MM-DD；無法判斷時填空字串" },
          venue: { type: "string", description: "必須是提供的場次名稱；無法判斷時填空字串" },
          vendors: { type: "array", items: { type: "string" } },
        },
        required: ["date", "venue", "vendors"],
        additionalProperties: false,
      },
    },
    questions: { type: "array", items: { type: "string" } },
    notes: { type: "array", items: { type: "string" } },
  },
  required: ["entries", "questions", "notes"],
  additionalProperties: false,
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    // Enforce Owner access here as well as at the database layer. This keeps
    // the AI endpoint protected even if the deployed function's JWT setting
    // is accidentally relaxed.
    const authorization = req.headers.get("Authorization") || "";
    const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
    if (!tokenMatch) return json({ error: "請先登入市集管家再使用 AI 排班。" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !supabaseAnonKey) {
      return json({ error: "伺服器尚未完成 Supabase 驗證設定。" }, 500);
    }

    const authClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${tokenMatch[1]}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: userError } = await authClient.auth.getUser(tokenMatch[1]);
    if (userError || !user) return json({ error: "登入已失效，請重新登入後再試。" }, 401);

    const { data: profile, error: profileError } = await authClient
      .from("profiles")
      .select("role,is_active")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError || !profile || profile.is_active !== true || profile.role !== "owner") {
      return json({ error: "目前帳號沒有使用 AI 排班的權限。" }, 403);
    }

    const apiKey = Deno.env.get("OPENAI_API_KEY");
    if (!apiKey) return json({ error: "伺服器尚未設定 OPENAI_API_KEY。" }, 500);

    // Bound request parsing before JSON decoding. A Content-Length check alone
    // is insufficient because clients may omit it or send a streamed body.
    const maxRequestBytes = 8 * 1024 * 1024;
    const contentLength = req.headers.get("Content-Length");
    if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > maxRequestBytes) {
      return json({ error: "請求內容太大，請縮小圖片或分批輸入。" }, 413);
    }
    if (!req.body) return json({ error: "請求格式不正確，請重新整理後再試。" }, 400);

    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maxRequestBytes) {
          await reader.cancel();
          return json({ error: "請求內容太大，請縮小圖片或分批輸入。" }, 413);
        }
        chunks.push(value);
      }
    } catch {
      return json({ error: "請求內容讀取失敗，請重新整理後再試。" }, 400);
    } finally {
      reader.releaseLock();
    }

    const requestBytes = new Uint8Array(totalBytes);
    let requestOffset = 0;
    for (const chunk of chunks) {
      requestBytes.set(chunk, requestOffset);
      requestOffset += chunk.byteLength;
    }

    let body: any;
    try {
      body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(requestBytes));
    } catch {
      return json({ error: "請求格式不正確，請重新整理後再試。" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "請求內容格式不正確，請重新整理後再試。" }, 400);
    }
    // Validate optional request fields before coercion. Silently stringifying
    // objects or dropping malformed venue entries can hide client bugs.
    if (
      (body.transcript !== undefined && typeof body.transcript !== "string") ||
      (body.image !== undefined && body.image !== null && typeof body.image !== "string") ||
      typeof body.today !== "string" ||
      (body.venues !== undefined &&
        (!Array.isArray(body.venues) || !body.venues.every((venue: unknown) => typeof venue === "string")))
    ) {
      return json({ error: "請求欄位格式不正確，請重新整理後再試。" }, 400);
    }
    const transcript = (body.transcript ?? "").trim();
    const image = typeof body.image === "string" ? body.image : "";
    const today = body.today;
    const venues = Array.isArray(body.venues)
      ? body.venues.filter((venue: string) => allowedVenues.includes(venue))
      : allowedVenues;

    if ((!transcript && !image) || transcript.length > 1200) {
      return json({ error: "請輸入排班內容或上傳排班截圖（文字最多 1200 字）。" }, 400);
    }
    if (image && (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 7_000_000)) {
      return json({ error: "圖片格式不支援或檔案太大，請使用 5MB 以下的 PNG、JPG 或 WebP 截圖。" }, 400);
    }
    const todayDate = /^\d{4}-\d{2}-\d{2}$/.test(today)
      ? new Date(today + "T00:00:00Z")
      : null;
    if (!todayDate || Number.isNaN(todayDate.getTime()) || todayDate.toISOString().slice(0, 10) !== today) {
      return json({ error: "缺少有效的台灣當地日期，請重新整理後再試。" }, 400);
    }
    if (!venues.length) return json({ error: "目前沒有可用場次清單。" }, 400);

    const systemPrompt = `你是台灣餐車市集的排班助理。你的工作是把使用者的口語指令轉成排班草稿，不可自行新增或猜測攤商名稱。
今天日期（台灣時間）：${today}。
可用場次（只能從此清單選擇）：${venues.join("、")}。
規則：
1. 理解繁體中文口語、錯字、語音辨識常見同音字；只有在高度確定時才修正，否則提出問題。
2. 支援一次安排多個日期、多個場次；若語句清楚，拆成多筆 entries。
3. 「明天、後天、下週一、本週五」等相對日期，以今天為基準，台灣時區 Asia/Taipei 計算。
4. 若未提供日期、場次或攤商，或日期／場次有歧義，不可猜。將缺少資訊寫在 questions，相關 entry 欄位填空字串或 vendors 空陣列。
5. 不要把日期、場次名稱、指令用語當成攤商名稱。保留攤商原本完整名稱；按使用者的分隔方式拆分。
6. 不要假設「下午」等於天母午餐或晚餐；若無法唯一對應場次，提出問題。
7. 「唭哩岸」只有早餐與晚餐兩個可排班場次；若使用者只說「唭哩岸」而未說早餐或晚餐，必須在 questions 詢問，不可建立或猜測一般場。
8. 使用者可能提供截圖：請從圖片辨識日期、攤商名稱，以及攤商所在的列／欄／區塊所對應的場次；依版面關係將每個攤商放入正確場次，不可只把圖片中出現的場次名稱全部套用到所有攤商。
9. 若截圖有多個日期欄，逐欄辨識日期；若有多個場次列，逐列辨識場次；依攤商文字所在儲存格配對。
10. 若日期、場次或攤商文字模糊、被遮住、無法確定歸屬，請在 questions 說明需要確認的項目，不可猜測。
11. 若圖片同時有文字指令，合併理解，但文字指令與圖片內容衝突時，提出問題。
12. 只輸出符合指定 JSON schema 的資料。`;

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.1,
        max_tokens: 1200,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: [ ...(transcript ? [{ type: "text", text: transcript }] : [{ type: "text", text: "請辨識這張排班截圖，依照日期欄與場次列的對應關係整理每筆攤商。" }]), ...(image ? [{ type: "image_url", image_url: { url: image, detail: "high" } }] : [])] },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name: "market_schedule_draft", strict: true, schema },
        },
      }),
    });

    let payload: any;
    try {
      payload = await response.json();
    } catch {
      // A proxy or upstream outage may return HTML or an empty body. Treat it
      // as an upstream failure instead of leaking a JSON parse exception as 500.
      return json({ error: "AI 服務暫時無法讀取回應，請稍後再試。" }, 502);
    }
    if (!response.ok) {
      // Upstream error text is untrusted. Keep a short, single-line diagnostic
      // for the owner without forwarding arbitrarily large or control-rich data.
      const upstreamMessage = payload?.error?.message;
      const message = typeof upstreamMessage === "string"
        ? upstreamMessage.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 300)
        : "";
      return json(
        { error: message || "OpenAI API 呼叫失敗，請稍後再試。" },
        response.status === 429 ? 429 : 502,
      );
    }
    const choice = payload?.choices?.[0];
    const message = choice?.message;
    if (message?.refusal) return json({ error: "AI 無法處理這段指令，請換個方式描述。" }, 422);
    const content = message?.content;
    if (typeof content !== "string" || !content.trim()) {
      return json({ error: "AI 沒有回傳可用的排班結果，請再試一次。" }, 502);
    }
    if (choice?.finish_reason === "length") {
      return json({ error: "排班內容較長，AI 回應被截斷，請分批輸入。" }, 422);
    }

    // Be defensive: accept a single JSON object even if the provider adds
    // whitespace or a trailing explanation outside the structured response.
    const start = content.indexOf("{");
    if (start < 0) return json({ error: "AI 回傳格式不正確，請再試一次。" }, 502);
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let i = start; i < content.length; i++) {
      const ch = content[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) { end = i + 1; break; }
      }
    }
    if (end < 0) return json({ error: "AI 回傳的 JSON 不完整，請再試一次。" }, 502);
    let parsed: any;
    try {
      parsed = JSON.parse(content.slice(start, end));
    } catch {
      return json({ error: "AI 回傳格式無法解析，請再試一次。" }, 502);
    }
    if (!parsed || !Array.isArray(parsed.entries)) {
      return json({ error: "AI 回傳資料缺少排班清單，請再試一次。" }, 502);
    }
    // Structured Outputs should enforce this shape, but validate again at the
    // trust boundary so malformed provider data cannot become a misleading draft.
    const isRecord = (value: unknown): value is Record<string, unknown> =>
      !!value && typeof value === "object" && !Array.isArray(value);
    if (
      parsed.entries.length > 100 ||
      !Array.isArray(parsed.questions) ||
      !Array.isArray(parsed.notes) ||
      !parsed.questions.every((item: unknown) => typeof item === "string") ||
      !parsed.notes.every((item: unknown) => typeof item === "string") ||
      !parsed.entries.every((entry: unknown) =>
        isRecord(entry) &&
        typeof entry.date === "string" &&
        typeof entry.venue === "string" &&
        Array.isArray(entry.vendors) &&
        entry.vendors.every((vendor: unknown) => typeof vendor === "string")
      )
    ) {
      return json({ error: "AI 回傳資料格式不正確，請重新辨識或分批輸入。" }, 502);
    }
    const cleanEntries = parsed.entries.map((entry: any) => {
      const venue = venues.includes(entry.venue) ? entry.venue : "";
      const dateCandidate = entry.date;
      const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(dateCandidate) ? new Date(dateCandidate + "T12:00:00Z") : null;
      const date = parsedDate && !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === dateCandidate ? dateCandidate : "";
      // Preserve repeated names so the frontend can flag possible duplicate
      // recognition instead of silently hiding it before the user reviews the draft.
      const vendors = entry.vendors
        .map((x: string) => x.trim()).filter((x: string) => x && x.length <= 80);
      return { date, venue, vendors };
    });
    const questions = parsed.questions.slice(0, 8);
    const notes = parsed.notes.slice(0, 8);
    return json({ entries: cleanEntries, questions, notes });
  } catch (error) {
    // Do not expose database, provider, or runtime exception details to clients.
    // Keep diagnostics in the server-side function logs only.
    console.error("[ai-schedule-assistant] Unhandled request failure", error);
    return json({ error: "AI 排班暫時無法處理，請稍後再試。" }, 500);
  }
});
