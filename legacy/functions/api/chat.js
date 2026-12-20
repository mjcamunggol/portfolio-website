/**
 * Hardened Gemini Portfolio Assistant Endpoint — Cloudflare Pages Function
 * Endpoint: POST /api/chat
 *
 * Dynamically loads data/portfolio-data.json via Cloudflare Pages ASSETS binding so
 * the AI assistant stays 100% synchronized with edits to the website & resume, while
 * locking system instructions, token limits, origin checks, and rate limits on the server.
 */

const MAX_BODY_BYTES = 16384;
const MAX_TURNS = 10;
const MAX_MESSAGE_CHARS = 600;
const CHAT_WINDOW_MS = 10 * 60 * 1000;
const CHAT_MAX_REQUESTS = 20;

const chatIpBuckets = new Map();
let cachedModelName = null;
let cachedSystemPrompt = { text: null, expiresAt: 0 };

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

function buildSystemInstructionFromData(data) {
  if (!data || !data.profile) {
    return `You are the AI portfolio assistant for Marisa Jonnel P. Camunggol, a Computer Engineering undergraduate at Mapúa University (UOx) based in Imus City, Cavite, Philippines. Answer concisely and accurately about her projects, skills, certifications, and remote availability, and invite visitors to use the Contact section to get in touch.`;
  }

  const p = data.profile;
  const eduLines = (data.education || [])
    .map(e => `- ${e.degree} at ${e.institution} (${e.period})`)
    .join('\n');
  const expLines = (data.experience || [])
    .map(x => `- ${x.role} (${x.location}, ${x.period}): ${(x.bullets || [])[0] || ''}`)
    .join('\n');
  const skillLines = (data.skills || [])
    .map(s => `- ${s.category}: ${(s.items || []).join(', ')}`)
    .join('\n');
  const projLines = (data.projects || [])
    .map(pr => `- ${pr.title} [${pr.category}] (${(pr.tags || []).join(', ')}): ${pr.summary}`)
    .join('\n');
  const certLines = (data.certifications || [])
    .map(c => `- ${c.title} (${c.issuer})`)
    .join('\n');

  return [
    `You are the official AI portfolio assistant for ${p.fullName} (${p.title}), based in ${p.contact?.location || 'Cavite, Philippines'}.`,
    `Current Availability: ${p.availability?.active ? p.availability.label : 'Please inquire via the Contact form'}.`,
    `She is completing her BS Computer Engineering degree via Mapúa University's fully online UOx program from home, making her highly disciplined for remote / work-from-home engineering internships, technical projects, and AI/workflow automation roles.`,
    ``,
    `EDUCATION:\n${eduLines}`,
    `EXPERIENCE:\n${expLines}`,
    `SKILLS & TOOLKIT:\n${skillLines}`,
    `PROJECTS:\n${projLines}`,
    `VERIFIED CERTIFICATIONS:\n${certLines}`,
    ``,
    `STRICT RULES:`,
    `1. Only answer questions related to Marisa's background, engineering projects, skills, certifications, education, work experience, and availability.`,
    `2. Never invent metrics, employers, awards, or credentials not listed above. Do not share her personal phone number in chat; direct visitors to the Contact form on the page or her Resume page (/resume.html).`,
    `3. Keep replies warm, concise (2–5 short sentences or bullet points), and use **bold** markdown for key technologies and project names.`
  ].join('\n');
}

async function getServerSystemPrompt(context) {
  const now = Date.now();
  if (cachedSystemPrompt.text && cachedSystemPrompt.expiresAt > now) {
    return cachedSystemPrompt.text;
  }
  try {
    if (context.env.ASSETS) {
      const assetUrl = new URL('/data/portfolio-data.json', context.request.url);
      const res = await context.env.ASSETS.fetch(assetUrl);
      if (res.ok) {
        const json = await res.json();
        const prompt = buildSystemInstructionFromData(json);
        cachedSystemPrompt = { text: prompt, expiresAt: now + 5 * 60 * 1000 };
        return prompt;
      }
    }
  } catch (err) {
    console.warn(JSON.stringify({ event: 'chat_portfolio_data_fallback', message: err.message }));
  }
  return buildSystemInstructionFromData(null);
}

async function getDynamicFlashModel(apiKey) {
  if (cachedModelName) return cachedModelName;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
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

  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error(JSON.stringify({ event: 'chat_missing_gemini_key' }));
    return jsonResponse(
      { error: { message: 'AI assistant is temporarily unavailable.' } },
      503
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

  // Accept validated messages[] (or legacy contents[] mapped strictly)
  const rawList = Array.isArray(body.messages)
    ? body.messages
    : Array.isArray(body.contents)
      ? body.contents.map(c => ({
          role: c?.role,
          text: c?.parts?.[0]?.text
        }))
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

  try {
    const systemPromptText = await getServerSystemPrompt(context);
    const geminiPayload = {
      system_instruction: { parts: [{ text: systemPromptText }] },
      contents: trimmedContents,
      generationConfig: {
        temperature: 0.55,
        maxOutputTokens: 450
      }
    };

    let model = cachedModelName || 'gemini-flash-latest';
    let response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(geminiPayload)
      }
    );

    if (response.status === 404) {
      cachedModelName = null;
      model = await getDynamicFlashModel(apiKey);
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(geminiPayload)
        }
      );
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error(JSON.stringify({
        event: 'chat_gemini_upstream_error',
        status: response.status,
        model
      }));
      return jsonResponse({ error: { message: 'AI assistant encountered an upstream error.' } }, response.status);
    }

    const replyText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return jsonResponse({ reply: replyText, candidates: data.candidates });
  } catch (err) {
    console.error(JSON.stringify({ event: 'chat_handler_exception', error: err.message }));
    return jsonResponse({ error: { message: 'Unable to reach AI assistant right now.' } }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method === 'POST') {
    return onRequestPost(context);
  }
  return jsonResponse({ error: { message: 'Method not allowed.' } }, 405);
}