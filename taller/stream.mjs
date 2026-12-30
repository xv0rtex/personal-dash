// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Generado desde src/lib/server/cli-stream.ts (mismo código, sin tipos): lee el stream-json de Claude Code
// y lo convierte en pasos legibles («Leyendo ventas.xlsx», «Ejecutando: python3…»).
const MAX_STEPS = 400;
const base = (p) => String(p ?? "").split(/[\\/]/).pop() || String(p ?? "");
const short = (s, n = 90) => s.length > n ? `${s.slice(0, n - 1).trimEnd()}\u2026` : s;
function describeTool(name, input, cwd = "") {
  const rel = (p) => {
    const s = String(p ?? "");
    return cwd && s.startsWith(cwd) ? s.slice(cwd.length).replace(/^\/+/, "") || "." : s;
  };
  switch (name) {
    case "Bash": {
      const cmd = String(input.command ?? "");
      const desc = String(input.description ?? "").trim();
      return { t: desc ? short(desc) : `Ejecutando: ${short(cmd, 70)}`, i: "bash", d: short(cmd, 600) };
    }
    case "Read":
      return { t: `Leyendo ${base(input.file_path)}`, i: "read", d: rel(input.file_path) };
    case "Write":
      return { t: `Escribiendo ${base(input.file_path)}`, i: "write", d: rel(input.file_path) };
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return { t: `Editando ${base(input.file_path ?? input.notebook_path)}`, i: "write", d: rel(input.file_path ?? input.notebook_path) };
    case "Glob":
      return { t: `Buscando archivos ${short(String(input.pattern ?? ""), 50)}`, i: "search" };
    case "Grep":
      return { t: `Buscando \xAB${short(String(input.pattern ?? ""), 50)}\xBB`, i: "search" };
    case "WebSearch":
      return { t: `Buscando en internet: ${short(String(input.query ?? ""), 70)}`, i: "web" };
    case "WebFetch": {
      let host = String(input.url ?? "");
      try {
        host = new URL(host).hostname.replace(/^www\./, "");
      } catch {
      }
      return { t: `Leyendo ${host}`, i: "web", d: String(input.url ?? "") };
    }
    case "TodoWrite":
      return { t: "Actualizando la lista de tareas", i: "todo" };
    case "Task":
    case "Agent":
      return { t: `Subagente: ${short(String(input.description ?? input.prompt ?? ""), 70)}`, i: "agent" };
    case "StructuredOutput":
      return { t: "Preparando la respuesta", i: "tool" };
    default:
      return { t: `Usando ${name.replace(/^mcp__[^_]+__/, "")}`, i: "tool" };
  }
}
class StreamTracker {
  progress = { steps: [], todos: null, now: null };
  result = null;
  /** Todo lo que ha ido escribiendo (por si se corta antes del final) */
  texts = [];
  /** Lo gastado de tu plan, cuando lo dice */
  onLimits;
  /** No ha podido conectar con algún servidor de herramientas */
  mcpFailed = false;
  /** Tokens por mensaje. chars: lo que ha escrito, por si se corta antes de decir cuánto ha sido */
  usage = /* @__PURE__ */ new Map();
  open = "";
  tools = /* @__PURE__ */ new Map();
  buf = "";
  t0 = Date.now();
  cwd;
  onChange;
  constructor(cwd = "", onChange) {
    this.cwd = cwd;
    this.onChange = onChange;
  }
  feed(chunk) {
    this.buf += chunk;
    let i;
    let changed = false;
    while ((i = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (line && this.line(line)) changed = true;
    }
    if (changed) this.onChange?.(this.progress);
  }
  end() {
    if (this.buf.trim()) this.line(this.buf.trim());
    this.buf = "";
  }
  /** Tokens de lo que llevaba (si se ha cortado antes del resultado final) */
  partialUsage() {
    const by = /* @__PURE__ */ new Map();
    for (const { model, u, chars } of this.usage.values()) {
      const r = by.get(model) ?? { model, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      r.input += u.input_tokens ?? 0;
      r.output += Math.max(u.output_tokens ?? 0, Math.ceil(chars / 4));
      r.cacheRead += u.cache_read_input_tokens ?? 0;
      r.cacheWrite += u.cache_creation_input_tokens ?? 0;
      by.set(model, r);
    }
    return [...by.values()];
  }
  /** Con --include-partial-messages: lo escrito de verdad en cada mensaje llega al final, en message_delta */
  partial(e, id) {
    if (e?.type === "message_start" && e.message?.id) {
      this.open = String(e.message.id);
      this.usage.set(this.open, { model: e.message.model ?? "claude", u: { ...e.message.usage }, chars: 0 });
      return;
    }
    const m = this.usage.get(id || this.open);
    if (!m) return;
    if (e?.type === "content_block_delta") m.chars += String(e.delta?.text ?? e.delta?.thinking ?? e.delta?.partial_json ?? "").length;
    if (e?.type === "message_delta" && e.usage) {
      m.u = { ...m.u, ...Object.fromEntries(Object.entries(e.usage).filter(([, v]) => typeof v === "number")) };
      m.chars = 0;
    }
  }
  /** Lo gastado, con la forma de modelUsage: lo que da Claude Code al terminar o, si se ha cortado, lo que llevaba */
  spent() {
    const done = this.result?.modelUsage;
    if (done && Object.keys(done).length) return done;
    const part = this.partialUsage();
    return part.length ? Object.fromEntries(part.map((u) => [u.model, { inputTokens: u.input, outputTokens: u.output, cacheReadInputTokens: u.cacheRead, cacheCreationInputTokens: u.cacheWrite }])) : null;
  }
  push(s) {
    const steps = this.progress.steps;
    if (steps.length >= MAX_STEPS) steps.splice(1, steps.length - MAX_STEPS + 1);
    steps.push({ ...s, s: Math.round((Date.now() - this.t0) / 1e3) });
    return steps.length - 1;
  }
  line(line) {
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      return false;
    }
    if (ev.type === "result") {
      this.result = ev;
      this.progress.now = null;
      return true;
    }
    if (ev.type === "stream_event") {
      this.partial(ev.event, String(ev.api_message_id ?? ""));
      return false;
    }
    if (ev.type === "rate_limit_event") {
      this.onLimits?.(ev.rate_limit_info);
      return false;
    }
    if (ev.type === "system" && ev.subtype === "init") {
      const servers = Array.isArray(ev.mcp_servers) ? ev.mcp_servers : [];
      this.mcpFailed = servers.some((x) => x.status !== "connected" && x.status !== "pending");
      return false;
    }
    const msg = ev.message;
    if (!msg || !Array.isArray(msg.content)) return false;
    const sub = !!ev.parent_tool_use_id;
    if (ev.type === "assistant") {
      if (msg.id && msg.usage && !this.usage.has(msg.id)) this.usage.set(msg.id, { model: msg.model ?? "claude", u: msg.usage, chars: 0 });
      if (sub) return false;
      let changed = false;
      for (const b of msg.content) {
        if (b.type === "text" && String(b.text ?? "").trim()) {
          const t = String(b.text).trim();
          this.texts.push(t);
          this.push({ k: "text", t: short(t.replace(/\s+/g, " "), 400) });
          changed = true;
        } else if (b.type === "thinking" && String(b.thinking ?? "").trim()) {
          this.push({ k: "think", t: short(String(b.thinking).replace(/\s+/g, " "), 500) });
          changed = true;
        } else if (b.type === "tool_use") {
          const input = b.input ?? {};
          const name = String(b.name ?? "");
          if (name === "TodoWrite" && Array.isArray(input.todos)) {
            this.progress.todos = input.todos.slice(0, 40).map((x) => ({ content: String(x.content ?? ""), status: x.status, activeForm: x.activeForm }));
            const cur = this.progress.todos.find((x) => x.status === "in_progress");
            if (cur) this.progress.now = cur.activeForm || cur.content;
            changed = true;
            continue;
          }
          const d = describeTool(name, input, this.cwd);
          const idx = this.push({ k: "tool", ...d });
          if (b.id) this.tools.set(String(b.id), idx);
          this.progress.now = d.t;
          changed = true;
        }
      }
      return changed;
    }
    if (ev.type === "user" && !sub) {
      let changed = false;
      for (const b of msg.content) {
        if (b.type !== "tool_result" || !b.is_error) continue;
        const idx = this.tools.get(String(b.tool_use_id));
        if (idx !== void 0 && this.progress.steps[idx]) {
          this.progress.steps[idx].err = true;
          changed = true;
        }
      }
      return changed;
    }
    return false;
  }
}
export {
  StreamTracker,
  describeTool
};
