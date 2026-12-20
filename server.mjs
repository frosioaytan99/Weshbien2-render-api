// ============================================================
// Weshbien2 — API compagnon IA en UN SEUL fichier
// Node 18+, aucune dépendance. À créer sur GitHub sous le nom : server.mjs
// Clés UNIQUEMENT en variables d'environnement du serveur (jamais ici) :
//   AI_BASE_URL + AI_MODEL (+ AI_API_KEY)   [chat compatible OpenAI — AUCUN modèle Gemini ;
//   un AI_MODEL contenant « gemini » est refusé (503 explicite)]
//   POLLINATIONS_TEXT=1                     [repli gratuit sans clé si AI_* absent :
//   texte Pollinations, POLLINATIONS_MODEL défaut openai-fast, limite anonyme 1/45 s/réseau]
//   IMAGE_BASE_URL + IMAGE_MODEL (+ IMAGE_API_KEY) [images compatible OpenAI]
//   sinon : images gratuites Pollinations sans clé (IMAGE_PROVIDER=none pour désactiver)
//   ALLOWED_ORIGINS (défaut https://weshbien2.ai.studio)
//   COMPANION_API_KEY (optionnel, appels serveur-à-serveur uniquement)
// État en mémoire : perdu si le serveur redémarre (plan gratuit).
// ============================================================
const SLIDERS = ["teasing","humor","spontaneity","affection","emojis","responseLength","initiative","weirdness","flirting"];
const TRAITS = ["taquineuse","espiègle","joueuse","affectueuse","charmeuse","drôle","timide","mystérieuse","bavarde","spontanée","attentionnée","coquine"];
const TYPES = {
  "petite-amie": { romantic:true,  sliders:{teasing:6,humor:5,spontaneity:6,affection:8,emojis:3,responseLength:3,initiative:6,weirdness:3,flirting:7} },
  compagne:      { romantic:true,  sliders:{teasing:5,humor:5,spontaneity:5,affection:8,emojis:3,responseLength:4,initiative:5,weirdness:2,flirting:6} },
  amie:          { romantic:false, sliders:{teasing:4,humor:6,spontaneity:5,affection:5,emojis:3,responseLength:4,initiative:5,weirdness:3,flirting:1} },
  confidente:    { romantic:false, sliders:{teasing:1,humor:3,spontaneity:3,affection:7,emojis:1,responseLength:5,initiative:4,weirdness:1,flirting:0} },
  drole:         { romantic:false, sliders:{teasing:6,humor:9,spontaneity:8,affection:4,emojis:5,responseLength:4,initiative:7,weirdness:6,flirting:1} },
  mysterieuse:   { romantic:false, sliders:{teasing:4,humor:3,spontaneity:5,affection:3,emojis:1,responseLength:4,initiative:6,weirdness:7,flirting:2} },
  attentionnee:  { romantic:false, sliders:{teasing:2,humor:4,spontaneity:4,affection:8,emojis:2,responseLength:5,initiative:5,weirdness:1,flirting:1} },
  taquine:       { romantic:false, sliders:{teasing:9,humor:8,spontaneity:8,affection:4,emojis:4,responseLength:3,initiative:8,weirdness:5,flirting:2} },
  coquine:       { romantic:true,  sliders:{teasing:8,humor:6,spontaneity:7,affection:7,emojis:4,responseLength:3,initiative:7,weirdness:4,flirting:9} },
  personnalise:  { romantic:false, sliders:{teasing:5,humor:5,spontaneity:5,affection:5,emojis:3,responseLength:4,initiative:5,weirdness:3,flirting:2} }
};
const uid = p => p + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
const clean = (v, m) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, m || 500);
const clamp = (v, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(10, n)) : d; };
const clone = o => JSON.parse(JSON.stringify(o || {}));
const joinUrl = (b, p) => String(b).replace(/\/+$/, "") + p;
const cleanSecret = v => String(v == null ? "" : v).trim().replace(/^(?:Bearer\s+)+/i, "").replace(/^['"]+|['"]+$/g, "").replace(/\s+/g, "");
function err(status, message) { const e = new Error(message); e.status = status; return e; }
const fetchTimeout = ms => (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") ? AbortSignal.timeout(ms) : undefined;

export function createCompanionApi(options) {
  options = options || {};
  const env = options.env || {};
  const fetchFn = options.fetchFn || globalThis.fetch;
  const state = { characters: [], memories: [], conversations: [], memoryGlobalEnabled: true };
  const origins = String(env.ALLOWED_ORIGINS || "https://weshbien2.ai.studio").split(",").map(s => s.trim()).filter(Boolean);
  const hits = new Map();
  function chatModel() { return cleanSecret(env.AI_MODEL); }
  function aiBaseUrl() { return cleanSecret(env.AI_BASE_URL).replace(/\/chat\/completions$/i, "").replace(/\/+$/, ""); }
  function chatReady() { const m = chatModel(); return Boolean(aiBaseUrl() && m && !/gemini/i.test(m)); }
  function pollinationsEnabled() { const v = String(env.POLLINATIONS_TEXT || "").toLowerCase().trim(); return v === "1" || v === "true" || String(env.CHAT_PROVIDER || "").toLowerCase().trim() === "pollinations"; }
  function pollinationsModel() { return cleanSecret(env.POLLINATIONS_MODEL || "openai-fast") || "openai-fast"; }
  function chatProviderName() { if (chatReady()) return "openai-compatible"; if (pollinationsEnabled() && !/gemini/i.test(pollinationsModel())) return "pollinations-gratuit-sans-cle"; return "none"; }
  function activeChatModel() { if (chatReady()) return chatModel(); if (pollinationsEnabled() && !/gemini/i.test(pollinationsModel())) return pollinationsModel(); return chatModel() || null; }
  function aiFailure(status, detail, model) {
    const d = String(detail || "");
    let hint = "";
    if (status === 401 || status === 403) hint = " — clé AI_API_KEY invalide/absente ou accès refusé : vérifie AI_API_KEY dans les variables du serveur (jamais dans le code ni un chat), puis redéploie.";
    else if (status === 404) hint = " — modèle introuvable : vérifie AI_MODEL (nom exact du fournisseur, aucun modèle Gemini) et AI_BASE_URL côté serveur, puis redéploie.";
    else if (status === 402) hint = " — limite gratuite du fournisseur sans clé atteinte (en anonyme : 1 réponse/45 s par réseau) : réessaie dans quelques secondes, ou configure AI_API_KEY/AI_* côté serveur pour un quota propre.";
    else if (status === 429) hint = " — quota du fournisseur configuré dépassé : réessaie plus tard ou change de clé/modèle côté serveur.";
    else if (status === 400) hint = " — le fournisseur a rejeté la requête : vérifie AI_BASE_URL (base en …/v1, sans /chat/completions), AI_MODEL et AI_API_KEY côté serveur.";
    return "fournisseur IA chat en erreur (" + (status || "réseau") + ")" + (d ? " : " + d : "") + " (modèle : " + model + ")" + hint;
  }

  function rate(key, limit) {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter(t => now - t < 60000);
    if (arr.length >= limit) throw err(429, "trop de requêtes (anti-abus) — réessaie dans une minute");
    arr.push(now); hits.set(key, arr);
  }
  function cors(headers) {
    const origin = (headers && headers.origin) || "";
    if (origin && origins.indexOf(origin) !== -1) return {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
      "access-control-allow-headers": "Content-Type,X-API-Key",
      "vary": "Origin"
    };
    return {};
  }
  function json(status, obj, headers) {
    return { status, headers: Object.assign({ "content-type": "application/json; charset=utf-8" }, cors(headers)), body: obj };
  }

  function normalizeCharacter(input, existing) {
    input = input || {};
    const type = clean(input.type || (existing && existing.type) || "personnalise", 40);
    const def = TYPES[type] || TYPES.personnalise;
    const age = parseInt(input.age !== undefined ? input.age : (existing && existing.age), 10);
    if (!Number.isFinite(age) || age < 18 || age > 120) throw err(400, "Âge fictif adulte requis : entier de 18 ans ou plus.");
    const name = clean(input.name || (existing && existing.name) || "", 40);
    if (!name) throw err(400, "name (prénom) requis");
    let traits = input.traits !== undefined ? input.traits : (existing && existing.traits) || [];
    if (typeof traits === "string") traits = traits.split(/[,;]/);
    traits = (Array.isArray(traits) ? traits : []).map(t => clean(t, 40).toLowerCase()).filter((t, i, a) => TRAITS.indexOf(t) !== -1 && a.indexOf(t) === i);
    const base = (existing && existing.sliders) || def.sliders;
    const src = input.sliders || {};
    const sliders = {};
    SLIDERS.forEach(k => { sliders[k] = clamp(src[k] !== undefined ? src[k] : base[k], base[k]); });
    const pick = (aliases, field, max) => {
      for (const a of aliases) if (input[a] !== undefined && input[a] !== null) return clean(input[a], max);
      return existing ? clean(existing[field] || "", max) : "";
    };
    return {
      id: existing ? existing.id : (clean(input.id, 80) || uid("char")),
      name, type: TYPES[type] ? type : "personnalise",
      romantic: typeof input.romantic === "boolean" ? input.romantic : Boolean((existing && existing.romantic) || def.romantic),
      age,
      appearance: pick(["appearance","physicalAppearance","apparence"], "appearance", 700) || "personnage adulte fictif",
      personality: pick(["personality","personnalite"], "personality", 700),
      character: pick(["character","caractere"], "character", 700),
      interests: pick(["interests"], "interests", 700),
      hobbies: pick(["hobbies","loisirs"], "hobbies", 700),
      backstory: pick(["backstory","histoire"], "backstory", 1500),
      speechStyle: pick(["speechStyle","faconDeParler"], "speechStyle", 700),
      voice: pick(["voice","voix"], "voice", 100),
      outfitStyle: pick(["outfitStyle","styleVestimentaire"], "outfitStyle", 500),
      preferences: pick(["preferences","conversationPreferences"], "preferences", 900),
      traits, sliders,
      memoryEnabled: input.memoryEnabled !== undefined ? Boolean(input.memoryEnabled) : !(existing && existing.memoryEnabled === false),
      portraitDataUrl: existing ? String(existing.portraitDataUrl || "") : "",
      createdAt: existing ? existing.createdAt : Date.now(),
      updatedAt: Date.now()
    };
  }
  const characterById = id => state.characters.find(c => c.id === String(id || "")) || null;
  const conversationById = id => state.conversations.find(c => c.id === String(id || "")) || null;
  function memoriesFor(characterId) {
    return state.memories.filter(m => !characterId || m.characterId === String(characterId)).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  function memoryOn(ch, body) {
    if (body && body.memoryEnabled === false) return false;
    if (!state.memoryGlobalEnabled) return false;
    if (ch && ch.memoryEnabled === false) return false;
    return true;
  }
  function normalizeMemory(input, existing) {
    input = input || {};
    const characterId = clean(input.characterId !== undefined ? input.characterId : (existing && existing.characterId) || "", 80);
    if (!characterById(characterId)) throw err(400, "characterId invalide ou personnage introuvable");
    const kinds = ["preference","fait","evenement","fiction","note"];
    let kind = clean(input.kind !== undefined ? input.kind : (existing && existing.kind) || "note", 30).toLowerCase();
    if (kinds.indexOf(kind) === -1) kind = "note";
    const text = clean(input.text !== undefined ? input.text : (existing && existing.text) || "", 500);
    if (!text) throw err(400, "text du souvenir requis");
    return { id: existing ? existing.id : uid("mem"), characterId, kind, text, pinned: Boolean(input.pinned !== undefined ? input.pinned : existing && existing.pinned), createdAt: existing ? existing.createdAt : Date.now(), updatedAt: Date.now() };
  }
  function extractMemories(characterId, text) {
    const added = [];
    const patterns = [
      [/[Jj]e m'appelle\s+([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÿ'-]*(?:\s+[A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÿ'-]*){0,2})/, "fait", m => "je m'appelle " + m[1]],
      [/j'aime\s+(?:beaucoup\s+|vraiment\s+)?([^.!?\n]{2,80})/i, "preference", m => m[0]],
      [/j'adore\s+([^.!?\n]{2,80})/i, "preference", m => m[0]],
      [/je déteste\s+([^.!?\n]{2,80})/i, "preference", m => m[0]],
      [/je n'aime pas\s+([^.!?\n]{2,80})/i, "preference", m => m[0]]
    ];
    for (const [re, kind, build] of patterns) {
      const m = String(text || "").match(re);
      if (!m) continue;
      const txt = clean(build(m), 300);
      const dupe = state.memories.some(x => x.characterId === characterId && x.text.toLowerCase() === txt.toLowerCase());
      if (!dupe && txt.length >= 8) { const mem = normalizeMemory({ characterId, kind, text: txt }, null); state.memories.push(mem); added.push(mem); }
    }
    return added;
  }
  function level(v, labels) { v = clamp(v, 5); return v <= 1 ? labels[0] : v <= 3 ? labels[1] : v <= 5 ? labels[2] : v <= 7 ? labels[3] : v <= 9 ? labels[4] : labels[5]; }
  function buildPersona(ch, memories) {
    const s = ch.sliders || {};
    const lines = [
      "Taquinerie " + (s.teasing || 0) + "/10 : " + level(s.teasing, ["aucune","légère","modérée","bien présente","très taquine","extrêmement taquine sans méchanceté"]),
      "Humour " + (s.humor || 0) + "/10 : " + level(s.humor, ["sérieux","rare","équilibré","souvent drôle","très drôle","clown assumé"]),
      "Spontanéité " + (s.spontaneity || 0) + "/10 : " + level(s.spontaneity, ["réservée","prudente","naturelle","spontanée","très spontanée","imprévisible avec tact"]),
      "Affection " + (s.affection || 0) + "/10 : " + level(s.affection, ["neutre","discrète","chaleureuse","affectueuse","très démonstrative","ultra câline"]),
      "Emojis " + (s.emojis || 0) + "/10 : " + level(s.emojis, ["aucun","exceptionnel","occasionnel","quelques-uns","souvent expressif","très expressif"]),
      "Longueur " + (s.responseLength || 0) + "/10 : " + level(s.responseLength, ["SMS très court","court 1-2 phrases","moyen 2-4 phrases","développé","long détaillé","très long structuré"]),
      "Initiatives " + (s.initiative || 0) + "/10 : " + level(s.initiative, ["attends les questions","rarement","parfois une question","propose souvent la suite","prend volontiers l'initiative","mène la conversation avec naturel"]),
      "Bizarrerie " + (s.weirdness || 0) + "/10 : " + level(s.weirdness, ["classique","légère touche originale","un peu décalée","bien décalée","très bizarre mais cohérente","délicieusement étrange"]),
      "Coquinerie/charme " + (s.flirting || 0) + "/10 : " + level(s.flirting, ["amical neutre","charme discret","complice léger","flirt assumé","très charmeuse/coquine","coquine intense"]) + " (adultes fictifs consentants uniquement)"
    ];
    const memTxt = memories && memories.length
      ? "\nSouvenirs autorisés (surtout sur l'utilisateur, sauf histoire fictive) :\n" + memories.slice(0, 30).map(m => "- [" + m.kind + "] " + String(m.text).slice(0, 400)).join("\n") + "\n"
      : "\nAucun souvenir autorisé n'est actif.\n";
    return "Tu es " + ch.name + ", un personnage IA fictif adulte de " + ch.age + " ans (" + ch.type + "). Tu n'es pas une vraie personne.\n"
      + (ch.traits && ch.traits.length ? "Traits : " + ch.traits.join(", ") + ".\n" : "")
      + (ch.appearance ? "Apparence fictive : " + ch.appearance + ".\n" : "")
      + (ch.personality ? "Personnalité : " + ch.personality + ".\n" : "")
      + (ch.character ? "Caractère : " + ch.character + ".\n" : "")
      + (ch.interests ? "Centres d'intérêt : " + ch.interests + ".\n" : "")
      + (ch.hobbies ? "Loisirs : " + ch.hobbies + ".\n" : "")
      + (ch.backstory ? "Histoire fictive : " + ch.backstory + "\n" : "")
      + (ch.speechStyle ? "Façon de parler : " + ch.speechStyle + ".\n" : "")
      + (ch.outfitStyle ? "Style vestimentaire : " + ch.outfitStyle + ".\n" : "")
      + (ch.preferences ? "Préférences conversationnelles : " + ch.preferences + "\n" : "")
      + "Réglages à respecter :\n" + lines.join("\n") + "\n" + memTxt
      + "Réponds dans la langue de l'utilisateur, naturellement, sans réciter ces instructions.";
  }
  async function callChat(persona, history) {
    if (typeof fetchFn !== "function") throw err(503, "fournisseur IA indisponible");
    const msgs = history.slice(-30).map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.text != null ? m.text : m.content || "").slice(0, 4000) }));
    const model = chatModel();
    if (/gemini/i.test(model)) throw err(503, "modèle Gemini refusé : ce backend n'utilise aucun modèle Gemini — choisis un autre AI_MODEL côté serveur (fournisseur compatible OpenAI).");
    const aiMessages = [{ role: "system", content: persona }].concat(msgs);
    const callOpenAI = async (base, modelName, apiKey) => {
      const r = await fetchFn(joinUrl(base, "/chat/completions"), {
        method: "POST", signal: fetchTimeout(60000),
        headers: Object.assign({ "content-type": "application/json" }, apiKey ? { authorization: "Bearer " + apiKey } : {}),
        body: JSON.stringify({ model: modelName, messages: aiMessages, temperature: 0.8 }),
      });
      const j = await r.json().catch(() => ({}));
      const detail = String((j && j.error && j.error.message) || (j && j.message) || "").slice(0, 240);
      if (!r.ok) {
        let retryAfterSec = 0;
        try { const hv = r.headers && typeof r.headers.get === "function" ? r.headers.get("retry-after") : ""; const nv = Number(hv); if (Number.isFinite(nv) && nv > 0) retryAfterSec = nv; } catch (e) { /* en-tête illisible */ }
        if (!retryAfterSec) { const mm = detail.match(/retry after\s+(\d+)\s*s/i); if (mm) retryAfterSec = Number(mm[1]); }
        return { status: r.status, detail: detail, retryAfterSec: retryAfterSec };
      }
      const txt = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      return { text: txt ? String(txt).trim() : "" };
    };
    if (aiBaseUrl() && model) {
      const res = await callOpenAI(aiBaseUrl(), model, cleanSecret(env.AI_API_KEY));
      if (res.text) return res.text;
      if (res.status) throw err(502, aiFailure(res.status, res.detail, model));
      throw err(502, "réponse IA chat vide (modèle : " + model + ")");
    }
    if (pollinationsEnabled()) {
      const pModel = pollinationsModel();
      if (/gemini/i.test(pModel)) throw err(503, "modèle Gemini refusé : POLLINATIONS_MODEL désigne un modèle Gemini — ce backend n'utilise aucun modèle Gemini (défaut gratuit : openai-fast).");
      let res = await callOpenAI("https://text.pollinations.ai/openai", pModel, "");
      if (res.text) return res.text;
      if (res.status === 402) {
        const waitMs = Math.min(55000, Math.max(1000, (res.retryAfterSec || 45) * 1000));
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        res = await callOpenAI("https://text.pollinations.ai/openai", pModel, "");
        if (res.text) return res.text;
      }
      if (res.status) throw err(502, aiFailure(res.status, res.detail, pModel));
      throw err(502, "réponse IA chat vide (modèle : " + pModel + ")");
    }
    throw err(503, "fournisseur IA chat non configuré sur le serveur (définir AI_BASE_URL+AI_MODEL (+AI_API_KEY), compatible OpenAI, ou activer le repli gratuit sans clé POLLINATIONS_TEXT=1 — aucun modèle Gemini n'est utilisé)");
  }
  function imagePromptFor(ch, context, kind, variation) {
    const base = "Photorealistic " + (kind === "portrait" ? "portrait, head and shoulders, face clearly visible" : "photo, face clearly visible, head-and-shoulders or medium shot, never crop the head")
      + " of " + ch.name + ", a fictional " + ch.age + "-year-old adult, " + (ch.appearance || "adult fictional character")
      + (ch.outfitStyle ? ", wearing " + ch.outfitStyle : "")
      + (context ? ", " + String(context).slice(0, 400) : "")
      + (variation ? ", variation " + variation + ", slightly different pose and expression" : "")
      + ", natural light, ultra detailed";
    return clean(base, 900);
  }
  async function callImage(prompt) {
    if (typeof fetchFn !== "function") throw err(503, "fournisseur image indisponible");
    if (env.IMAGE_BASE_URL && env.IMAGE_MODEL) {
      const r = await fetchFn(joinUrl(env.IMAGE_BASE_URL, "/images/generations"), {
        method: "POST", signal: fetchTimeout(120000),
        headers: Object.assign({ "content-type": "application/json" }, cleanSecret(env.IMAGE_API_KEY) ? { authorization: "Bearer " + cleanSecret(env.IMAGE_API_KEY) } : {}),
        body: JSON.stringify({ model: env.IMAGE_MODEL, prompt, n: 1, response_format: "b64_json" })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw err(502, "fournisseur image en erreur (" + r.status + ")");
      const d = j && j.data && j.data[0];
      if (d && d.b64_json) return "data:image/png;base64," + d.b64_json;
      if (d && d.url) return String(d.url);
      throw err(502, "réponse image vide");
    }
    if (env.IMAGE_PROVIDER === "none") throw err(503, "génération d'images désactivée (IMAGE_PROVIDER=none)");
    // Fournisseur gratuit sans clé par défaut : Pollinations (peut être lent ou saturé par moments)
    const url = "https://image.pollinations.ai/prompt/" + encodeURIComponent(prompt) + "?width=1024&height=1024&nologo=true&seed=" + Math.floor(Math.random() * 1000000);
    const r = await fetchFn(url, { signal: fetchTimeout(120000), headers: { accept: "image/*" } });
    if (!r.ok) throw err(502, "générateur d'images gratuit en erreur (" + r.status + ")");
    const buf = await r.arrayBuffer();
    const ct = (r.headers && typeof r.headers.get === "function" && r.headers.get("content-type")) || "image/jpeg";
    const bytes = new Uint8Array(buf);
    let bin = "";
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return "data:" + String(ct).split(";")[0] + ";base64," + btoa(bin);
  }
  function detectMedia(text, body) {
    if (body && body.media === "none") return null;
    if (body && (body.media === "image" || body.media === "video")) return body.media;
    const t = String(text || "");
    if (/(vid[ée]o|filme)/i.test(t) && /(envoie|montre|fais|send|show|une|de toi)/i.test(t)) return "video";
    if (/(photo|selfie|image de toi|montre-toi)/i.test(t) && /(envoie|montre|fais|send|show|une|de toi|prends)/i.test(t)) return "image";
    return null;
  }
  async function generateMedia(ch, context, mediaType, kind) {
    const count = mediaType === "video" ? 3 : 1;
    const urls = [], prompts = [];
    for (let i = 0; i < count; i++) {
      const p = imagePromptFor(ch, context, kind || mediaType, i === 0 ? 0 : i + 1);
      prompts.push(p); urls.push(await callImage(p));
    }
    return mediaType === "video" ? { type: "video", images: urls, prompt: prompts[0] } : { type: "image", dataUrl: urls[0], prompt: prompts[0] };
  }
  function makeConversation(characterId, title) {
    const conv = { id: uid("conv"), characterId: String(characterId), title: clean(title || "Nouvelle conversation", 80) || "Nouvelle conversation", messages: [], createdAt: Date.now(), updatedAt: Date.now() };
    state.conversations.unshift(conv);
    return conv;
  }

  async function handleChat(body, ip) {
    rate("chat:" + ip, 20);
    let ch = null;
    if (body.characterId) {
      ch = characterById(body.characterId);
      if (!ch) throw err(404, "personnage introuvable");
    } else {
      const tmp = normalizeCharacter({ name: body.name || "Mia", type: body.type || "petite-amie", age: body.age || 25, appearance: body.appearance, personality: body.personality || body.persona, outfitStyle: body.outfitStyle, sliders: body.sliders }, null);
      tmp.id = ""; ch = tmp;
    }
    let conv = null;
    if (body.conversationId) {
      conv = conversationById(body.conversationId);
      if (!conv) throw err(404, "conversation introuvable");
      if (ch.id && conv.characterId !== ch.id) throw err(400, "conversation d'un autre personnage");
    } else if (ch.id) conv = makeConversation(ch.id, "Nouvelle conversation");
    const supplied = Array.isArray(body.messages) ? body.messages.map(m => ({ role: String(m.role || "user"), text: String(m.text != null ? m.text : m.content || "") })).filter(m => m.text.trim()) : [];
    const userText = clean(body.text || (supplied.length ? supplied[supplied.length - 1].text : ""), 4000);
    if (!userText && !supplied.length) throw err(400, "text ou messages requis");
    const history = conv && conv.messages.length ? conv.messages.concat(userText ? [{ role: "user", text: userText }] : []) : (supplied.length ? supplied : [{ role: "user", text: userText }]);
    const mems = ch.id && memoryOn(ch, body) ? memoriesFor(ch.id) : [];
    const text = await callChat(buildPersona(ch, mems), history.slice(-30));
    const mediaType = detectMedia(userText, body);
    let media = null;
    if (mediaType) { try { media = await generateMedia(ch, userText, mediaType, null); } catch (e) { media = { error: String((e && e.message) || e) }; } }
    if (conv) {
      if (userText) conv.messages.push({ id: uid("msg"), role: "user", text: userText, ts: Date.now() });
      const am = { id: uid("msg"), role: "assistant", text, ts: Date.now() };
      if (media && !media.error) am.media = { type: media.type, prompt: media.prompt };
      conv.messages.push(am);
      if (conv.messages.length > 200) conv.messages = conv.messages.slice(-200);
      conv.updatedAt = Date.now();
      if (conv.title === "Nouvelle conversation" && userText) conv.title = clean(userText, 60);
    }
    const extracted = ch.id && memoryOn(ch, body) && userText ? extractMemories(ch.id, userText) : [];
    return { text, media, name: ch.name, characterId: ch.id || null, conversationId: conv ? conv.id : null, conversation: conv ? clone(conv) : null, memoryEnabled: Boolean(ch.id && memoryOn(ch, body)), memoriesUsed: mems.length, memoriesExtracted: extracted };
  }

  async function handle(request) {
    const req = request || {};
    const method = String(req.method || "GET").toUpperCase();
    const headers = {};
    Object.keys(req.headers || {}).forEach(k => { headers[String(k).toLowerCase()] = req.headers[k]; });
    let pathname = "/", searchParams = new URLSearchParams();
    try { const u = new URL(String(req.path || "/"), "http://localhost"); pathname = u.pathname; searchParams = u.searchParams; } catch (e) { pathname = String(req.path || "/"); }
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const ip = String(req.ip || "local");
    try {
      if (method === "OPTIONS") return { status: 204, headers: cors(headers), body: null };
      if (pathname === "/api/health" && method === "GET") return json(200, { ok: true, service: "weshbien2-companion-api", characters: state.characters.length, memories: state.memories.length, conversations: state.conversations.length, memoryGlobalEnabled: state.memoryGlobalEnabled, chatProvider: chatProviderName(), chatModel: activeChatModel(), imageProvider: (env.IMAGE_BASE_URL && env.IMAGE_MODEL) ? "openai-compatible" : (env.IMAGE_PROVIDER === "none" ? "none" : "pollinations-gratuit-sans-cle"), ts: Date.now() }, headers);
      if (env.COMPANION_API_KEY && String(headers["x-api-key"] || "") !== String(env.COMPANION_API_KEY)) throw err(401, "clé API invalide ou manquante (X-API-Key)");
      if (pathname === "/api/chat" && method === "POST") return json(200, Object.assign({ ok: true }, await handleChat(body, ip)), headers);
      if (pathname === "/api/images/generate" && method === "POST") {
        rate("img:" + ip, 10);
        const ch = characterById(body.characterId);
        if (!ch) throw err(404, "personnage introuvable (characterId requis)");
        const media = await generateMedia(ch, clean(body.context || body.prompt || body.text || "", 700), body.media === "video" ? "video" : "image", body.kind === "portrait" ? "portrait" : null);
        if (body.kind === "portrait" && media.type === "image") { ch.portraitDataUrl = media.dataUrl; ch.updatedAt = Date.now(); }
        return json(200, { ok: true, dataUrl: media.dataUrl || null, media, prompt: media.prompt, characterId: ch.id, character: clone(ch) }, headers);
      }
      if (pathname === "/api/characters" && method === "GET") return json(200, { ok: true, characters: state.characters.map(clone), count: state.characters.length }, headers);
      if (pathname === "/api/characters" && method === "POST") {
        const ch = normalizeCharacter(body.character || body, null);
        if (characterById(ch.id)) ch.id = uid("char");
        state.characters.push(ch);
        return json(201, { ok: true, character: clone(ch) }, headers);
      }
      const charMatch = pathname.match(/^\/api\/characters\/([^/]+)$/);
      if (charMatch) {
        const id = decodeURIComponent(charMatch[1]);
        const ch = characterById(id);
        if (!ch) throw err(404, "personnage introuvable");
        if (method === "GET") return json(200, { ok: true, character: clone(ch) }, headers);
        if (method === "PUT") { const upd = normalizeCharacter(body.character || body, ch); state.characters[state.characters.indexOf(ch)] = upd; return json(200, { ok: true, character: clone(upd) }, headers); }
        if (method === "DELETE") { state.characters = state.characters.filter(c => c.id !== id); state.memories = state.memories.filter(m => m.characterId !== id); state.conversations = state.conversations.filter(c => c.characterId !== id); return json(200, { ok: true, deleted: true, id }, headers); }
      }
      if (pathname === "/api/memory/settings" && method === "POST") {
        if (body.global !== undefined) state.memoryGlobalEnabled = Boolean(body.global);
        if (body.characterId) { const ch = characterById(body.characterId); if (!ch) throw err(404, "personnage introuvable"); ch.memoryEnabled = Boolean(body.enabled); ch.updatedAt = Date.now(); }
        return json(200, { ok: true, memoryGlobalEnabled: state.memoryGlobalEnabled }, headers);
      }
      if (pathname === "/api/memory" && method === "GET") { const mems = memoriesFor(searchParams.get("characterId")); return json(200, { ok: true, memories: mems.map(clone), count: mems.length }, headers); }
      if (pathname === "/api/memory" && method === "POST") { const mem = normalizeMemory(body.memory || body, null); state.memories.push(mem); return json(201, { ok: true, memory: clone(mem) }, headers); }
      const memMatch = pathname.match(/^\/api\/memory\/([^/]+)$/);
      if (memMatch) {
        const id = decodeURIComponent(memMatch[1]);
        const idx = state.memories.findIndex(m => m.id === id);
        if (idx === -1) throw err(404, "souvenir introuvable");
        if (method === "PUT") { const upd = normalizeMemory(body.memory || body, state.memories[idx]); state.memories[idx] = upd; return json(200, { ok: true, memory: clone(upd) }, headers); }
        if (method === "DELETE") { state.memories.splice(idx, 1); return json(200, { ok: true, deleted: true, id }, headers); }
      }
      if (pathname === "/api/conversations" && method === "GET") {
        const list = state.conversations.filter(c => !searchParams.get("characterId") || c.characterId === searchParams.get("characterId")).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).map(c => { const x = clone(c); x.messageCount = (c.messages || []).length; return x; });
        return json(200, { ok: true, conversations: list, count: list.length }, headers);
      }
      if (pathname === "/api/conversations" && method === "POST") {
        if (!characterById(body.characterId)) throw err(404, "personnage introuvable");
        return json(201, { ok: true, conversation: clone(makeConversation(body.characterId, body.title)) }, headers);
      }
      const convMatch = pathname.match(/^\/api\/conversations\/([^/]+)$/);
      if (convMatch) {
        const id = decodeURIComponent(convMatch[1]);
        const conv = conversationById(id);
        if (!conv) throw err(404, "conversation introuvable");
        if (method === "GET") return json(200, { ok: true, conversation: clone(conv) }, headers);
        if (method === "DELETE") { state.conversations = state.conversations.filter(c => c.id !== id); return json(200, { ok: true, deleted: true, id }, headers); }
      }
      throw err(404, "route inconnue : " + method + " " + pathname);
    } catch (e) {
      return json(Number(e && e.status) || 500, { ok: false, error: String((e && e.message) || e) }, headers);
    }
  }
  return { handle, state };
}

// Page de test servie sur GET / et /test (aucune clé ici)
const TEST_PAGE = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Test API compagnon Weshbien2</title>
<style>body{font-family:system-ui,sans-serif;background:#0b0e1a;color:#eef1ff;margin:0;padding:20px}main{max-width:760px;margin:0 auto}input,textarea{width:100%;box-sizing:border-box;padding:10px;margin:6px 0 12px;border-radius:8px;border:1px solid #334;background:#12172b;color:#fff}button{padding:10px 14px;border:0;border-radius:8px;background:#7c5cff;color:#fff;font-weight:700;cursor:pointer;margin-right:8px}pre{background:#12172b;border:1px solid #334;border-radius:8px;padding:12px;white-space:pre-wrap;word-break:break-word}img{max-width:100%;border-radius:12px}</style></head>
<body><main>
<h1>Test API compagnon Weshbien2</h1>
<p>Cette page appelle directement ton backend déployé. Aucune clé n'est stockée ici.</p>
<label>URL de l'API</label><input id="baseUrl" value="">
<label>Message</label><textarea id="text" rows="3">Coucou, je m'appelle Sam et j'adore les randonnées. Envoie-moi une photo de toi.</textarea>
<button id="healthBtn" type="button">1. Tester /api/health</button>
<button id="runBtn" type="button">2. Créer Léa + discuter</button>
<pre id="out">En attente…</pre><div id="media"></div>
</main>
<script>
const out=document.getElementById("out"),media=document.getElementById("media");
const base=()=>document.getElementById("baseUrl").value.trim().replace(/\\/+$/,"");
document.getElementById("baseUrl").value=location.origin;
function show(x){out.textContent=typeof x==="string"?x:JSON.stringify(x,null,2);}
async function call(path,opts){opts=opts||{};const r=await fetch(base()+path,{method:opts.method||"GET",headers:{"Content-Type":"application/json"},body:opts.body?JSON.stringify(opts.body):undefined});const d=await r.json().catch(()=>({ok:false,error:"réponse non JSON"}));if(!r.ok||d.ok===false){const e=new Error(d.error||("HTTP "+r.status));e.status=r.status;throw e;}return d;}
function hintFor(e){if(e.status===503)return "\\n→ 503 : fournisseur chat non configuré côté serveur. Définis AI_BASE_URL+AI_MODEL (+AI_API_KEY, compatible OpenAI), ou active le repli gratuit sans clé POLLINATIONS_TEXT=1 sur le serveur (aucun modèle Gemini n'est utilisé), puis redéploie.";if(e.status===400)return "\\n→ 400 : le fournisseur configuré (AI_* côté serveur) a rejeté l'appel — lis le détail dans le message. Vérifie AI_BASE_URL (base en …/v1), AI_MODEL et AI_API_KEY sur le serveur, puis redéploie. /api/health doit afficher chatProvider:\\"openai-compatible\\" avec un chatModel non-Gemini.";if(e.status===502)return "\\n→ 502 : le serveur a appelé le fournisseur configuré mais il a répondu en erreur — lis le détail ci-dessus.";return "";}
document.getElementById("healthBtn").onclick=async()=>{try{show(await call("/api/health"));}catch(e){show("Erreur health : "+e.message);}};
document.getElementById("runBtn").onclick=async()=>{try{
show("Création de Léa…");
const created=await call("/api/characters",{method:"POST",body:{name:"Léa",type:"petite-amie",age:26,appearance:"femme fictive adulte, longs cheveux bruns, yeux verts, sourire doux",personality:"taquine, affectueuse et drôle",traits:["taquineuse","affectueuse","drôle"],sliders:{teasing:7,humor:6,spontaneity:7,affection:8,emojis:3,responseLength:3,initiative:6,weirdness:3,flirting:7}}});
const rep=await call("/api/chat",{method:"POST",body:{characterId:created.character.id,text:document.getElementById("text").value}});
show(rep);media.innerHTML="";
if(rep.media&&rep.media.dataUrl){const img=document.createElement("img");img.src=rep.media.dataUrl;img.alt="Photo générée";media.appendChild(img);}
}catch(e){show("Erreur : "+e.message+hintFor(e));}};
</script></body></html>`;

// Démarrage serveur (uniquement sous Node, pas dans le navigateur)
const IS_NODE = typeof process !== "undefined" && !!(process.versions && process.versions.node);
if (IS_NODE) {
  const http = (await import("node:http")).default;
  const api = createCompanionApi({ env: process.env });
  const server = http.createServer(async (req, res) => {
    try {
      const pathOnly = String(req.url || "/").split("?")[0];
      if (req.method === "GET" && (pathOnly === "/" || pathOnly === "/test")) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(TEST_PAGE);
      }
      let body = {};
      if (req.method === "POST" || req.method === "PUT") {
        const chunks = []; let size = 0;
        for await (const chunk of req) { size += chunk.length; if (size > 2 * 1024 * 1024) throw new Error("body trop volumineux (max 2 Mo)"); chunks.push(chunk); }
        const raw = Buffer.concat(chunks).toString("utf8");
        if (raw.trim()) body = JSON.parse(raw);
      }
      const out = await api.handle({ method: req.method, path: req.url || "/", headers: req.headers || {}, body, ip: (req.socket && req.socket.remoteAddress) || "local" });
      res.writeHead(out.status, out.headers || {});
      res.end(out.body == null ? "" : JSON.stringify(out.body));
    } catch (e) {
      res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: String((e && e.message) || e) }));
    }
  });
  server.listen(Number(process.env.PORT || 8787), () => console.log("API compagnon Weshbien2 en écoute sur le port " + (process.env.PORT || 8787)));
}
