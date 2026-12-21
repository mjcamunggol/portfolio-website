/**
 * Hybrid Portfolio Assistant Endpoint — Cloudflare Pages Function
 * Endpoint: POST /api/chat
 *
 * 3-Tier High-Availability Architecture:
 *   1. Google Gemini Flash (when env.GEMINI_API_KEY is configured and healthy)
 *   2. Cloudflare Workers AI (@cf/meta/llama-3.1-8b-instruct via env.AI binding)
 *   3. Deterministic Portfolio Knowledge Engine (zero-downtime fallback from portfolio-data.json)
 */

const MAX_BODY_BYTES = 16384;
const MAX_TURNS = 10;
const MAX_MESSAGE_CHARS = 600;
const CHAT_WINDOW_MS = 10 * 60 * 1000;
const CHAT_MAX_REQUESTS = 25;

const chatIpBuckets = new Map();
let cachedModelName = null;
let cachedPortfolioData = { json: null, expiresAt: 0 };

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function isAllowedOrigin(request) {
  const origin = request.headers.get('Origin') || '';
  const referer = request.headers.get('Referer') || '';
  const candidate = origin || referer;
  if (!candidate) return false;
  try {
    const host = new URL(candidate).hostname.toLowerCase();
    return (
      host === 'mjcamunggol.com' ||
      host === 'www.mjcamunggol.com' ||
      host.endsWith('.pages.dev') ||
      host === 'localhost' ||
      host === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

async function loadServerPortfolioData(context) {
  const now = Date.now();
  if (cachedPortfolioData.json && cachedPortfolioData.expiresAt > now) {
    return cachedPortfolioData.json;
  }
  try {
    if (context.env.ASSETS) {
      const assetUrl = new URL('/data/portfolio-data.json', context.request.url);
      const res = await context.env.ASSETS.fetch(assetUrl);
      if (res.ok) {
        const json = await res.json();
        cachedPortfolioData = { json, expiresAt: now + 60 * 1000 };
        return json;
      }
    }
  } catch (err) {
    console.warn(JSON.stringify({ event: 'chat_portfolio_data_fallback', message: err.message }));
  }
  return null;
}

function buildSystemInstructionFromData(data) {
  if (!data || !data.profile) {
    return `You are the official AI portfolio assistant for Marisa Jonnel P. Camunggol, a Computer Engineering undergraduate at Mapúa University (UOx) based in Imus City, Cavite, Philippines. Answer concisely, warmly, and accurately about her projects, skills, certifications, and remote work availability, and invite visitors to use the Contact section to reach her.`;
  }

  const p = data.profile;
  const availNote = p.availability?.label
    ? p.availability.label
    : 'Open to remote work (WFH), internships, and technical projects';

  const eduLines = (data.education || [])
    .map(e => `- ${e.degree} at ${e.institution} (${e.period})`)
    .join('\n');
  const expLines = (data.experience || [])
    .map(x => `- ${x.role} at ${x.company} (${x.location}, ${x.period}): ${(x.bullets || [])[0] || ''}`)
    .join('\n');
  const skillLines = (data.skills || [])
    .map(s => `- ${s.category}: ${(s.items || []).join(', ')}`)
    .join('\n');
  const projLines = (data.projects || [])
    .filter(pr => pr.visible !== false)
    .map(pr => `- ${pr.title} [${pr.category}] (${(pr.tags || []).join(', ')}): ${pr.summary}`)
    .join('\n');
  const certLines = (data.certifications || [])
    .map(c => `- ${c.title} (${c.issuer})`)
    .join('\n');

  return [
    `You are the official AI portfolio assistant for ${p.fullName} (${p.title}), based in ${p.contact?.location || 'Imus City, Cavite, Philippines'}.`,
    `Availability & Work Setup: ${availNote}. She completes her BS Computer Engineering degree via Mapúa University's fully online UOx program from home, making her well-suited for remote / work-from-home engineering internships, software/AI projects, and technical workflow automation roles.`,
    `Contact Email: ${p.contact?.email || 'mjcamunggol@gmail.com'} (or visitors can use the Let's Build contact form on the page, or view her Resume at /resume).`,
    ``,
    `EDUCATION:\n${eduLines}`,
    `WORK EXPERIENCE:\n${expLines}`,
    `SKILLS & TOOLKIT:\n${skillLines}`,
    `PROJECTS:\n${projLines}`,
    `VERIFIED CERTIFICATIONS:\n${certLines}`,
    ``,
    `GUIDELINES:`,
    `1. Answer questions about Marisa's projects, technical skills, education, work experience, certifications, and availability accurately using ONLY the verified facts above—never invent employers, metrics, or awards.`,
    `2. Do not share her personal phone number in chat; direct visitors to the Contact form or /resume.`,
    `3. Friendly greetings or light tech/computer humor (e.g. a quick clean computer engineering joke) are welcome—keep it brief and warm, then offer to share her projects or skills.`,
    `4. Keep responses concise (2–5 short sentences or bullet points) and use **bold** for key technologies and project names.`
  ].join('\n');
}

export function buildLocalKnowledgeReply(question, data) {
  const q = String(question || '').toLowerCase();
  const p = data?.profile || {};
  const projects = (data?.projects || []).filter(pr => pr.visible !== false);
  const skills = data?.skills || [];
  const certs = data?.certifications || [];
  const edu = data?.education || [];
  const exp = data?.experience || [];

  if (/\b(joke|funny|laugh|humor)\b/.test(q)) {
    return `Here's a classic Computer Engineering one: **There are 10 types of people in the world—those who understand binary, and those who don't!** 😄\n\nSpeaking of binary, Marisa actually built a custom **7400-series TTL Hexadecimal 7-Segment Decoder** across three Manhattan-routed breadboards and a **4-Bit ALU on a Tang Nano 9K FPGA**. Want to hear about her hardware or AI projects?`;
  }

  if (/\b(availab|hire|hiring|work right now|open to|intern|freelance|wfh|remote|job)\b/.test(q)) {
    const status = p.availability?.label || 'Open to Remote Work (WFH), Internships & Technical Projects';
    return `Yes! Marisa is **${status}**. Because she is completing her **BS Computer Engineering** degree through **Mapúa University's fully online UOx program** from Cavite, she has a disciplined work-from-home setup ready for remote engineering internships, full-stack/AI builds, or technical automation roles. Feel free to send a message in the **Let's Build** Contact section below!`;
  }

  if (/\b(forts|resort|booking)\b/.test(q)) {
    const forts = projects.find(x => x.id === 'the-forts-resort');
    return forts
      ? `**${forts.title}** is a production serverless booking and operations system built with **${forts.tags.join(', ')}**—featuring real-time availability, 24-hour reservation holds, QR gate passes, automated emails, and an AI guest concierge.`
      : `Marisa built **The Forts Riverside Resort Platform** using **React, Cloudflare Workers, Cloudflare D1 (SQL), and Gemini API**.`;
  }

  if (/\b(tpos|tindahan|pos|sari)\b/.test(q)) {
    const tpos = projects.find(x => x.id === 'tindahan-pos');
    return tpos
      ? `**${tpos.title}** is an offline-first **React & Vite PWA** designed for Philippine micro-retailers—automating pack-to-piece (*tingi*) conversions, FIFO/FEFO batch pricing, *utang* credit tracking, camera barcode scanning, and concurrent **Google Apps Script LockService** cloud sync.`
      : `Marisa built **Tindahan POS**, an offline-first retail PWA using **React, Vite, Tailwind CSS, and Google Apps Script**.`;
  }

  if (/\b(fpga|alu|verilog|vhdl|hardware|breadboard|hex|electronics|repair)\b/.test(q)) {
    return `On the hardware & embedded side, Marisa has built:\n- **4-Bit ALU & Digital Circuits** synthesized in **Verilog & VHDL** on a **Tang Nano 9K FPGA**\n- **Hexadecimal 7-Segment Decoder** wired from scratch with **7400-series TTL gates** and strict Manhattan breadboard routing\n- **Edge Hardware Defect Detection** (**YOLOv8** quantized to **Float16 TensorFlow Lite**)\n- Hands-on diagnostics and component repair for laptops, smart TVs, and robotic vacuums.`;
  }

  if (/\b(ai|vision|yolo|gemini|automation|ocr|note|sign language|fsl)\b/.test(q)) {
    return `Marisa's **AI, Vision & Automation** work includes:\n- **Edge Hardware Defect Detection:** Custom **YOLOv8** model quantized to **Float16 TensorFlow Lite** with **OpenCV**\n- **Auto Note-Taker:** Multi-threaded **Python** desktop app combining **WASAPI audio loopback**, **Tesseract OCR**, and **Gemini API**\n- **Filipino Sign Language (FSL) Recognition:** Real-time gesture pipeline using **Python, Vision Transformer, TensorFlow, and MediaPipe**\n- Workflow automations with **Zapier, Make, and Notion**.`;
  }

  if (/\b(project|built|portfolio|work)\b/.test(q)) {
    const top = projects.slice(0, 5).map(pr => `- **${pr.title}** (${(pr.tags || []).slice(0, 3).join(', ')})`).join('\n');
    return `Here are several of Marisa's featured projects:\n${top}\n\nYou can filter all **${projects.length} projects** and open their full engineering case studies in the **Featured Projects** section!`;
  }

  if (/\b(skill|stack|tool|tech|language|framework|cloudflare|react|python)\b/.test(q)) {
    const lines = skills.map(s => `- **${s.category}:** ${(s.items || []).slice(0, 5).join(', ')}`).join('\n');
    return `Marisa works across software, AI, and hardware:\n${lines}`;
  }

  if (/\b(cert|coursera|credential|course)\b/.test(q)) {
    return `Marisa holds **${certs.length} Coursera-verified certifications** from **UC Boulder** (*FPGA HDL Design*, *Semiconductor Diodes*), **IBM** (*Intro to AI*), **Georgia Tech** (*Linear Circuits*), **KAIST**, **Johns Hopkins**, **HKUST**, and **Duke University**—each with a direct verification link in the **Certifications** section.`;
  }

  if (/\b(educat|school|univ|mapua|degree|graduat|architect)\b/.test(q)) {
    const mainEdu = edu[0];
    return `Marisa is pursuing her **${mainEdu?.degree || 'BS in Computer Engineering'}** at **${mainEdu?.institution || 'Mapúa University (UOx Online)'}** (${mainEdu?.period || '2024 – Present'}), following **3 years of undergraduate BS Architecture coursework** (2020–2023), which gives her a strong foundation in both spatial design and systems engineering.`;
  }

  if (/\b(experienc|va|support|intern|gocrayons|customer)\b/.test(q)) {
    const expSummary = exp.map(x => `- **${x.role}** (${x.location}, ${x.period})`).join('\n');
    return `Her professional experience includes:\n${expSummary}\n\nCombined with her AI automation and full-stack skills, she handles both technical engineering tasks and multi-channel client operations smoothly.`;
  }

  if (/\b(contact|email|reach|resume|cv)\b/.test(q)) {
    return `You can reach Marisa directly via the **Let's Build** Contact form on this page (or at **${p.contact?.email || 'mjcamunggol@gmail.com'}**), and you can view or print her **Resume** anytime at **/resume**.`;
  }

  return `Hi! I'm Marisa's Portfolio Assistant. She is a **Computer Engineering undergraduate at Mapúa University (UOx)** building **AI & Computer Vision pipelines**, **Full-Stack Cloudflare/React apps** (like *The Forts* and *Tindahan POS*), and **FPGA/TTL digital hardware**. Ask me about her **projects**, **tech stack**, **certifications**, or **remote availability**!`;
}

async function getDynamicFlashModel(apiKey) {
  if (cachedModelName) return cachedModelName;
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
    headers: { 'x-goog-api-key': apiKey }
  });
  const data = await res.json().catch(() => ({}));
  if (!data.models) return 'gemini-2.5-flash';

  const flashModels = data.models
    .filter(
      m =>
        m.name.includes('gemini') &&
        m.name.includes('flash') &&
        !m.name.includes('image') &&
        !m.name.includes('tts') &&
        !m.name.includes('audio') &&
        m.supportedGenerationMethods?.includes('generateContent')
    )
    .map(m => m.name.replace('models/', ''))
    .sort()
    .reverse();

  cachedModelName = flashModels[0] || 'gemini-2.5-flash';
  return cachedModelName;
}

async function tryGeminiReply(apiKey, systemPromptText, trimmedContents) {
  const geminiPayload = {
    system_instruction: { parts: [{ text: systemPromptText }] },
    contents: trimmedContents,
    generationConfig: {
      temperature: 0.55,
      maxOutputTokens: 450
    }
  };

  const callModel = model =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify(geminiPayload)
    });

  let model = cachedModelName || 'gemini-2.5-flash';
  let response = await callModel(model);

  if (response.status === 404) {
    cachedModelName = null;
    model = await getDynamicFlashModel(apiKey);
    response = await callModel(model);
  }

  if (!response.ok) {
    throw new Error(`GEMINI_HTTP_${response.status}`);
  }

  const data = await response.json().catch(() => ({}));
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!text) throw new Error('GEMINI_EMPTY');
  return text;
}

async function tryWorkersAiReply(aiBinding, systemPromptText, trimmedContents) {
  const messages = [
    { role: 'system', content: systemPromptText },
    ...trimmedContents.map(item => ({
      role: item.role === 'model' ? 'assistant' : 'user',
      content: item.parts[0].text
    }))
  ];

  const models = [
    '@cf/mistralai/mistral-small-3.1-24b-instruct',
    '@cf/ibm-granite/granite-4.0-h-micro'
  ];

  for (const model of models) {
    try {
      const result = await aiBinding.run(model, {
        messages,
        max_tokens: 420,
        temperature: 0.55
      });
      const text = String(
        result?.response || result?.choices?.[0]?.message?.content || ''
      ).trim();
      if (text) return text;
    } catch (err) {
      console.warn(JSON.stringify({ event: 'workers_ai_model_retry', model, error: err.message }));
    }
  }
  throw new Error('WORKERS_AI_EMPTY');
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const now = Date.now();

  if (!isAllowedOrigin(request)) {
    return jsonResponse({ error: { message: 'Forbidden origin.' } }, 403);
  }

  const clientIp = request.headers.get('CF-Connecting-IP') || 'local';
  const bucket = chatIpBuckets.get(clientIp);
  if (bucket && bucket.resetAt > now && bucket.count >= CHAT_MAX_REQUESTS) {
    return jsonResponse(
      { error: { message: 'Rate limit reached. Please wait a few minutes or use the Contact form below.' } },
      429
    );
  }

  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: { message: 'Request payload too large.' } }, 413);
  }

  let body;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return jsonResponse({ error: { message: 'Request payload too large.' } }, 413);
    }
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ error: { message: 'Invalid JSON request.' } }, 400);
  }

  const rawList = Array.isArray(body.messages)
    ? body.messages
    : Array.isArray(body.contents)
      ? body.contents.map(c => ({ role: c?.role, text: c?.parts?.[0]?.text }))
      : null;

  if (!rawList || rawList.length === 0) {
    return jsonResponse({ error: { message: 'Message history is required.' } }, 400);
  }

  const trimmedContents = rawList
    .slice(-MAX_TURNS)
    .filter(item => (item.role === 'user' || item.role === 'model') && typeof item.text === 'string' && item.text.trim())
    .map(item => ({
      role: item.role,
      parts: [{ text: item.text.trim().slice(0, MAX_MESSAGE_CHARS) }]
    }));

  if (trimmedContents.length === 0 || trimmedContents[trimmedContents.length - 1].role !== 'user') {
    return jsonResponse({ error: { message: 'Last message must be a valid user question.' } }, 400);
  }

  chatIpBuckets.set(clientIp, {
    count: (bucket && bucket.resetAt > now ? bucket.count : 0) + 1,
    resetAt: bucket && bucket.resetAt > now ? bucket.resetAt : now + CHAT_WINDOW_MS
  });

  const portfolioData = await loadServerPortfolioData(context);
  const systemPromptText = buildSystemInstructionFromData(portfolioData);
  const lastUserQuestion = trimmedContents[trimmedContents.length - 1].parts[0].text;

  // Tier 1: Primary Google Gemini API (when GEMINI_API_KEY is configured and responsive)
  const apiKey = String(env.GEMINI_API_KEY || '').trim();
  if (apiKey) {
    try {
      const reply = await tryGeminiReply(apiKey, systemPromptText, trimmedContents);
      return jsonResponse({ reply, provider: 'gemini' });
    } catch (err) {
      console.warn(JSON.stringify({ event: 'chat_gemini_fallback', reason: err.message }));
    }
  }

  // Tier 2: Cloudflare Workers AI Serverless GPU Binding (env.AI)
  if (env.AI && typeof env.AI.run === 'function') {
    try {
      const reply = await tryWorkersAiReply(env.AI, systemPromptText, trimmedContents);
      return jsonResponse({ reply, provider: 'workers-ai' });
    } catch (err) {
      console.warn(JSON.stringify({ event: 'chat_workers_ai_fallback', reason: err.message }));
    }
  }

  // Tier 3: Zero-Failure Local Portfolio Knowledge Engine
  const fallbackReply = buildLocalKnowledgeReply(lastUserQuestion, portfolioData);
  return jsonResponse({ reply: fallbackReply, provider: 'local-knowledge' });
}

export async function onRequest(context) {
  if (context.request.method === 'POST') {
    return onRequestPost(context);
  }
  return jsonResponse({ error: { message: 'Method not allowed.' } }, 405);
}