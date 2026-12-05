// Jane — browser side: voice in/out, balloon states, conversation and result cards.
// Runs in two places with the same code:
//  - on Jane's own Node server: brain = POST /api/jane, browser speech APIs, normal downloads
//  - as a claude.ai artifact (a link for phone and PC): brain = jev-browser.js via Claude,
//    Claude dictation + voice, downloads through the artifact runtime
const $ = (s) => document.querySelector(s);
const IN_CLAUDE = typeof window.claude?.use === "function";
const cap = { dictation: null, tts: null, downloads: null };
if (IN_CLAUDE) {
  for (const name of Object.keys(cap)) {
    window.claude.use(name).then((v) => { cap[name] = v; if (name === "dictation") wireDictation(); }).catch(() => {});
  }
}
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) n.append(kid.nodeType ? kid : String(kid));
  return n;
};

/* ---------------- i18n ---------------- */
const T = {
  "pt-BR": {
    idle: "Toque no balão e fale", listening: "Estou ouvindo…", thinking: "Pensando…", speaking: "Falando…",
    placeholder: "Fale ou escreva…", emailPh: "Cole aqui o e-mail que você recebeu…",
    noMic: "Seu navegador não tem reconhecimento de voz. Use Chrome, Edge ou Safari — ou escreva.",
    micBlocked: "Microfone bloqueado. O microfone só funciona em https:// ou localhost.",
    zipNote: "(.zip)", saveFail: "Não foi possível salvar o arquivo aqui. Abra no navegador do computador.",
    hello: "Oi! Eu sou a Jane. Posso responder e-mails, criar modelos 3D para imprimir, projetar LEDs e animatrônicos, ou só conversar. O que vamos fazer?",
    copy: "Copiar", copied: "Copiado!", openMail: "Abrir no app de e-mail", stl: "Baixar STL", scad: "Baixar OpenSCAD", show3d: "Mostrar 3D",
    download: "Baixar código", designIt: "Projetar a peça 3D", parts: "Peças", wiring: "Ligações", power: "Alimentação", libs: "Bibliotecas",
    steps: "Passo a passo", safety: "Segurança", code: "Código", print: "Impressão", supports: "suportes", yes: "sim", no: "não",
    infill: "preenchimento", layer: "camada", hours: "h aprox.", size: "Tamanho", reply: "Resposta", summary: "Resumo", to: "Para", subject: "Assunto",
    wake: "Modo “Jane…” (escuta contínua)", clear: "Limpar conversa", token: "Código de acesso (JANE_ACCESS_TOKEN)", voice: "Voz",
    wakeHint: "Diga “Jane” seguido do pedido.",
    chips: [
      ["🎂 Topo de bolo", "Crie um topo de bolo em forma de balão rosa com o nome Ana para imprimir em 3D"],
      ["💡 LEDs de festa", "Quero LEDs rosa que pulsam com a música para uma festa"],
      ["🤖 Animatrônico", "Projete um animatrônico de olhos que seguem as pessoas para o Halloween"],
      ["✉️ Responder e-mail", "@email"],
      ["✨ Ideias", "Me dê ideias criativas de decoração para um casamento"],
    ],
  },
  "en-US": {
    idle: "Tap the balloon and talk", listening: "Listening…", thinking: "Thinking…", speaking: "Speaking…",
    placeholder: "Talk or type…", emailPh: "Paste the email you received here…",
    noMic: "Your browser has no speech recognition. Use Chrome, Edge or Safari — or type.",
    micBlocked: "Microphone blocked. The mic only works on https:// or localhost.",
    zipNote: "(.zip)", saveFail: "Couldn't save the file here. Try opening Jane in a computer browser.",
    hello: "Hi! I'm Jane. I can answer emails, design 3D models to print, plan LEDs and animatronics, or just chat. What shall we make?",
    copy: "Copy", copied: "Copied!", openMail: "Open in mail app", stl: "Download STL", scad: "Download OpenSCAD", show3d: "Show 3D",
    download: "Download code", designIt: "Design the 3D part", parts: "Parts", wiring: "Wiring", power: "Power", libs: "Libraries",
    steps: "Steps", safety: "Safety", code: "Code", print: "Printing", supports: "supports", yes: "yes", no: "no",
    infill: "infill", layer: "layer", hours: "h approx.", size: "Size", reply: "Reply", summary: "Summary", to: "To", subject: "Subject",
    wake: "“Jane…” mode (always listening)", clear: "Clear conversation", token: "Access code (JANE_ACCESS_TOKEN)", voice: "Voice",
    wakeHint: "Say “Jane” followed by your request.",
    chips: [
      ["🎂 Cake topper", "Design a pink balloon cake topper with the name Ana to 3D print"],
      ["💡 Party LEDs", "I want pink LEDs that pulse with the music for a party"],
      ["🤖 Animatronic", "Design animatronic eyes that follow people for Halloween"],
      ["✉️ Answer email", "@email"],
      ["✨ Ideas", "Give me creative decoration ideas for a wedding"],
    ],
  },
};
T["es-ES"] = { ...T["en-US"],
  idle: "Toca el globo y habla", listening: "Te escucho…", thinking: "Pensando…", speaking: "Hablando…",
  placeholder: "Habla o escribe…", emailPh: "Pega aquí el correo que recibiste…",
  hello: "¡Hola! Soy Jane. Puedo responder correos, diseñar modelos 3D para imprimir, proyectar LEDs y animatrónicos, o simplemente conversar. ¿Qué hacemos?",
};

const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem("jane." + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem("jane." + k, JSON.stringify(v)),
};

let lang = store.get("lang", navigator.language?.toLowerCase().startsWith("pt") ? "pt-BR" : navigator.language?.toLowerCase().startsWith("es") ? "es-ES" : "en-US");
const t = (k) => T[lang][k] ?? T["en-US"][k] ?? k;
let history = store.get("history", []);
let muted = store.get("muted", false);
let busy = false;

/* ---------------- state + UI basics ---------------- */
function setState(state, text) {
  document.body.dataset.state = state;
  $("#status").textContent = text ?? t(state) ?? "";
}

function toast(msg) {
  const n = el("div", { class: "toast", role: "status" }, msg);
  document.body.append(n);
  setTimeout(() => n.remove(), 3500);
}

function applyLang() {
  document.documentElement.lang = lang;
  $("#lang").value = lang;
  $("#input").placeholder = t("placeholder");
  $("#emailInput").placeholder = t("emailPh");
  $("#wakeLabel").textContent = t("wake");
  $("#clearBtn").textContent = t("clear");
  $("#tokenInput").parentElement.firstChild.textContent = t("token");
  $("#voiceSelect").parentElement.firstChild.textContent = t("voice");
  if (!busy) setState("idle");
  const chips = $("#chips");
  chips.innerHTML = "";
  for (const [label, prompt] of t("chips")) {
    chips.append(el("button", { class: "chip", type: "button", onclick: () => {
      if (prompt === "@email") return toggleEmailBox(true);
      send(prompt);
    } }, label));
  }
  if (recognizer) recognizer.lang = lang;
  fillVoices();
}

const routeNames = { email: "✉︎ email", model3d: "🧊 3D", electronics: "💡 electronics", chat: "💬 chat" };
function showRoute(route) { $("#routeLabel").textContent = routeNames[route] || route || "ready"; }

const log = $("#log");
function scrollDown() { requestAnimationFrame(() => (log.scrollTop = log.scrollHeight)); }

function addUser(text) {
  log.append(el("div", { class: "msg user" }, el("div", { class: "bubble" }, text)));
  document.body.classList.add("chatting");
  scrollDown();
}

function addJane(text, card, cls = "") {
  const node = el("div", { class: `msg jane ${cls}` }, el("span", { class: "who" }, "Jane"), el("div", { class: "bubble" }, text));
  if (card) node.append(card);
  log.append(node);
  scrollDown();
  return node;
}

/* ---------------- tiny, safe markdown ---------------- */
function md(src) {
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>");
  const out = [];
  let list = null;
  let code = null;
  for (const line of String(src || "").split("\n")) {
    if (line.startsWith("```")) {
      if (code) { out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`); code = null; }
      else { if (list) { out.push(`</${list}>`); list = null; } code = []; }
      continue;
    }
    if (code) { code.push(line); continue; }
    const li = line.match(/^\s*([-*•]|\d+[.)])\s+(.*)/);
    if (li) {
      const type = /\d/.test(li[1]) ? "ol" : "ul";
      if (list !== type) { if (list) out.push(`</${list}>`); out.push(`<${type}>`); list = type; }
      out.push(`<li>${inline(li[2])}</li>`);
      continue;
    }
    if (list) { out.push(`</${list}>`); list = null; }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) out.push(`<h3>${inline(h[2])}</h3>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push(`</${list}>`);
  if (code) out.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
  const div = el("div", { class: "md" });
  div.innerHTML = out.join("");
  return div;
}

/* ---------------- helpers for cards ---------------- */
// Files the artifact runtime accepts as-is; anything else (stl, scad, ino, py) is zipped.
const SAFE_EXT = /\.(txt|json|md|csv|html|svg|png|jpg|pdf|zip)$/i;
async function download(name, content, type = "text/plain") {
  if (IN_CLAUDE) {
    if (!cap.downloads) return toast(t("saveFail"));
    let filename = name;
    let data = content;
    if (!SAFE_EXT.test(name)) {
      const { zipSync, strToU8 } = await import("fflate");
      const bytes = content instanceof Blob ? new Uint8Array(await content.arrayBuffer()) : strToU8(String(content));
      data = zipSync({ [name]: bytes });
      filename = name.replace(/\.[^.]+$/, "") + ".zip";
    }
    try { await cap.downloads.save({ filename, data }); }
    catch (e) { if (e?.code !== "declined") toast(t("saveFail")); }
    return;
  }
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = el("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
async function copy(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = el("textarea");
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  if (btn) { const old = btn.textContent; btn.textContent = t("copied"); setTimeout(() => (btn.textContent = old), 1400); }
}
const slug = (s) => String(s || "jane").normalize("NFD").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "jane";
const table = (head, rows) => el("div", { class: "table-wrap" }, el("table", {},
  el("thead", {}, el("tr", {}, head.map((h) => el("th", {}, h)))),
  el("tbody", {}, rows.map((r) => el("tr", {}, r.map((c) => el("td", {}, c))))),
));
const list = (items, ordered = false) => el(ordered ? "ol" : "ul", {}, (items || []).map((i) => el("li", {}, i)));

/* ---------------- result cards ---------------- */
const cards = {
  chat(data) {
    return data?.markdown ? el("div", { class: "card" }, md(data.markdown)) : null;
  },

  email(d) {
    if (!d) return null;
    const body = el("textarea", {}, d.body);
    body.value = d.body;
    const subject = el("input", { value: d.subject || "" });
    const to = el("input", { value: d.to || "", type: "email", placeholder: "email@…" });
    const versions = [{ tone: t("reply"), body: d.body }, ...(d.alternatives || [])];
    const tabs = el("div", { class: "tabs", role: "tablist" });
    versions.forEach((v, i) => {
      const b = el("button", { class: "btn", type: "button", role: "tab", "aria-selected": String(i === 0), onclick: () => {
        body.value = v.body;
        tabs.querySelectorAll("button").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
      } }, v.tone);
      tabs.append(b);
    });
    const copyBtn = el("button", { class: "btn", type: "button", onclick: () => copy(`${subject.value}\n\n${body.value}`, copyBtn) }, t("copy"));
    return el("div", { class: "card" },
      d.summary ? el("p", { class: "meta" }, `${t("summary")}: ${d.summary}`) : null,
      el("label", { class: "meta" }, t("to")), to,
      el("label", { class: "meta" }, t("subject")), subject,
      versions.length > 1 ? tabs : null,
      body,
      el("div", { class: "actions" },
        copyBtn,
        el("button", { class: "btn primary", type: "button", onclick: () => {
          location.href = `mailto:${encodeURIComponent(to.value)}?subject=${encodeURIComponent(subject.value)}&body=${encodeURIComponent(body.value)}`;
        } }, t("openMail")),
      ),
    );
  },

  model3d(d) {
    if (!d?.parts?.length) return null;
    const view = el("div", { class: "viewer" });
    const sizeLine = el("p", { class: "meta" });
    const card = el("div", { class: "card" },
      el("h3", {}, d.name),
      el("p", {}, d.description),
      view,
      sizeLine,
      el("div", { class: "actions" },
        el("button", { class: "btn primary", type: "button", onclick: async (e) => {
          e.target.disabled = true;
          try { const { exportSTL } = await import("./viewer.js"); download(`${slug(d.name)}.stl`, await exportSTL(d.parts)); }
          catch (err) { toast(String(err.message || err)); }
          e.target.disabled = false;
        } }, t("stl") + (IN_CLAUDE ? " " + t("zipNote") : "")),
        el("button", { class: "btn", type: "button", onclick: () => download(`${slug(d.name)}.scad`, d.openscad) }, t("scad") + (IN_CLAUDE ? " " + t("zipNote") : "")),
      ),
    );
    if (d.print) {
      const p = d.print;
      card.append(el("h4", {}, t("print")), el("p", { class: "meta" },
        `${p.material} · ${t("layer")} ${p.layer_height_mm} mm · ${t("infill")} ${p.infill_percent}% · ${t("supports")}: ${p.supports ? t("yes") : t("no")} · ~${p.estimated_hours} ${t("hours")}`),
      list(p.tips));
    }
    card.append(el("h4", {}, `${t("parts")} (${d.parts.length})`), table(["", "shape", "mm"], d.parts.map((p) => [
      el("span", {}, el("span", { class: "swatch", style: `background:${p.color}` }), p.op === "subtract" ? `− ${p.name}` : p.name),
      p.shape + (p.text ? ` “${p.text}”` : ""),
      p.dims.map((n) => +n.toFixed(1)).join(" × "),
    ])));
    showViewer(view, d.parts, sizeLine);
    return card;
  },

  electronics(d) {
    if (!d) return null;
    const ext = d.code_language === "arduino" ? "ino" : "py";
    const file = d.code_filename || `${slug(d.project)}.${ext}`;
    const copyBtn = el("button", { class: "btn", type: "button", onclick: () => copy(d.code, copyBtn) }, t("copy"));
    return el("div", { class: "card" },
      el("h3", {}, d.project),
      el("p", {}, el("span", { class: "tag" }, d.board), el("span", { class: "tag" }, d.difficulty)),
      el("p", {}, d.summary),
      el("h4", {}, t("parts")), table(["#", "", ""], (d.parts || []).map((p) => [String(p.qty), p.name, p.note])),
      el("h4", {}, t("wiring")), table(["from", "to", ""], (d.wiring || []).map((w) => [w.from, w.to, w.note])),
      el("h4", {}, t("power")), el("p", {}, d.power),
      d.libraries?.length ? [el("h4", {}, t("libs")), el("p", { class: "meta" }, d.libraries.join(" · "))] : null,
      d.code ? [el("h4", {}, `${t("code")} — ${file}`), el("pre", {}, el("code", {}, d.code)),
        el("div", { class: "actions" }, copyBtn, el("button", { class: "btn primary", type: "button", onclick: () => download(file, d.code) }, t("download")))] : null,
      el("h4", {}, t("steps")), list(d.steps, true),
      d.safety?.length ? [el("h4", {}, t("safety")), list(d.safety)] : null,
      d.printable_parts ? [el("p", { class: "meta" }, "🧊 " + d.printable_parts),
        el("div", { class: "actions" }, el("button", { class: "btn", type: "button", onclick: () => send(d.printable_parts, "model3d") }, t("designIt")))] : null,
    );
  },
};

// Only one live WebGL preview at a time (phones run out of contexts quickly).
let liveViewer = null;
async function showViewer(container, parts, sizeLine) {
  if (liveViewer) {
    const { viewer, container: old, parts: oldParts, sizeLine: oldSize } = liveViewer;
    viewer?.dispose();
    old.append(el("button", { class: "btn", type: "button", style: "margin:auto;display:block;position:relative;top:45%", onclick: () => showViewer(old, oldParts, oldSize) }, t("show3d")));
  }
  container.innerHTML = "";
  const entry = { container, parts, sizeLine, viewer: null };
  liveViewer = entry;
  try {
    const { mountViewer } = await import("./viewer.js");
    const viewer = await mountViewer(container, parts);
    if (liveViewer !== entry) return viewer.dispose();
    entry.viewer = viewer;
    const s = viewer.size;
    sizeLine.textContent = `${t("size")}: ${s.x.toFixed(0)} × ${s.y.toFixed(0)} × ${s.z.toFixed(0)} mm`;
  } catch (err) {
    console.error(err);
    container.innerHTML = "";
    container.append(el("div", { class: "loading" }, "3D preview unavailable: " + (err.message || err)));
  }
}

/* ---------------- talking to Jane (via Jev) ---------------- */
function historyText(route, speech, data) {
  // What Jane "remembers" of her own answer, so follow-ups like "make it bigger" work.
  if (!data) return speech;
  const keep = { ...data };
  delete keep.openscad;
  return `${speech}\n[${route} result] ${JSON.stringify(keep).slice(0, 10000)}`;
}

async function callServer(body) {
  const res = await fetch("api/jane", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Jane-Token": store.get("token", "") },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
  return out;
}

async function send(text, forcedRoute) {
  text = String(text || "").trim();
  const email = $("#emailInput").value.trim();
  if ((!text && !email) || busy) return;
  busy = true;
  $("#sendBtn").disabled = true;
  stopListening();
  stopSpeaking();
  if (!text) text = lang === "pt-BR" ? "Responda este e-mail." : "Reply to this email.";
  addUser(email ? `${text}\n\n✉︎ ${email.slice(0, 160)}${email.length > 160 ? "…" : ""}` : text);
  $("#input").value = "";
  autoGrow();
  setState("thinking");
  showRoute("…");
  const typing = addJane("", null);
  typing.querySelector(".bubble").replaceChildren(el("span", { class: "typing" }, el("span"), el("span"), el("span")));

  try {
    const body = { message: text, history, lang, email: email || undefined, route: forcedRoute || (email ? "email" : undefined) };
    const out = IN_CLAUDE ? await (await import("./jev-browser.js")).handle(body) : await callServer(body);
    typing.remove();

    showRoute(out.route);
    let card = null;
    try { card = cards[out.route]?.(out.data); } catch (err) { console.error(err); }
    addJane(out.speech, card);
    history.push({ role: "user", text: email ? `${text}\n<email>${email.slice(0, 6000)}</email>` : text });
    history.push({ role: "assistant", text: historyText(out.route, out.speech, out.data) });
    history = history.slice(-12);
    store.set("history", history);
    if (email) { $("#emailInput").value = ""; toggleEmailBox(false); }
    speak(out.speech);
  } catch (err) {
    typing.remove();
    addJane(String(err.message || err), null, "error");
    setState("error", "⚠︎");
    setTimeout(() => !busy && setState("idle"), 2500);
  } finally {
    busy = false;
    $("#sendBtn").disabled = false;
  }
}

/* ---------------- voice out ---------------- */
let voices = [];
function pickVoice() {
  const saved = store.get("voice", "");
  const forLang = voices.filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
  return voices.find((v) => v.name === saved && forLang.includes(v))
    || forLang.find((v) => /female|mulher|luciana|francisca|thalita|vit[oó]ria|maria|samantha|ava|allison|aria|jenny|zira|paulina|monica|google/i.test(v.name) && v.lang.replace("_", "-") === lang)
    || forLang.find((v) => v.lang.replace("_", "-") === lang)
    || forLang[0];
}
function fillVoices() {
  if (IN_CLAUDE || !("speechSynthesis" in window)) return;
  voices = speechSynthesis.getVoices();
  const sel = $("#voiceSelect");
  const current = pickVoice();
  sel.innerHTML = "";
  for (const v of voices.filter((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()))) {
    sel.append(el("option", { value: v.name, selected: v === current }, `${v.name} (${v.lang})`));
  }
}
if (!IN_CLAUDE && "speechSynthesis" in window) speechSynthesis.onvoiceschanged = fillVoices;

const TTS_LANG = { "pt-BR": "pt-BR", "en-US": "en", "es-ES": "es" };
function stopSpeaking() {
  if (IN_CLAUDE) cap.tts?.stop?.();
  else if ("speechSynthesis" in window) speechSynthesis.cancel();
}
function speak(text) {
  const done = () => { setState("idle"); if (wakeMode) startListening(); };
  if (muted || !text) return done();
  if (IN_CLAUDE) {
    if (!cap.tts) return done();
    setState("speaking");
    cap.tts.speak(text.slice(0, 2000), { voice: "airy", language: TTS_LANG[lang] }).then(done, done);
    return;
  }
  if (!("speechSynthesis" in window)) return done();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  const v = pickVoice();
  if (v) u.voice = v;
  u.rate = 1.05;
  u.pitch = 1.12;
  u.onstart = () => setState("speaking");
  u.onboundary = () => {
    const body = document.querySelector(".balloon .body");
    body.style.transform = "scale(1.045)";
    setTimeout(() => (body.style.transform = ""), 120);
  };
  u.onend = done;
  u.onerror = done;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

/* ---------------- voice in ---------------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognizer = null;
let listening = false;
let wakeMode = store.get("wake", false);

// Claude dictation: must be started straight from the click, so it is resolved ahead of time.
let dictText = "";
function wireDictation() {
  const d = cap.dictation;
  if (!d) return;
  d.onPartial(({ text }) => { $("#interim").textContent = (dictText + " " + text).trim(); });
  d.onFinal(({ text }) => { dictText = (dictText + " " + text).trim(); $("#interim").textContent = dictText; });
  d.onState(({ state }) => {
    listening = state === "listening";
    $("#micBtn").classList.toggle("on", listening);
    if (listening) return setState("listening");
    $("#interim").textContent = "";
    const said = dictText;
    dictText = "";
    if (said) send(said);
    else if (!busy && document.body.dataset.state === "listening") setState("idle");
  });
}

function startListening() {
  if (IN_CLAUDE) {
    if (!cap.dictation) { toast(t("noMic")); $("#input").focus(); return; }
    if (listening || busy) return;
    stopSpeaking();
    dictText = "";
    cap.dictation.start().catch((e) => {
      if (e?.code === "not_granted") toast(t("micBlocked").split(".")[0] + ".");
    });
    return;
  }
  if (!SR) { toast(t("noMic")); $("#input").focus(); return; }
  if (listening || busy) return;
  speechSynthesis.cancel();
  recognizer = new SR();
  recognizer.lang = lang;
  recognizer.interimResults = true;
  recognizer.continuous = wakeMode;
  let finalText = "";
  recognizer.onstart = () => {
    listening = true;
    $("#micBtn").classList.add("on");
    setState("listening", wakeMode ? t("wakeHint") : t("listening"));
  };
  recognizer.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) {
        const said = r[0].transcript.trim();
        if (wakeMode) {
          // only react to sentences that start with the wake word
          const m = said.match(/^(?:hey |ok |oi |olá |ei |hola )?(?:jane|jeane|djane|dejane|jeyne|jênia|jane,)[,.!]?\s*(.*)$/i);
          if (m && m[1]) { $("#interim").textContent = ""; stopListening(); send(m[1]); return; }
          if (m) { setState("listening", t("listening")); }
        } else {
          finalText += said + " ";
        }
      } else {
        interim += r[0].transcript;
      }
    }
    $("#interim").textContent = interim || finalText;
  };
  recognizer.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") toast(t("micBlocked"));
    else if (e.error !== "no-speech" && e.error !== "aborted") toast(`🎙 ${e.error}`);
  };
  recognizer.onend = () => {
    listening = false;
    $("#micBtn").classList.remove("on");
    $("#interim").textContent = "";
    if (finalText.trim()) return send(finalText);
    if (wakeMode && !busy && document.body.dataset.state !== "speaking") return setTimeout(startListening, 300);
    if (!busy && document.body.dataset.state === "listening") setState("idle");
  };
  try { recognizer.start(); } catch { /* already started */ }
}
function stopListening() {
  if (IN_CLAUDE) { if (listening) cap.dictation?.stop().catch(() => {}); return; }
  if (recognizer && listening) {
    const r = recognizer;
    r.onend = () => { listening = false; $("#micBtn").classList.remove("on"); };
    r.abort();
  }
  listening = false;
}

/* ---------------- wiring up ---------------- */
function autoGrow() {
  const ta = $("#input");
  ta.style.height = "auto";
  ta.style.height = Math.min(ta.scrollHeight, 140) + "px";
}
function toggleEmailBox(open = $("#emailBox").hidden) {
  $("#emailBox").hidden = !open;
  $("#emailBtn").classList.toggle("on", open);
  if (open) $("#emailInput").focus();
}

$("#balloon").addEventListener("click", () => {
  if (document.body.dataset.state === "speaking") { stopSpeaking(); setState("idle"); return; }
  listening ? stopListening() || setState("idle") : startListening();
});
$("#micBtn").addEventListener("click", () => (listening ? (stopListening(), setState("idle")) : startListening()));
$("#form").addEventListener("submit", (e) => { e.preventDefault(); send($("#input").value); });
$("#input").addEventListener("input", autoGrow);
$("#input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send($("#input").value); }
});
$("#emailBtn").addEventListener("click", () => toggleEmailBox());
$("#lang").addEventListener("change", (e) => { lang = e.target.value; store.set("lang", lang); applyLang(); });
$("#muteBtn").addEventListener("click", () => {
  muted = !muted;
  store.set("muted", muted);
  $("#muteBtn").textContent = muted ? "🔇" : "🔊";
  if (muted) stopSpeaking();
});
$("#settingsBtn").addEventListener("click", () => {
  $("#tokenInput").value = store.get("token", "");
  $("#wakeToggle").checked = wakeMode;
  fillVoices();
  $("#settings").showModal();
});
$("#settings").addEventListener("close", () => {
  store.set("token", $("#tokenInput").value.trim());
  store.set("voice", $("#voiceSelect").value);
  const was = wakeMode;
  wakeMode = $("#wakeToggle").checked;
  store.set("wake", wakeMode);
  if (wakeMode && !was) startListening();
  if (!wakeMode && was) { stopListening(); setState("idle"); }
});
$("#clearBtn").addEventListener("click", () => {
  history = [];
  store.set("history", history);
  log.innerHTML = "";
  document.body.classList.remove("chatting");
  addJane(t("hello"));
  $("#settings").close();
});

$("#muteBtn").textContent = muted ? "🔇" : "🔊";
if (IN_CLAUDE) {
  // Claude handles sign-in and permissions; dictation needs a tap each time.
  for (const id of ["#tokenInput", "#wakeToggle", "#voiceSelect"]) $(id).closest("label").hidden = true;
  wakeMode = false;
}
applyLang();
addJane(t("hello"));
// Show the last few exchanges again after a reload (text only).
for (const h of history.slice(-6)) {
  if (h.role === "user") addUser(h.text.replace(/<email>[\s\S]*<\/email>/, "✉︎"));
  else addJane(h.text.split("\n[")[0]);
}
if (wakeMode) startListening();

if (!IN_CLAUDE && "serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
