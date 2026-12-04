'use strict';

window.siteLayoutReady.then(async () => {
  const root = document.getElementById('caseStudyRoot');
  if (!root) return;

  const escapeHtml = str =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  function renderMediaItem(item) {
    if (!item || !item.src) return '';
    const src = window.resolveAssetUrl(item.src);
    const isVideo = /\.(mp4|webm|ogg)(\?.*)?$/i.test(src);
    const posterAttr = item.poster ? ` poster="${window.resolveAssetUrl(item.poster)}"` : '';
    const altText = escapeHtml(item.alt || item.caption || '');

    const mediaEl = isVideo
      ? `<video src="${src}"${posterAttr} autoplay loop muted playsinline preload="metadata" aria-label="${altText}"></video>`
      : `<img src="${src}" alt="${altText}" loading="lazy" decoding="async" />`;

    return `
      <figure class="case-media-frame">
        ${mediaEl}
        ${altText ? `<figcaption class="case-media-caption">${altText}</figcaption>` : ''}
      </figure>
    `;
  }

  try {
    const data = await window.loadPortfolioData();
    const projects = (data?.projects || []).filter(p => p.visible !== false);
    const params = new URLSearchParams(window.location.search);
    const slugParam = (params.get('slug') || params.get('id') || '').toLowerCase();

    const index = projects.findIndex(
      p => (p.slug || '').toLowerCase() === slugParam || (p.id || '').toLowerCase() === slugParam
    );

    if (index === -1) {
      document.title = `Project Not Found — ${data?.profile?.displayName || 'Marisa Camunggol'}`;
      root.innerHTML = `
        <a href="./index.html#projects" class="back-crumb">&larr; Back to Projects</a>
        <div class="section-label">404 &mdash; Not Found</div>
        <h1 class="case-study-title">Project case study not found<span class="accent">.</span></h1>
        <p style="color: var(--text-muted); margin-bottom: 1.75rem;">The project link may have changed or been archived. Browse all active engineering builds below.</p>
        <a href="./index.html#projects" class="btn btn-primary">Browse All Projects</a>
      `;
      return;
    }

    const project = projects[index];
    const prevProject = projects[(index - 1 + projects.length) % projects.length];
    const nextProject = projects[(index + 1) % projects.length];

    const displayName = data?.profile?.displayName || 'Marisa Camunggol';
    document.title = `${project.title} — ${displayName}`;
    document.getElementById('metaDesc')?.setAttribute('content', project.summary || '');
    document.getElementById('ogTitle')?.setAttribute('content', `${project.title} — ${displayName}`);
    document.getElementById('ogDesc')?.setAttribute('content', project.summary || '');

    const actionButtons = [];
    if (project.liveUrl) {
      actionButtons.push(
        `<a href="${escapeHtml(project.liveUrl)}" class="btn btn-primary btn-sm" target="_blank" rel="noopener noreferrer">Visit Live Site &#8599;</a>`
      );
    }
    if (project.githubUrl) {
      actionButtons.push(
        `<a href="${escapeHtml(project.githubUrl)}" class="btn btn-ghost btn-sm" target="_blank" rel="noopener noreferrer">View Source on GitHub &#8599;</a>`
      );
    }

    const heroMediaHtml = project.heroMedia?.src ? renderMediaItem(project.heroMedia) : '';

    const overviewHtml = (project.overview || [project.summary])
      .filter(Boolean)
      .map(p => `<p>${escapeHtml(p)}</p>`)
      .join('');

    const sectionsHtml = (project.sections || [])
      .map(sec => {
        const validMedia = Array.isArray(sec.media) ? sec.media.filter(m => m && m.src) : [];
        let mediaBlock = '';
        if (validMedia.length === 1) {
          mediaBlock = renderMediaItem(validMedia[0]);
        } else if (validMedia.length > 1) {
          mediaBlock = `<div class="case-media-grid">${validMedia.map(renderMediaItem).join('')}</div>`;
        }

        const paragraphs = Array.isArray(sec.body)
          ? sec.body.map(line => `<p>${escapeHtml(line)}</p>`).join('')
          : sec.body
            ? `<p>${escapeHtml(sec.body)}</p>`
            : '';

        return `
          <section class="case-section">
            ${sec.heading ? `<h2>${escapeHtml(sec.heading)}</h2>` : ''}
            <div class="case-prose">${paragraphs}</div>
            ${mediaBlock}
          </section>
        `;
      })
      .join('');

    root.innerHTML = `
      <a href="./index.html#projects" class="back-crumb">&larr; Back to All Projects</a>
      <div class="section-label">${escapeHtml(project.num || '')} &mdash; ${escapeHtml(project.category || 'Engineering Case Study')}</div>
      <h1 class="case-study-title">${escapeHtml(project.headline || project.title)}</h1>

      <div class="card-tags" style="margin-bottom: 1.5rem;">
        ${(project.tags || []).map(t => `<span>${escapeHtml(t)}</span>`).join('')}
      </div>

      <div class="case-meta-bar">
        <div class="case-meta-item">
          <span>Role</span>
          <strong>${escapeHtml(project.role || 'Developer')}</strong>
        </div>
        <div class="case-meta-item">
          <span>Domain</span>
          <strong>${escapeHtml(project.category || 'Engineering')}</strong>
        </div>
        <div class="case-meta-item">
          <span>Core Stack</span>
          <strong>${escapeHtml((project.tags || []).slice(0, 4).join(' · '))}</strong>
        </div>
      </div>

      ${actionButtons.length ? `<div class="case-ext-links">${actionButtons.join('')}</div>` : ''}

      ${heroMediaHtml}

      <div class="case-prose">${overviewHtml}</div>

      ${sectionsHtml}

      <nav class="case-nav-footer" aria-label="Adjacent project case studies">
        <a href="./project.html?slug=${encodeURIComponent(prevProject.slug || prevProject.id)}" class="btn btn-ghost btn-sm">
          &larr; ${escapeHtml(prevProject.title)}
        </a>
        <a href="./project.html?slug=${encodeURIComponent(nextProject.slug || nextProject.id)}" class="btn btn-ghost btn-sm">
          ${escapeHtml(nextProject.title)} &rarr;
        </a>
      </nav>
    `;
  } catch (err) {
    console.error('[Case Study Error]', err);
    root.innerHTML = `
      <a href="./index.html#projects" class="back-crumb">&larr; Back to Projects</a>
      <h1 class="case-study-title">Unable to load project details</h1>
      <p style="color: var(--text-muted); margin-bottom: 1.5rem;">Please return to the portfolio homepage and try again.</p>
      <a href="./index.html#projects" class="btn btn-primary">Return Home</a>
    `;
  }
});
