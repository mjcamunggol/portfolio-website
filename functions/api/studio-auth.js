/**
 * Server-Side Access-Code Gate & Protected Studio Payload — Cloudflare Pages Function
 * Endpoint: POST /api/studio-auth
 *
 * Required Cloudflare Pages Secret:
 *   - STUDIO_ACCESS_CODE   (owner-chosen secret passcode; fails CLOSED if unset)
 *
 * Security Guarantees:
 *   1. Passcode is NEVER stored or hashed in frontend code.
 *   2. Constant-time SHA-256 comparison prevents timing attacks.
 *   3. Strict per-IP brute-force rate limiter (5 failed attempts / 15 min -> 429).
 *   4. Short-lived HMAC-SHA256 session token (4 hours) bound to STUDIO_ACCESS_CODE.
 *   5. Studio editor UI & controller are only transmitted after server verification.
 */

const MAX_BODY_BYTES = 4096;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const SESSION_TTL_MS = 4 * 60 * 60 * 1000;

const failedAttemptsByIp = new Map();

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

async function constantTimeEqualStrings(a, b) {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b)))
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');
}

async function signHmac(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return toHex(sig);
}

async function createSessionToken(secret) {
  const exp = Date.now() + SESSION_TTL_MS;
  const nonceBytes = new Uint8Array(8);
  crypto.getRandomValues(nonceBytes);
  const nonce = toHex(nonceBytes);
  const payload = `${exp}.${nonce}`;
  const sig = await signHmac(secret, payload);
  return `${payload}.${sig}`;
}

async function verifySessionToken(secret, token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [expStr, nonce, providedSig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expectedSig = await signHmac(secret, `${expStr}.${nonce}`);
  return constantTimeEqualStrings(providedSig, expectedSig);
}

function getProtectedStudioBundle() {
  const studioHtml = `
    <header class="studio-header">
      <div class="studio-brand">
        <a href="./index.html" class="mini-btn">&larr; Portfolio</a>
        <span><span class="accent">[</span>OWNER STUDIO &mdash; UNLOCKED<span class="accent">]</span></span>
      </div>
      <div class="studio-actions">
        <button type="button" class="btn btn-ghost btn-sm" id="previewSiteBtn">Preview Website</button>
        <button type="button" class="btn btn-ghost btn-sm" id="previewResumeBtn">Preview 2-Page Resume</button>
        <button type="button" class="btn btn-ghost btn-sm" id="copyJsonBtn">Copy JSON</button>
        <button type="button" class="btn btn-primary btn-sm" id="downloadJsonBtn">Download portfolio-data.json</button>
        <button type="button" class="mini-btn danger" id="lockStudioBtn">Lock Studio</button>
      </div>
    </header>

    <main class="studio-wrap">
      <div class="studio-notice">
        <strong>Private Owner Session:</strong> Editing fields below updates your <strong>Portfolio Website</strong>, <strong>Project Case Studies</strong>, <strong>Synced 2-Page Resume</strong>, and <strong>AI Assistant</strong> together. Click <strong>Preview Website</strong> or <strong>Preview 2-Page Resume</strong> to verify locally, then click <strong>Download portfolio-data.json</strong> and commit it to <code>data/portfolio-data.json</code> on GitHub to publish live.
        <button type="button" class="mini-btn" id="resetStudioBtn" style="margin-left:0.5rem;">Reset to Published JSON</button>
      </div>

      <div class="studio-tabs" role="tablist">
        <button type="button" class="filter-tab active" data-tab="profile">1. Status, Profile &amp; Socials</button>
        <button type="button" class="filter-tab" data-tab="projects">2. Projects &amp; Case Studies</button>
        <button type="button" class="filter-tab" data-tab="credentials">3. About, Education &amp; Experience</button>
        <button type="button" class="filter-tab" data-tab="skills">4. Skills &amp; Certifications</button>
        <button type="button" class="filter-tab" data-tab="resume">5. 2-Page Resume Presets</button>
      </div>

      <section class="studio-panel active" id="panel-profile"></section>
      <section class="studio-panel" id="panel-projects"></section>
      <section class="studio-panel" id="panel-credentials"></section>
      <section class="studio-panel" id="panel-skills"></section>
      <section class="studio-panel" id="panel-resume"></section>
    </main>

    <div class="toast" id="studioToast" role="status" aria-live="polite"></div>
  `;

  const studioScript = `
    (async function mountUnlockedStudio() {
      let state = await window.loadPortfolioData();
      let selectedProjectIdx = 0;

      const toastEl = document.getElementById('studioToast');
      const showToast = msg => {
        if (!toastEl) return;
        toastEl.textContent = msg;
        toastEl.classList.add('show');
        setTimeout(() => toastEl.classList.remove('show'), 2800);
      };

      const esc = str =>
        String(str ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');

      function persistDraft() {
        state.lastUpdated = new Date().toISOString().slice(0, 10);
        window.setStudioPreviewData(state);
      }

      document.querySelectorAll('.studio-tabs .filter-tab').forEach(btn => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('.studio-tabs .filter-tab').forEach(b => b.classList.remove('active'));
          document.querySelectorAll('.studio-panel').forEach(p => p.classList.remove('active'));
          btn.classList.add('active');
          document.getElementById('panel-' + btn.dataset.tab)?.classList.add('active');
        });
      });

      function renderProfileTab() {
        const p = state.profile;
        const el = document.getElementById('panel-profile');
        el.innerHTML = \`
          <div class="st-card">
            <h2>Availability Status (Hero &amp; Contact)</h2>
            <label class="st-check">
              <input type="checkbox" id="f_avail_active" \${p.availability?.active ? 'checked' : ''} />
              Show Availability Badge on Website
            </label>
            <div class="st-field" style="margin-top:0.75rem;">
              <label for="f_avail_label">Availability Status Text</label>
              <input type="text" id="f_avail_label" value="\${esc(p.availability?.label)}" />
            </div>
          </div>

          <div class="st-card">
            <h2>Identity &amp; Positioning</h2>
            <div class="st-grid">
              <div class="st-field">
                <label>Full Name (Used on 2-Page Resume)</label>
                <input type="text" id="f_fullName" value="\${esc(p.fullName)}" />
              </div>
              <div class="st-field">
                <label>Display Name (Website)</label>
                <input type="text" id="f_displayName" value="\${esc(p.displayName)}" />
              </div>
            </div>
            <div class="st-field">
              <label>Professional Title (Website, Metadata &amp; Default Resume)</label>
              <input type="text" id="f_title" value="\${esc(p.title)}" />
            </div>
            <div class="st-field">
              <label>Hero Eyebrow Tag</label>
              <input type="text" id="f_eyebrow" value="\${esc(p.hero?.eyebrow)}" />
            </div>
            <div class="st-field">
              <label>Hero Subheadline</label>
              <textarea id="f_heroSub" rows="2">\${esc(p.hero?.subtitle)}</textarea>
            </div>
          </div>

          <div class="st-card">
            <h2>Contact &amp; Social Profiles (Auto-Synced to Resume)</h2>
            <div class="st-grid">
              <div class="st-field">
                <label>Email Address</label>
                <input type="email" id="f_email" value="\${esc(p.contact?.email)}" />
              </div>
              <div class="st-field">
                <label>Phone Number (Always on Resume; Website Optional)</label>
                <input type="text" id="f_phone" value="\${esc(p.contact?.phone)}" />
              </div>
              <div class="st-field">
                <label>Location</label>
                <input type="text" id="f_location" value="\${esc(p.contact?.location)}" />
              </div>
              <div class="st-field">
                <label>GitHub URL</label>
                <input type="url" id="f_github" value="\${esc(p.socials?.github)}" />
              </div>
              <div class="st-field">
                <label>LinkedIn URL (Leave blank to hide; paste URL anytime to show everywhere)</label>
                <input type="url" id="f_linkedin" placeholder="https://www.linkedin.com/in/your-handle" value="\${esc(p.socials?.linkedin)}" />
              </div>
              <div class="st-field">
                <label>Viber Link</label>
                <input type="text" id="f_viber" value="\${esc(p.socials?.viber)}" />
              </div>
            </div>
            <label class="st-check">
              <input type="checkbox" id="f_showPhone" \${p.contact?.showPhoneOnWebsite ? 'checked' : ''} />
              Display phone number in plain text on public website
            </label>
          </div>

          <div class="st-card">
            <h2>3D Hanging ID Badge Labels</h2>
            <div class="st-grid">
              <div class="st-field">
                <label>Front Role Line</label>
                <input type="text" id="f_badgeFrontTitle" value="\${esc(p.idBadge?.frontTitle)}" />
              </div>
              <div class="st-field">
                <label>Front Stack Line</label>
                <input type="text" id="f_badgeFrontSub" value="\${esc(p.idBadge?.frontSubtitle)}" />
              </div>
              <div class="st-field">
                <label>Back School Line</label>
                <input type="text" id="f_badgeSchool" value="\${esc(p.idBadge?.backSchool)}" />
              </div>
              <div class="st-field">
                <label>Back Status / Year Line</label>
                <input type="text" id="f_badgeBackSub" value="\${esc(p.idBadge?.backSub)}" />
              </div>
            </div>
          </div>
        \`;

        el.oninput = () => {
          p.availability.active = document.getElementById('f_avail_active').checked;
          p.availability.label = document.getElementById('f_avail_label').value;
          p.fullName = document.getElementById('f_fullName').value;
          p.displayName = document.getElementById('f_displayName').value;
          p.title = document.getElementById('f_title').value;
          p.hero.eyebrow = document.getElementById('f_eyebrow').value;
          p.hero.subtitle = document.getElementById('f_heroSub').value;
          p.contact.email = document.getElementById('f_email').value;
          p.contact.phone = document.getElementById('f_phone').value;
          p.contact.location = document.getElementById('f_location').value;
          p.contact.showPhoneOnWebsite = document.getElementById('f_showPhone').checked;
          p.socials.github = document.getElementById('f_github').value.trim();
          p.socials.linkedin = document.getElementById('f_linkedin').value.trim();
          p.socials.viber = document.getElementById('f_viber').value.trim();
          p.idBadge.frontTitle = document.getElementById('f_badgeFrontTitle').value;
          p.idBadge.frontSubtitle = document.getElementById('f_badgeFrontSub').value;
          p.idBadge.backSchool = document.getElementById('f_badgeSchool').value;
          p.idBadge.backSub = document.getElementById('f_badgeBackSub').value;
          persistDraft();
        };
      }

      function renderProjectsTab() {
        const el = document.getElementById('panel-projects');
        const projects = state.projects || [];
        if (selectedProjectIdx >= projects.length) selectedProjectIdx = Math.max(0, projects.length - 1);
        const cur = projects[selectedProjectIdx];

        const sidebarList = projects
          .map(
            (pr, i) => \`
            <button type="button" class="proj-item-btn \${i === selectedProjectIdx ? 'active' : ''}" data-select-proj="\${i}">
              <span>\${String(i + 1).padStart(2, '0')}. \${esc(pr.title)}</span>
              \${pr.includeInResume ? '<span style="font-size:0.65rem;opacity:0.8;">[CV]</span>' : ''}
            </button>
          \`
          )
          .join('');

        const sectionsEditor = cur
          ? (cur.sections || [])
              .map(
                (sec, sIdx) => \`
              <div class="st-card" style="background:var(--bg);margin-bottom:0.85rem;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.6rem;">
                  <strong style="font-family:var(--font-mono);font-size:0.75rem;color:var(--accent);">Section \${sIdx + 1}</strong>
                  <button type="button" class="mini-btn danger" data-del-sec="\${sIdx}">Remove Section</button>
                </div>
                <div class="st-field">
                  <label>Section Heading</label>
                  <input type="text" data-sec-heading="\${sIdx}" value="\${esc(sec.heading)}" />
                </div>
                <div class="st-field">
                  <label>Paragraphs (One paragraph per line)</label>
                  <textarea rows="4" data-sec-body="\${sIdx}">\${esc((sec.body || []).join('\\n'))}</textarea>
                </div>
                <div class="st-field">
                  <label>Optional Proof / Media Paths (One path per line — leave blank for words-only)</label>
                  <textarea rows="2" data-sec-media="\${sIdx}">\${esc((sec.media || []).map(m => m.src).join('\\n'))}</textarea>
                </div>
              </div>
            \`
              )
              .join('')
          : '';

        el.innerHTML = \`
          <div class="proj-layout">
            <aside class="proj-sidebar">
              <button type="button" class="btn btn-primary btn-sm" id="addProjectBtn" style="width:100%;margin-bottom:0.5rem;">+ Add New Project</button>
              \${sidebarList}
            </aside>
            <div>
              \${
                cur
                  ? \`
                <div class="st-card">
                  <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:1rem;">
                    <h2 style="margin:0;">Editing: \${esc(cur.title)}</h2>
                    <div style="display:flex;gap:0.4rem;">
                      <button type="button" class="mini-btn" id="moveProjUpBtn">&uarr; Up</button>
                      <button type="button" class="mini-btn" id="moveProjDownBtn">&darr; Down</button>
                      <button type="button" class="mini-btn danger" id="deleteProjBtn">Delete Project</button>
                    </div>
                  </div>
                  <div style="margin-bottom:1rem;">
                    <label class="st-check">
                      <input type="checkbox" id="p_visible" \${cur.visible !== false ? 'checked' : ''} />
                      Visible on Website
                    </label>
                    <label class="st-check">
                      <input type="checkbox" id="p_resume" \${cur.includeInResume ? 'checked' : ''} />
                      Include on Synced 2-Page Resume
                    </label>
                  </div>
                  <div class="st-grid">
                    <div class="st-field"><label>Card Title</label><input type="text" id="p_title" value="\${esc(cur.title)}" /></div>
                    <div class="st-field"><label>URL Slug</label><input type="text" id="p_slug" value="\${esc(cur.slug)}" /></div>
                    <div class="st-field"><label>Category</label><input type="text" id="p_category" value="\${esc(cur.category)}" /></div>
                    <div class="st-field"><label>Your Role</label><input type="text" id="p_role" value="\${esc(cur.role)}" /></div>
                  </div>
                  <div class="st-field"><label>Case Study Headline</label><input type="text" id="p_headline" value="\${esc(cur.headline)}" /></div>
                  <div class="st-field"><label>Website Card Summary</label><textarea id="p_summary" rows="2">\${esc(cur.summary)}</textarea></div>
                  <div class="st-field"><label>2-Page Resume Bullet Summary</label><textarea id="p_resumeSummary" rows="2">\${esc(cur.resumeSummary || cur.summary)}</textarea></div>
                  <div class="st-field"><label>Tech Stack Tags (Comma-separated)</label><input type="text" id="p_tags" value="\${esc((cur.tags || []).join(', '))}" /></div>
                  <div class="st-grid">
                    <div class="st-field"><label>Live Demo URL</label><input type="url" id="p_liveUrl" value="\${esc(cur.liveUrl)}" /></div>
                    <div class="st-field"><label>GitHub Repository URL</label><input type="url" id="p_githubUrl" value="\${esc(cur.githubUrl)}" /></div>
                  </div>
                  <div class="st-grid">
                    <div class="st-field"><label>Optional Hero Proof Path (Leave blank for text-only)</label><input type="text" id="p_heroMedia" value="\${esc(cur.heroMedia?.src || '')}" /></div>
                    <div class="st-field"><label>Hero Media Alt Text</label><input type="text" id="p_heroAlt" value="\${esc(cur.heroMedia?.alt || '')}" /></div>
                  </div>
                  <div class="st-field"><label>Overview Paragraphs (One per line)</label><textarea id="p_overview" rows="4">\${esc((cur.overview || []).join('\\n'))}</textarea></div>
                  <h3>Case Study Sections</h3>
                  <div id="projSectionsWrap">\${sectionsEditor}</div>
                  <button type="button" class="mini-btn" id="addProjSecBtn">+ Add Case Study Section</button>
                </div>
              \`
                  : '<p>No projects yet.</p>'
              }
            </div>
          </div>
        \`;

        el.querySelectorAll('[data-select-proj]').forEach(btn => {
          btn.onclick = () => {
            selectedProjectIdx = Number(btn.dataset.selectProj);
            renderProjectsTab();
          };
        });

        document.getElementById('addProjectBtn')?.addEventListener('click', () => {
          const nextNum = String(projects.length + 1).padStart(2, '0');
          projects.push({
            id: 'project-' + Date.now(),
            slug: 'new-project-' + (projects.length + 1),
            num: nextNum,
            title: 'New Engineering Project',
            headline: 'New Engineering Project Case Study',
            category: 'AI & Automation',
            featured: false,
            includeInResume: false,
            summary: 'Concise overview of what this project solves and how it was built.',
            resumeSummary: 'Built and validated a technical solution addressing a practical workflow challenge.',
            tags: ['Python'],
            githubUrl: '',
            liveUrl: '',
            role: 'Developer',
            heroMedia: null,
            overview: ['Describe the core problem and engineering goal here.'],
            sections: [{ heading: 'Technical Implementation', body: ['Explain architecture and outcome.'], media: [] }]
          });
          selectedProjectIdx = projects.length - 1;
          persistDraft();
          renderProjectsTab();
          showToast('Added new project');
        });

        if (!cur) return;
        const renumber = () => projects.forEach((pr, idx) => { pr.num = String(idx + 1).padStart(2, '0'); });

        document.getElementById('moveProjUpBtn')?.addEventListener('click', () => {
          if (selectedProjectIdx > 0) {
            [projects[selectedProjectIdx - 1], projects[selectedProjectIdx]] = [projects[selectedProjectIdx], projects[selectedProjectIdx - 1]];
            selectedProjectIdx--;
            renumber();
            persistDraft();
            renderProjectsTab();
          }
        });

        document.getElementById('moveProjDownBtn')?.addEventListener('click', () => {
          if (selectedProjectIdx < projects.length - 1) {
            [projects[selectedProjectIdx + 1], projects[selectedProjectIdx]] = [projects[selectedProjectIdx], projects[selectedProjectIdx + 1]];
            selectedProjectIdx++;
            renumber();
            persistDraft();
            renderProjectsTab();
          }
        });

        document.getElementById('deleteProjBtn')?.addEventListener('click', () => {
          if (!confirm('Remove "' + cur.title + '" from your portfolio?')) return;
          projects.splice(selectedProjectIdx, 1);
          renumber();
          selectedProjectIdx = Math.max(0, selectedProjectIdx - 1);
          persistDraft();
          renderProjectsTab();
          showToast('Removed project');
        });

        document.getElementById('addProjSecBtn')?.addEventListener('click', () => {
          cur.sections = cur.sections || [];
          cur.sections.push({ heading: 'New Step / Section', body: ['Details...'], media: [] });
          persistDraft();
          renderProjectsTab();
        });

        el.querySelectorAll('[data-del-sec]').forEach(btn => {
          btn.onclick = () => {
            cur.sections.splice(Number(btn.dataset.delSec), 1);
            persistDraft();
            renderProjectsTab();
          };
        });

        el.oninput = () => {
          cur.visible = document.getElementById('p_visible').checked;
          cur.includeInResume = document.getElementById('p_resume').checked;
          cur.title = document.getElementById('p_title').value;
          cur.slug = document.getElementById('p_slug').value.trim() || cur.id;
          cur.id = cur.slug;
          cur.category = document.getElementById('p_category').value;
          cur.role = document.getElementById('p_role').value;
          cur.headline = document.getElementById('p_headline').value;
          cur.summary = document.getElementById('p_summary').value;
          cur.resumeSummary = document.getElementById('p_resumeSummary').value;
          cur.tags = document.getElementById('p_tags').value.split(',').map(s => s.trim()).filter(Boolean);
          cur.liveUrl = document.getElementById('p_liveUrl').value.trim();
          cur.githubUrl = document.getElementById('p_githubUrl').value.trim();
          const heroSrc = document.getElementById('p_heroMedia').value.trim();
          const heroAlt = document.getElementById('p_heroAlt').value.trim();
          cur.heroMedia = heroSrc ? { ...(cur.heroMedia || {}), src: heroSrc, alt: heroAlt || cur.title } : null;
          cur.overview = document.getElementById('p_overview').value.split('\\n').map(s => s.trim()).filter(Boolean);

          (cur.sections || []).forEach((sec, idx) => {
            const hEl = el.querySelector('[data-sec-heading="' + idx + '"]');
            const bEl = el.querySelector('[data-sec-body="' + idx + '"]');
            const mEl = el.querySelector('[data-sec-media="' + idx + '"]');
            if (hEl) sec.heading = hEl.value;
            if (bEl) sec.body = bEl.value.split('\\n').map(s => s.trim()).filter(Boolean);
            if (mEl) {
              sec.media = mEl.value.split('\\n').map(s => s.trim()).filter(Boolean).map((src, mIdx) => ({
                src,
                alt: sec.media?.[mIdx]?.alt || sec.heading || cur.title
              }));
            }
          });
          persistDraft();
        };
      }

      function renderCredentialsTab() {
        const el = document.getElementById('panel-credentials');
        el.innerHTML = \`
          <div class="st-card">
            <h2>About Narrative</h2>
            <div class="st-field">
              <label>Bio Paragraphs (One per line)</label>
              <textarea id="ab_paras" rows="5">\${esc((state.about?.paragraphs || []).join('\\n'))}</textarea>
            </div>
            <div class="st-field">
              <label>Currently Exploring Note</label>
              <input type="text" id="ab_exploring" value="\${esc(state.about?.currentlyExploring)}" />
            </div>
            <div class="st-field">
              <label>Profile Card Badges (Comma-separated)</label>
              <input type="text" id="ab_badges" value="\${esc((state.about?.badges || []).join(', '))}" />
            </div>
          </div>
          <div class="st-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1rem;">
              <h2 style="margin:0;">Education (Synced to Website &amp; Resume)</h2>
              <button type="button" class="mini-btn" id="addEduBtn">+ Add Education</button>
            </div>
            \${(state.education || []).map((ed, i) => \`
              <div class="st-card" style="background:var(--bg);margin-bottom:0.85rem;">
                <div style="display:flex;justify-content:space-between;margin-bottom:0.5rem;">
                  <strong style="font-family:var(--font-mono);font-size:0.74rem;color:var(--accent);">Education #\${i + 1}</strong>
                  <button type="button" class="mini-btn danger" data-del-edu="\${i}">Remove</button>
                </div>
                <div class="st-grid">
                  <div class="st-field"><label>Degree / Strand</label><input type="text" data-edu-deg="\${i}" value="\${esc(ed.degree)}" /></div>
                  <div class="st-field"><label>Institution</label><input type="text" data-edu-inst="\${i}" value="\${esc(ed.institution)}" /></div>
                  <div class="st-field"><label>Period</label><input type="text" data-edu-per="\${i}" value="\${esc(ed.period)}" /></div>
                </div>
                <div class="st-field"><label>Highlights (One per line)</label><textarea rows="2" data-edu-det="\${i}">\${esc((ed.details || []).join('\\n'))}</textarea></div>
              </div>
            \`).join('')}
          </div>
          <div class="st-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1rem;">
              <h2 style="margin:0;">Work Experience (Synced to Website &amp; Resume)</h2>
              <button type="button" class="mini-btn" id="addExpBtn">+ Add Experience</button>
            </div>
            \${(state.experience || []).map((ex, i) => \`
              <div class="st-card" style="background:var(--bg);margin-bottom:0.85rem;">
                <div style="display:flex;justify-content:space-between;margin-bottom:0.5rem;">
                  <strong style="font-family:var(--font-mono);font-size:0.74rem;color:var(--accent);">Experience #\${i + 1}</strong>
                  <button type="button" class="mini-btn danger" data-del-exp="\${i}">Remove</button>
                </div>
                <div class="st-grid">
                  <div class="st-field"><label>Role Title</label><input type="text" data-exp-role="\${i}" value="\${esc(ex.role)}" /></div>
                  <div class="st-field"><label>Company</label><input type="text" data-exp-comp="\${i}" value="\${esc(ex.company)}" /></div>
                  <div class="st-field"><label>Location</label><input type="text" data-exp-loc="\${i}" value="\${esc(ex.location)}" /></div>
                  <div class="st-field"><label>Period</label><input type="text" data-exp-per="\${i}" value="\${esc(ex.period)}" /></div>
                </div>
                <div class="st-field"><label>Bullets (One per line)</label><textarea rows="3" data-exp-bul="\${i}">\${esc((ex.bullets || []).join('\\n'))}</textarea></div>
              </div>
            \`).join('')}
          </div>
        \`;

        document.getElementById('addEduBtn')?.addEventListener('click', () => {
          state.education.unshift({ id: 'edu-' + Date.now(), institution: 'University', degree: 'Degree', period: '2026 – Present', details: ['Coursework'] });
          persistDraft(); renderCredentialsTab();
        });
        document.getElementById('addExpBtn')?.addEventListener('click', () => {
          state.experience.unshift({ id: 'exp-' + Date.now(), role: 'Role', company: 'Company', location: 'Remote', period: '2026', bullets: ['Impact'] });
          persistDraft(); renderCredentialsTab();
        });
        el.querySelectorAll('[data-del-edu]').forEach(btn => { btn.onclick = () => { state.education.splice(Number(btn.dataset.delEdu), 1); persistDraft(); renderCredentialsTab(); }; });
        el.querySelectorAll('[data-del-exp]').forEach(btn => { btn.onclick = () => { state.experience.splice(Number(btn.dataset.delExp), 1); persistDraft(); renderCredentialsTab(); }; });

        el.oninput = () => {
          state.about.paragraphs = document.getElementById('ab_paras').value.split('\\n').map(s => s.trim()).filter(Boolean);
          state.about.currentlyExploring = document.getElementById('ab_exploring').value;
          state.about.badges = document.getElementById('ab_badges').value.split(',').map(s => s.trim()).filter(Boolean);
          state.education.forEach((ed, i) => {
            ed.degree = el.querySelector('[data-edu-deg="' + i + '"]')?.value || '';
            ed.institution = el.querySelector('[data-edu-inst="' + i + '"]')?.value || '';
            ed.period = el.querySelector('[data-edu-per="' + i + '"]')?.value || '';
            ed.details = (el.querySelector('[data-edu-det="' + i + '"]')?.value || '').split('\\n').map(s => s.trim()).filter(Boolean);
          });
          state.experience.forEach((ex, i) => {
            ex.role = el.querySelector('[data-exp-role="' + i + '"]')?.value || '';
            ex.company = el.querySelector('[data-exp-comp="' + i + '"]')?.value || '';
            ex.location = el.querySelector('[data-exp-loc="' + i + '"]')?.value || '';
            ex.period = el.querySelector('[data-exp-per="' + i + '"]')?.value || '';
            ex.bullets = (el.querySelector('[data-exp-bul="' + i + '"]')?.value || '').split('\\n').map(s => s.trim()).filter(Boolean);
          });
          persistDraft();
        };
      }

      function renderSkillsTab() {
        const el = document.getElementById('panel-skills');
        el.innerHTML = \`
          <div class="st-card">
            <h2>Skill Capability Groups</h2>
            \${(state.skills || []).map((g, i) => \`
              <div class="st-card" style="background:var(--bg);margin-bottom:0.85rem;">
                <div class="st-grid">
                  <div class="st-field"><label>Category Title</label><input type="text" data-sk-cat="\${i}" value="\${esc(g.category)}" /></div>
                  <div class="st-field"><label>Subtitle</label><input type="text" data-sk-sub="\${i}" value="\${esc(g.subtitle)}" /></div>
                </div>
                <div class="st-field"><label>Skills (Comma-separated)</label><input type="text" data-sk-items="\${i}" value="\${esc((g.items || []).join(', '))}" /></div>
              </div>
            \`).join('')}
          </div>
          <div class="st-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1rem;">
              <h2 style="margin:0;">Verified Certifications</h2>
              <button type="button" class="mini-btn" id="addCertBtn">+ Add Certificate</button>
            </div>
            \${(state.certifications || []).map((c, i) => \`
              <div class="st-card" style="background:var(--bg);margin-bottom:0.85rem;">
                <div style="display:flex;justify-content:space-between;margin-bottom:0.4rem;">
                  <strong style="font-family:var(--font-mono);font-size:0.74rem;color:var(--accent);">Certificate #\${i + 1}</strong>
                  <button type="button" class="mini-btn danger" data-del-cert="\${i}">Remove</button>
                </div>
                <div class="st-grid">
                  <div class="st-field"><label>Course Title</label><input type="text" data-c-title="\${i}" value="\${esc(c.title)}" /></div>
                  <div class="st-field"><label>Issuer</label><input type="text" data-c-issuer="\${i}" value="\${esc(c.issuer)}" /></div>
                  <div class="st-field"><label>Verify URL</label><input type="url" data-c-verify="\${i}" value="\${esc(c.verifyUrl)}" /></div>
                  <div class="st-field"><label>PDF Path</label><input type="text" data-c-pdf="\${i}" value="\${esc(c.pdfUrl)}" /></div>
                </div>
              </div>
            \`).join('')}
          </div>
        \`;

        document.getElementById('addCertBtn')?.addEventListener('click', () => {
          state.certifications.unshift({ id: 'cert-' + Date.now(), title: 'New Certification', issuer: 'Institution', pdfUrl: '', thumbUrl: 'certificate/thumbs/intro-ai.webp', verifyUrl: '' });
          persistDraft(); renderSkillsTab();
        });
        el.querySelectorAll('[data-del-cert]').forEach(btn => { btn.onclick = () => { state.certifications.splice(Number(btn.dataset.delCert), 1); persistDraft(); renderSkillsTab(); }; });

        el.oninput = () => {
          state.skills.forEach((g, i) => {
            g.category = el.querySelector('[data-sk-cat="' + i + '"]')?.value || '';
            g.subtitle = el.querySelector('[data-sk-sub="' + i + '"]')?.value || '';
            g.items = (el.querySelector('[data-sk-items="' + i + '"]')?.value || '').split(',').map(s => s.trim()).filter(Boolean);
          });
          state.certifications.forEach((c, i) => {
            c.title = el.querySelector('[data-c-title="' + i + '"]')?.value || '';
            c.issuer = el.querySelector('[data-c-issuer="' + i + '"]')?.value || '';
            c.verifyUrl = el.querySelector('[data-c-verify="' + i + '"]')?.value.trim() || '';
            c.pdfUrl = el.querySelector('[data-c-pdf="' + i + '"]')?.value.trim() || '';
          });
          persistDraft();
        };
      }

      function renderResumeTab() {
        const el = document.getElementById('panel-resume');
        const cfg = state.resumeConfig || {};
        const eng = cfg.variants?.engineering || {};
        const va = cfg.variants?.va || {};
        el.innerHTML = \`
          <div class="st-card">
            <h2>2-Page Resume Layout &amp; Role Presets</h2>
            <div class="st-grid">
              <div class="st-field"><label>Max Projects on Page 2</label><input type="number" id="r_maxProj" min="3" max="8" value="\${Number(cfg.maxProjects || 6)}" /></div>
              <div class="st-field"><label>Max Certifications on Page 2</label><input type="number" id="r_maxCerts" min="2" max="8" value="\${Number(cfg.maxCerts || 8)}" /></div>
            </div>
          </div>
          <div class="st-card">
            <h2>Preset A (Default): Computer Engineering, AI &amp; Software</h2>
            <div class="st-field"><label>Resume Headline</label><input type="text" id="r_eng_head" value="\${esc(eng.headline)}" /></div>
            <div class="st-field"><label>Professional Summary</label><textarea id="r_eng_sum" rows="4">\${esc(eng.summary)}</textarea></div>
          </div>
          <div class="st-card">
            <h2>Preset B: Technical VA &amp; AI Workflow Automation</h2>
            <div class="st-field"><label>Resume Headline</label><input type="text" id="r_va_head" value="\${esc(va.headline)}" /></div>
            <div class="st-field"><label>Professional Summary</label><textarea id="r_va_sum" rows="4">\${esc(va.summary)}</textarea></div>
          </div>
        \`;
        el.oninput = () => {
          state.resumeConfig.maxProjects = Number(document.getElementById('r_maxProj').value || 6);
          state.resumeConfig.maxCerts = Number(document.getElementById('r_maxCerts').value || 8);
          state.resumeConfig.variants.engineering.headline = document.getElementById('r_eng_head').value;
          state.resumeConfig.variants.engineering.summary = document.getElementById('r_eng_sum').value;
          state.resumeConfig.variants.va.headline = document.getElementById('r_va_head').value;
          state.resumeConfig.variants.va.summary = document.getElementById('r_va_sum').value;
          persistDraft();
        };
      }

      function renderAll() {
        renderProfileTab();
        renderProjectsTab();
        renderCredentialsTab();
        renderSkillsTab();
        renderResumeTab();
      }
      renderAll();

      document.getElementById('previewSiteBtn')?.addEventListener('click', () => { persistDraft(); window.open('./index.html', '_blank'); });
      document.getElementById('previewResumeBtn')?.addEventListener('click', () => { persistDraft(); window.open('./resume.html', '_blank'); });
      document.getElementById('copyJsonBtn')?.addEventListener('click', async () => {
        await navigator.clipboard.writeText(JSON.stringify(state, null, 2));
        showToast('Copied portfolio-data.json to clipboard!');
      });
      document.getElementById('downloadJsonBtn')?.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(state, null, 2) + '\\n'], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'portfolio-data.json';
        a.click();
        URL.revokeObjectURL(url);
        showToast('Downloaded portfolio-data.json');
      });
      document.getElementById('resetStudioBtn')?.addEventListener('click', async () => {
        window.clearStudioPreviewData();
        state = await window.loadPortfolioData(true);
        renderAll();
        showToast('Reset to published JSON');
      });
      document.getElementById('lockStudioBtn')?.addEventListener('click', () => {
        window.clearStudioPreviewData();
        sessionStorage.removeItem('portfolio-studio-token');
        sessionStorage.removeItem('portfolio-studio-unlocked');
        window.location.reload();
      });
    })();
  `;

  return { studioHtml, studioScript };
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const now = Date.now();

  if (!isAllowedOrigin(request)) {
    return jsonResponse({ ok: false, error: 'Forbidden origin.' }, 403);
  }

  const secretCode = String(env.STUDIO_ACCESS_CODE || '').trim();
  if (!secretCode) {
    console.warn(JSON.stringify({ event: 'studio_auth_unconfigured' }));
    return jsonResponse(
      {
        ok: false,
        code: 'STUDIO_UNCONFIGURED',
        error: 'Studio is locked. Set STUDIO_ACCESS_CODE in Cloudflare Pages -> Settings -> Variables and Secrets to enable owner access.'
      },
      503
    );
  }

  const clientIp = request.headers.get('CF-Connecting-IP') || 'local';
  const entry = failedAttemptsByIp.get(clientIp);
  if (entry && entry.resetAt > now && entry.count >= MAX_FAILED_ATTEMPTS) {
    return jsonResponse(
      { ok: false, error: 'Too many failed access attempts. Try again in 15 minutes.' },
      429
    );
  }

  let body;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return jsonResponse({ ok: false, error: 'Payload too large.' }, 413);
    }
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid request.' }, 400);
  }

  // Resume existing signed session token if still valid
  if (body.sessionToken) {
    const validSession = await verifySessionToken(secretCode, String(body.sessionToken));
    if (validSession) {
      return jsonResponse({
        ok: true,
        sessionToken: body.sessionToken,
        ...getProtectedStudioBundle()
      });
    }
    return jsonResponse({ ok: false, error: 'Session expired. Please enter your access code.' }, 401);
  }

  const submittedCode = String(body.code || '').trim();
  if (!submittedCode) {
    return jsonResponse({ ok: false, error: 'Please enter the access code.' }, 400);
  }

  const matched = await constantTimeEqualStrings(submittedCode, secretCode);
  if (!matched) {
    failedAttemptsByIp.set(clientIp, {
      count: (entry && entry.resetAt > now ? entry.count : 0) + 1,
      resetAt: entry && entry.resetAt > now ? entry.resetAt : now + LOCKOUT_WINDOW_MS
    });
    console.warn(JSON.stringify({ event: 'studio_auth_failed_attempt' }));
    return jsonResponse({ ok: false, error: 'Invalid access code.' }, 401);
  }

  failedAttemptsByIp.delete(clientIp);
  const sessionToken = await createSessionToken(secretCode);
  return jsonResponse({
    ok: true,
    sessionToken,
    ...getProtectedStudioBundle()
  });
}

export async function onRequest(context) {
  if (context.request.method === 'POST') {
    return onRequestPost(context);
  }
  return jsonResponse({ ok: false, error: 'Method not allowed.' }, 405);
}
