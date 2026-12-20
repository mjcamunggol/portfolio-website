'use strict';

window.siteLayoutReady
  .then(async () => {
    const portfolioData = await window.loadPortfolioData().catch(err => {
      console.error('[Portfolio] Could not load portfolio-data.json:', err);
      return null;
    });

    const escapeHtml = str =>
      String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    /* ════════════════════════════════════════════════════════════════════════
       1. SYNC DOM & METADATA FROM portfolio-data.json
    ════════════════════════════════════════════════════════════════════════ */
    if (portfolioData) {
      const { profile, about, education, experience, techMarquee, skills, projects, certifications } =
        portfolioData;

      if (profile) {
        document.title = `${profile.displayName} — ${profile.title}`;

        // Update Person JSON-LD dynamically (including LinkedIn once added)
        const ldEl = document.getElementById('personJsonLd');
        if (ldEl) {
          const sameAs = [profile.socials?.github, profile.socials?.linkedin].filter(Boolean);
          ldEl.textContent = JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'Person',
            name: profile.fullName,
            alternateName: profile.displayName,
            url: profile.contact?.website || 'https://mjcamunggol.com/',
            jobTitle: profile.title,
            alumniOf: { '@type': 'CollegeOrUniversity', name: 'Mapúa University' },
            address: {
              '@type': 'PostalAddress',
              addressLocality: profile.contact?.location || 'Imus City, Cavite',
              addressCountry: 'PH'
            },
            sameAs
          });
        }

        // Availability pill
        const availPill = document.getElementById('availabilityPill');
        const availText = document.getElementById('availabilityText');
        const contactAvail = document.getElementById('contactAvailability');
        if (availPill && availText) {
          if (profile.availability?.active && profile.availability.label) {
            availPill.classList.remove('hidden');
            availText.textContent = profile.availability.label;
            if (contactAvail) contactAvail.textContent = profile.availability.label;
          } else {
            availPill.classList.add('hidden');
            if (contactAvail) contactAvail.textContent = 'Reach out via the inquiry form for availability.';
          }
        }

        // Hero text
        const eyebrowEl = document.getElementById('heroEyebrow');
        if (eyebrowEl && profile.hero?.eyebrow) eyebrowEl.textContent = profile.hero.eyebrow;

        const titleEl = document.getElementById('heroTitle');
        if (titleEl && Array.isArray(profile.hero?.lines) && profile.hero.lines.length) {
          const accentIdx = Number(profile.hero.accentLineIndex ?? 1);
          titleEl.innerHTML = profile.hero.lines
            .map(
              (line, idx) =>
                `<span class="hero-line ${idx === accentIdx ? 'accent' : ''} revealed">${escapeHtml(line)}</span>`
            )
            .join('');
        }

        const subEl = document.getElementById('heroSubtitle');
        if (subEl && profile.hero?.subtitle) subEl.textContent = profile.hero.subtitle;

        // About card
        const cardName = document.getElementById('aboutCardName');
        const cardRole = document.getElementById('aboutCardRole');
        const cardContact = document.getElementById('aboutCardContact');
        if (cardName) cardName.textContent = profile.displayName;
        if (cardRole) cardRole.textContent = profile.title;
        if (cardContact && profile.contact) {
          const emailSafe = escapeHtml(profile.contact.email);
          const phoneHtml =
            profile.contact.showPhoneOnWebsite && profile.contact.phone
              ? `<br /><span>${escapeHtml(profile.contact.phone)}</span>`
              : '';
          const locHtml = profile.contact.location
            ? `<br /><span>${escapeHtml(profile.contact.location)}</span>`
            : '';
          cardContact.innerHTML = `<a href="mailto:${emailSafe}">${emailSafe}</a>${phoneHtml}${locHtml}`;
        }

        // Contact aside
        const emailLink = document.getElementById('contactEmailLink');
        if (emailLink && profile.contact?.email) {
          emailLink.href = `mailto:${profile.contact.email}`;
          emailLink.textContent = profile.contact.email;
        }
        const phoneBlock = document.getElementById('contactPhoneBlock');
        const phoneText = document.getElementById('contactPhoneText');
        if (phoneBlock && phoneText) {
          if (profile.contact?.showPhoneOnWebsite && profile.contact?.phone) {
            phoneBlock.hidden = false;
            phoneText.textContent = profile.contact.phone;
          } else {
            phoneBlock.hidden = true;
          }
        }
        const locText = document.getElementById('contactLocationText');
        if (locText && profile.contact?.location) {
          locText.textContent = `${profile.contact.location} (UTC+8)`;
        }

        // Social links (only render non-empty URLs — automatically shows LinkedIn once added)
        const socialWrap = document.getElementById('socialLinks');
        if (socialWrap && profile.socials) {
          const items = [];
          if (profile.socials.github) {
            items.push(
              `<a href="${escapeHtml(profile.socials.github)}" class="social-link" target="_blank" rel="noopener noreferrer">GitHub &#8599;</a>`
            );
          }
          if (profile.socials.linkedin) {
            items.push(
              `<a href="${escapeHtml(profile.socials.linkedin)}" class="social-link" target="_blank" rel="noopener noreferrer">LinkedIn &#8599;</a>`
            );
          }
          if (profile.socials.viber) {
            items.push(`<a href="${escapeHtml(profile.socials.viber)}" class="social-link">Viber</a>`);
          }
          items.push(`<a href="./resume.html" class="social-link">2-Page Resume &rarr;</a>`);
          socialWrap.innerHTML = items.join('');
        }
      }

      // About copy, stats & badges
      if (about) {
        const aboutTitle = document.getElementById('aboutTitle');
        if (aboutTitle && about.sectionTitle) aboutTitle.textContent = about.sectionTitle;

        const aboutParas = document.getElementById('aboutParagraphs');
        if (aboutParas && Array.isArray(about.paragraphs)) {
          aboutParas.innerHTML = about.paragraphs
            .map(p => `<p>${escapeHtml(p)}</p>`)
            .join('');
        }

        const exploringWrap = document.getElementById('aboutExploringWrap');
        const exploringText = document.getElementById('aboutExploring');
        if (exploringWrap && exploringText) {
          if (about.currentlyExploring) {
            exploringWrap.classList.remove('hidden');
            exploringText.textContent = about.currentlyExploring;
          } else {
            exploringWrap.classList.add('hidden');
          }
        }

        const statsEl = document.getElementById('aboutStats');
        if (statsEl && Array.isArray(about.stats)) {
          statsEl.innerHTML = about.stats
            .map(
              s =>
                `<div class="stat"><span class="stat-num">${escapeHtml(s.value)}</span><span class="stat-label">${escapeHtml(s.label)}</span></div>`
            )
            .join('');
        }

        const badgesEl = document.getElementById('aboutBadges');
        if (badgesEl && Array.isArray(about.badges)) {
          badgesEl.innerHTML = about.badges
            .map(b => `<span class="badge">${escapeHtml(b)}</span>`)
            .join('');
        }
      }

      // Education & Experience timelines
      const eduList = document.getElementById('educationList');
      if (eduList && Array.isArray(education)) {
        eduList.innerHTML = education
          .map(
            e => `
            <article class="timeline-card">
              <div class="timeline-meta">${escapeHtml(e.period)}</div>
              <h4 class="timeline-heading">${escapeHtml(e.degree)}</h4>
              <div class="timeline-sub">${escapeHtml(e.institution)}</div>
              ${
                Array.isArray(e.details) && e.details.length
                  ? `<ul class="timeline-bullets">${e.details.map(d => `<li>${escapeHtml(d)}</li>`).join('')}</ul>`
                  : ''
              }
            </article>
          `
          )
          .join('');
      }

      const expList = document.getElementById('experienceList');
      if (expList && Array.isArray(experience)) {
        expList.innerHTML = experience
          .map(
            x => `
            <article class="timeline-card">
              <div class="timeline-meta">${escapeHtml(x.period)} &middot; ${escapeHtml(x.location)}</div>
              <h4 class="timeline-heading">${escapeHtml(x.role)}</h4>
              <div class="timeline-sub">${escapeHtml(x.company)}</div>
              ${
                Array.isArray(x.bullets) && x.bullets.length
                  ? `<ul class="timeline-bullets">${x.bullets.map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
                  : ''
              }
            </article>
          `
          )
          .join('');
      }

      // Tech Stack Marquee (accessible alt labels, zero "undefined")
      const trackEl = document.getElementById('track1');
      if (trackEl && Array.isArray(techMarquee) && techMarquee.length) {
        const loopItems = [...techMarquee, ...techMarquee, ...techMarquee];
        trackEl.innerHTML = loopItems
          .map(
            (item, idx) => `
            <div class="tech-pill-card" ${idx >= techMarquee.length ? 'aria-hidden="true"' : ''}>
              <img src="${window.resolveAssetUrl(item.src)}" alt="${idx < techMarquee.length ? escapeHtml(item.label) : ''}" width="28" height="28" loading="lazy" decoding="async" />
              <span>${escapeHtml(item.label)}</span>
            </div>
          `
          )
          .join('');
      }

      // 2x2 Capability Skills Grid
      const skillsGrid = document.getElementById('skillsGrid');
      if (skillsGrid && Array.isArray(skills)) {
        skillsGrid.innerHTML = skills
          .map(
            group => `
            <article class="skill-group reveal-item revealed">
              <div class="skill-group-header">
                <h3 class="skill-group-title">${escapeHtml(group.category)}</h3>
                ${group.subtitle ? `<p class="skill-group-sub">${escapeHtml(group.subtitle)}</p>` : ''}
              </div>
              <div class="skill-tags">
                ${(group.items || []).map(item => `<span class="skill-chip">${escapeHtml(item)}</span>`).join('')}
              </div>
            </article>
          `
          )
          .join('');
      }

      // Projects Grid + Category Filter Bar + Show All Toggle
      const projectsGrid = document.getElementById('projectsGrid');
      const filterBar = document.getElementById('projectFilters');
      const viewMoreBtn = document.getElementById('viewMoreBtn');
      const viewMoreWrap = document.getElementById('viewMoreWrap');

      if (projectsGrid && Array.isArray(projects)) {
        const visibleProjects = projects.filter(p => p.visible !== false);
        let activeCategory = 'All';
        let showAll = false;

        const categories = ['All', ...new Set(visibleProjects.map(p => p.category).filter(Boolean))];

        const renderFilters = () => {
          if (!filterBar) return;
          filterBar.innerHTML = categories
            .map(cat => {
              const count =
                cat === 'All'
                  ? visibleProjects.length
                  : visibleProjects.filter(p => p.category === cat).length;
              const isActive = cat === activeCategory;
              return `<button type="button" class="filter-tab ${isActive ? 'active' : ''}" role="tab" aria-selected="${isActive}" data-category="${escapeHtml(cat)}">${escapeHtml(cat)} (${count})</button>`;
            })
            .join('');
        };

        const renderProjects = () => {
          const filtered =
            activeCategory === 'All'
              ? visibleProjects
              : visibleProjects.filter(p => p.category === activeCategory);

          const displayed =
            activeCategory === 'All' && !showAll ? filtered.slice(0, 6) : filtered;

          projectsGrid.innerHTML = displayed
            .map((p, idx) => {
              const caseUrl = `./project.html?slug=${encodeURIComponent(p.slug || p.id)}`;
              const numLabel = p.num || String(idx + 1).padStart(2, '0');
              return `
                <article class="project-card">
                  <div class="card-inner">
                    <div class="card-header">
                      <span class="card-num">${escapeHtml(numLabel)}</span>
                      ${p.category ? `<span class="card-category">${escapeHtml(p.category)}</span>` : ''}
                    </div>
                    <h3 class="card-title">
                      <a href="${caseUrl}">${escapeHtml(p.title)}</a>
                    </h3>
                    <p class="card-desc">${escapeHtml(p.summary)}</p>
                    <div class="card-tags">
                      ${(p.tags || []).map(t => `<span>${escapeHtml(t)}</span>`).join('')}
                    </div>
                    <div class="card-actions">
                      <a href="${caseUrl}" class="card-action-link primary">Case Study &rarr;</a>
                      ${
                        p.liveUrl
                          ? `<a href="${escapeHtml(p.liveUrl)}" class="card-action-link" target="_blank" rel="noopener noreferrer">Live Site &#8599;</a>`
                          : ''
                      }
                      ${
                        p.githubUrl
                          ? `<a href="${escapeHtml(p.githubUrl)}" class="card-action-link" target="_blank" rel="noopener noreferrer">GitHub &#8599;</a>`
                          : ''
                      }
                    </div>
                  </div>
                  <div class="card-glow" aria-hidden="true"></div>
                </article>
              `;
            })
            .join('');

          if (viewMoreWrap && viewMoreBtn) {
            if (activeCategory === 'All' && filtered.length > 6) {
              viewMoreWrap.classList.remove('hidden');
              viewMoreBtn.textContent = showAll
                ? 'Show Featured (6)'
                : `Show All ${filtered.length} Projects`;
            } else {
              viewMoreWrap.classList.add('hidden');
            }
          }
        };

        renderFilters();
        renderProjects();

        filterBar?.addEventListener('click', e => {
          const tab = e.target.closest('.filter-tab');
          if (!tab) return;
          activeCategory = tab.dataset.category || 'All';
          renderFilters();
          renderProjects();
        });

        viewMoreBtn?.addEventListener('click', () => {
          showAll = !showAll;
          renderProjects();
        });
      }

      // Certifications Track (WebP thumbnails + Verify on Coursera + View PDF)
      const certTrack = document.getElementById('certTrack');
      if (certTrack && Array.isArray(certifications)) {
        certTrack.innerHTML = certifications
          .map(
            cert => `
            <article class="cert-card">
              <div class="cert-inner">
                <a href="${window.resolveAssetUrl(cert.pdfUrl)}" target="_blank" rel="noopener noreferrer" aria-label="View ${escapeHtml(cert.title)} certificate PDF">
                  <img src="${window.resolveAssetUrl(cert.thumbUrl)}" alt="${escapeHtml(cert.title)} certificate from ${escapeHtml(cert.issuer)}" width="760" height="587" loading="lazy" decoding="async" />
                </a>
                <h3>${escapeHtml(cert.title)}</h3>
                <p class="cert-issuer">${escapeHtml(cert.issuer)}</p>
                <div class="cert-actions">
                  ${
                    cert.verifyUrl
                      ? `<a href="${escapeHtml(cert.verifyUrl)}" class="cert-link verify" target="_blank" rel="noopener noreferrer">Verify &#8599;</a>`
                      : ''
                  }
                  <a href="${window.resolveAssetUrl(cert.pdfUrl)}" class="cert-link" target="_blank" rel="noopener noreferrer">PDF &#8599;</a>
                </div>
              </div>
            </article>
          `
          )
          .join('');
      }
    }

    /* ════════════════════════════════════════════════════════════════════════
       2. CERTIFICATE SLIDER CONTROLS
    ════════════════════════════════════════════════════════════════════════ */
    function scrollCertificates(direction) {
      const track = document.getElementById('certTrack');
      if (!track) return;
      track.scrollBy({ left: direction * 300, behavior: 'smooth' });
    }

    document.querySelector('.left-btn')?.addEventListener('click', () => scrollCertificates(-1));
    document.querySelector('.right-btn')?.addEventListener('click', () => scrollCertificates(1));

    /* ════════════════════════════════════════════════════════════════════════
       3. SCROLL REVEAL & SINGLE ACTIVE-NAV OBSERVER
    ════════════════════════════════════════════════════════════════════════ */
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const revealEls = document.querySelectorAll('.reveal-item');

    if (prefersReducedMotion) {
      revealEls.forEach(el => el.classList.add('revealed'));
    } else {
      const revealObserver = new IntersectionObserver(
        entries => {
          entries.forEach(entry => {
            if (entry.isIntersecting) {
              entry.target.classList.add('revealed');
              revealObserver.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.1, rootMargin: '0px 0px -30px 0px' }
      );
      revealEls.forEach(el => revealObserver.observe(el));
    }

    const navLinks = document.querySelectorAll('.nav-link[href^="#"]');
    const sectionObserver = new IntersectionObserver(
      entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            const activeHref = `#${entry.target.id}`;
            navLinks.forEach(link => {
              link.classList.toggle('active', link.getAttribute('href') === activeHref);
            });
          }
        });
      },
      { rootMargin: '-35% 0px -55% 0px', threshold: 0 }
    );
    document.querySelectorAll('section[id]').forEach(sec => sectionObserver.observe(sec));

    /* ════════════════════════════════════════════════════════════════════════
       4. THREE.JS INTERACTIVE 3D LANYARD BADGE (MEMORY-SAFE & OFF-SCREEN PAUSED)
    ════════════════════════════════════════════════════════════════════════ */
    (function initThreeScene() {
      const canvas = document.getElementById('heroCanvas');
      const stage = document.getElementById('heroStage');
      if (!canvas || !stage || typeof THREE === 'undefined') return;

      const badgeCfg = portfolioData?.profile?.idBadge || {};
      const displayNameUpper = (portfolioData?.profile?.displayName || 'MARISA CAMUNGGOL').toUpperCase();

      const COLORS = {
        accent: 0x29aa9b,
        accentGlow: 0x00ffe0,
        surface: 0x0e1420,
        text: 0xe8edf5,
        textMuted: 0x6b7a99
      };

      const scene = new THREE.Scene();
      const getStageSize = () => ({
        w: Math.max(260, stage.clientWidth || 360),
        h: Math.max(280, stage.clientHeight || 440)
      });

      const initialSize = getStageSize();
      const camera = new THREE.PerspectiveCamera(42, initialSize.w / initialSize.h, 0.1, 50);

      const updateCameraFraming = (w, h) => {
        camera.aspect = w / h;
        // Ensure card (1.62w x 2.45h) + strap fits comfortably at every aspect ratio
        const minZForWidth = 1.45 / Math.max(0.45, Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
        camera.position.set(0, 0.15, Math.max(6.15, minZForWidth));
        camera.updateProjectionMatrix();
      };
      updateCameraFraming(initialSize.w, initialSize.h);

      let renderer;
      try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
      } catch {
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(initialSize.w, initialSize.h, false);

      // Balanced natural portrait lighting + signature teal rim accent
      scene.add(new THREE.AmbientLight(0xffffff, 0.85));
      const keyLight = new THREE.DirectionalLight(0xffffff, 0.65);
      keyLight.position.set(3, 5, 5);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(COLORS.accent, 1.35);
      rimLight.position.set(-4, 2, -2);
      scene.add(rimLight);

      // Aspect-preserving cover crop draw helper
      function drawCoverImage(ctx, img, x, y, w, h) {
        const imgRatio = img.width / img.height;
        const boxRatio = w / h;
        let sx = 0,
          sy = 0,
          sw = img.width,
          sh = img.height;
        if (imgRatio > boxRatio) {
          sw = img.height * boxRatio;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / boxRatio;
          sy = (img.height - sh) * 0.2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
      }

      // Front Badge Texture
      const frontCanvas = document.createElement('canvas');
      frontCanvas.width = 512;
      frontCanvas.height = 800;
      const fCtx = frontCanvas.getContext('2d');
      const frontTexture = new THREE.CanvasTexture(frontCanvas);
      if ('colorSpace' in frontTexture && THREE.SRGBColorSpace) {
        frontTexture.colorSpace = THREE.SRGBColorSpace;
      } else if ('encoding' in frontTexture && THREE.sRGBEncoding) {
        frontTexture.encoding = THREE.sRGBEncoding;
      }

      function drawFrontCard(loadedImg = null) {
        fCtx.fillStyle = '#0e1420';
        fCtx.fillRect(0, 0, 512, 800);

        // Lanyard slot
        fCtx.fillStyle = '#080c12';
        fCtx.beginPath();
        fCtx.roundRect(206, 36, 100, 18, 9);
        fCtx.fill();
        fCtx.strokeStyle = 'rgba(0, 255, 224, 0.28)';
        fCtx.lineWidth = 2;
        fCtx.stroke();

        // Outer border
        fCtx.strokeStyle = 'rgba(41, 170, 155, 0.35)';
        fCtx.lineWidth = 6;
        fCtx.strokeRect(18, 18, 476, 764);

        const photoX = 116,
          photoY = 120,
          photoW = 280,
          photoH = 320;
        fCtx.fillStyle = '#080c12';
        fCtx.fillRect(photoX, photoY, photoW, photoH);

        if (loadedImg) {
          drawCoverImage(fCtx, loadedImg, photoX, photoY, photoW, photoH);
        } else {
          fCtx.fillStyle = '#29aa9b';
          fCtx.font = 'bold 42px monospace';
          fCtx.textAlign = 'center';
          fCtx.fillText('MC', 256, 294);
        }

        fCtx.strokeStyle = '#29aa9b';
        fCtx.lineWidth = 4;
        fCtx.strokeRect(photoX, photoY, photoW, photoH);

        fCtx.textAlign = 'center';
        fCtx.fillStyle = '#e8edf5';
        fCtx.font = 'bold 28px sans-serif';
        fCtx.fillText(displayNameUpper, 256, 502);

        fCtx.fillStyle = '#29aa9b';
        fCtx.font = 'bold 19px monospace';
        fCtx.fillText(badgeCfg.frontTitle || '// CPE UNDERGRADUATE', 256, 544);

        fCtx.fillStyle = '#8fa0bf';
        fCtx.font = '14px monospace';
        fCtx.fillText(badgeCfg.frontSubtitle || 'AI · FULL-STACK · EMBEDDED · FPGA', 256, 588);

        fCtx.fillStyle = 'rgba(0, 255, 224, 0.58)';
        fCtx.font = '13px monospace';
        fCtx.fillText(badgeCfg.flipHint || '[ CLICK OR DRAG BADGE ]', 256, 650);

        fCtx.fillStyle = 'rgba(41, 170, 155, 0.28)';
        for (let x = 96; x < 416; x += 14) {
          const barW = x % 28 === 0 ? 8 : 4;
          fCtx.fillRect(x, 690, barW, 40);
        }

        frontTexture.needsUpdate = true;
      }

      // Back Badge Texture
      const backCanvas = document.createElement('canvas');
      backCanvas.width = 512;
      backCanvas.height = 800;
      const bCtx = backCanvas.getContext('2d');
      const backTexture = new THREE.CanvasTexture(backCanvas);
      if ('colorSpace' in backTexture && THREE.SRGBColorSpace) {
        backTexture.colorSpace = THREE.SRGBColorSpace;
      } else if ('encoding' in backTexture && THREE.sRGBEncoding) {
        backTexture.encoding = THREE.sRGBEncoding;
      }

      function drawBackCard(loadedQrImg = null) {
        bCtx.fillStyle = '#080c12';
        bCtx.fillRect(0, 0, 512, 800);

        bCtx.strokeStyle = 'rgba(41, 170, 155, 0.35)';
        bCtx.lineWidth = 6;
        bCtx.strokeRect(18, 18, 476, 764);

        bCtx.fillStyle = '#0e1420';
        bCtx.beginPath();
        bCtx.roundRect(206, 36, 100, 18, 9);
        bCtx.fill();
        bCtx.strokeStyle = 'rgba(0, 255, 224, 0.28)';
        bCtx.lineWidth = 2;
        bCtx.stroke();

        const qrSize = 250;
        const qrX = (512 - qrSize) / 2;
        const qrY = 168;

        bCtx.fillStyle = '#0e1420';
        bCtx.fillRect(qrX, qrY, qrSize, qrSize);

        if (loadedQrImg) {
          bCtx.drawImage(loadedQrImg, qrX, qrY, qrSize, qrSize);
        }

        bCtx.strokeStyle = '#29aa9b';
        bCtx.lineWidth = 4;
        bCtx.strokeRect(qrX, qrY, qrSize, qrSize);

        bCtx.textAlign = 'center';
        bCtx.fillStyle = '#e8edf5';
        bCtx.font = 'bold 20px monospace';
        bCtx.fillText(badgeCfg.backHeading || 'SCAN TO CONNECT ON VIBER', 256, 486);

        bCtx.fillStyle = '#29aa9b';
        bCtx.font = '15px monospace';
        bCtx.fillText(badgeCfg.backLocation || 'IMUS CITY, CAVITE // PH', 256, 526);

        bCtx.fillStyle = '#0e1420';
        bCtx.fillRect(54, 585, 404, 104);
        bCtx.strokeStyle = 'rgba(41, 170, 155, 0.25)';
        bCtx.lineWidth = 2;
        bCtx.strokeRect(54, 585, 404, 104);

        bCtx.fillStyle = '#9aa8c2';
        bCtx.font = '14px monospace';
        bCtx.fillText(badgeCfg.backSchool || 'MAPÚA UNIVERSITY (UOX) // BS CPE', 256, 626);
        bCtx.fillStyle = '#29aa9b';
        bCtx.fillText(badgeCfg.backSub || 'REMOTE-READY · COURSEWORK 2027', 256, 658);

        backTexture.needsUpdate = true;
      }

      drawFrontCard();
      drawBackCard();

      const loader = new THREE.TextureLoader();
      loader.load(window.resolveAssetUrl(badgeCfg.photoUrl || './pictures/idpic.webp'), tex => {
        drawFrontCard(tex.image);
        renderOnce();
      });
      loader.load(window.resolveAssetUrl(badgeCfg.qrUrl || './pictures/qr-themed.png'), tex => {
        drawBackCard(tex.image);
        renderOnce();
      });

      // 3D Card & Metal Clasp
      const idGroup = new THREE.Group();
      scene.add(idGroup);

      const cardWidth = 1.62;
      const cardHeight = 2.48;
      const cardDepth = 0.05;

      const cardGeo = new THREE.BoxGeometry(cardWidth, cardHeight, cardDepth);
      const sideMat = new THREE.MeshStandardMaterial({ color: COLORS.surface, roughness: 0.35, metalness: 0.8 });
      const frontMat = new THREE.MeshStandardMaterial({ map: frontTexture, roughness: 0.35, metalness: 0.08 });
      const backMat = new THREE.MeshStandardMaterial({ map: backTexture, roughness: 0.35, metalness: 0.08 });

      const cardMesh = new THREE.Mesh(cardGeo, [sideMat, sideMat, sideMat, sideMat, frontMat, backMat]);
      cardMesh.position.y = -cardHeight / 2;
      idGroup.add(cardMesh);

      const borderLines = new THREE.LineSegments(
        new THREE.EdgesGeometry(cardGeo),
        new THREE.LineBasicMaterial({ color: COLORS.accent, transparent: true, opacity: 0.65 })
      );
      cardMesh.add(borderLines);

      const clipMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.22, 0.08),
        new THREE.MeshStandardMaterial({ color: COLORS.textMuted, metalness: 0.88, roughness: 0.22 })
      );
      clipMesh.position.y = 0.05;
      idGroup.add(clipMesh);

      // Verlet Lanyard Setup (Zero Per-Frame Geometry Re-Allocation)
      const anchorY = 2.65;
      const numNodes = 14;
      const ropeLength = 2.15;
      const segmentLength = ropeLength / (numNodes - 1);

      const nodes = [];
      for (let i = 0; i < numNodes; i++) {
        const y = anchorY - i * segmentLength;
        const kick = i === numNodes - 1 && !prefersReducedMotion ? 0.28 : 0;
        nodes.push({
          pos: new THREE.Vector3(kick, y, 0),
          oldPos: new THREE.Vector3(0, y, 0),
          isPinned: i === 0
        });
      }

      const strapWidth = 0.14;
      const strapGeo = new THREE.PlaneGeometry(strapWidth, 1, 1, numNodes - 1);
      const strapMat = new THREE.MeshStandardMaterial({
        color: COLORS.surface,
        roughness: 0.55,
        metalness: 0.3,
        side: THREE.DoubleSide
      });
      scene.add(new THREE.Mesh(strapGeo, strapMat));

      // Center teal stitch updated in-place via BufferAttribute (replaces leaky TubeGeometry)
      const stitchWidth = 0.022;
      const stitchGeo = new THREE.PlaneGeometry(stitchWidth, 1, 1, numNodes - 1);
      const stitchMat = new THREE.MeshBasicMaterial({
        color: COLORS.accent,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2
      });
      scene.add(new THREE.Mesh(stitchGeo, stitchMat));

      // Scoped Pointer Interaction
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      const downPointer = new THREE.Vector2();
      const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
      const intersectPoint = new THREE.Vector3();
      const grabOffset = new THREE.Vector3();
      const diffScratch = new THREE.Vector3();
      const targetScratch = new THREE.Vector3();
      const camDirScratch = new THREE.Vector3();

      let isDragging = false;
      let isHovered = false;
      let downTime = 0;
      let flipOffset = 0;

      function updatePointer(e) {
        const pt = e.touches && e.touches.length ? e.touches[0] : e;
        const rect = canvas.getBoundingClientRect();
        pointer.x = ((pt.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((pt.clientY - rect.top) / rect.height) * 2 + 1;
      }

      function onPointerDown(e) {
        updatePointer(e);
        raycaster.setFromCamera(pointer, camera);
        if (raycaster.intersectObject(cardMesh).length > 0) {
          isDragging = true;
          downTime = performance.now();
          downPointer.copy(pointer);
          borderLines.material.color.setHex(COLORS.accentGlow);
          borderLines.material.opacity = 0.95;

          const endNode = nodes[numNodes - 1];
          camera.getWorldDirection(camDirScratch);
          dragPlane.setFromNormalAndCoplanarPoint(camDirScratch, endNode.pos);
          if (raycaster.ray.intersectPlane(dragPlane, intersectPoint)) {
            grabOffset.copy(endNode.pos).sub(intersectPoint);
          }
          startLoop();
        }
      }

      function onPointerMove(e) {
        if (!isDragging && e.target !== canvas) return;
        updatePointer(e);
        raycaster.setFromCamera(pointer, camera);

        if (isDragging) {
          if (raycaster.ray.intersectPlane(dragPlane, intersectPoint)) {
            const endNode = nodes[numNodes - 1];
            targetScratch.copy(intersectPoint).add(grabOffset);
            targetScratch.x = Math.max(-1.6, Math.min(1.6, targetScratch.x));
            targetScratch.y = Math.max(-0.4, Math.min(2.1, targetScratch.y));
            targetScratch.z = 0.35;
            endNode.pos.lerp(targetScratch, 0.45);
          }
        } else {
          const hit = raycaster.intersectObject(cardMesh).length > 0;
          if (hit !== isHovered) {
            isHovered = hit;
            borderLines.material.opacity = hit ? 0.9 : 0.65;
          }
        }
      }

      function onPointerUp() {
        if (!isDragging) return;
        const elapsed = performance.now() - downTime;
        const moveDist = pointer.distanceTo(downPointer);
        const endNode = nodes[numNodes - 1];
        const vx = endNode.pos.x - endNode.oldPos.x;

        if (elapsed < 280 && moveDist < 0.08) {
          flipOffset += Math.PI;
          endNode.oldPos.z += 0.06;
        } else if (Math.abs(vx) > 0.07) {
          flipOffset += Math.sign(vx) * Math.PI * 2;
        }

        isDragging = false;
        borderLines.material.color.setHex(COLORS.accent);
        borderLines.material.opacity = isHovered ? 0.9 : 0.65;
      }

      canvas.addEventListener('mousedown', onPointerDown);
      window.addEventListener('mousemove', onPointerMove, { passive: true });
      window.addEventListener('mouseup', onPointerUp);
      canvas.addEventListener('touchstart', onPointerDown, { passive: true });
      window.addEventListener('touchmove', onPointerMove, { passive: true });
      window.addEventListener('touchend', onPointerUp);

      const gravityY = -0.0065;
      const damping = 0.975;
      const constraintSteps = 12;
      let cardRotZ = 0;
      let cardRotY = 0;
      let isHeroVisible = true;
      let rafId = null;

      function stepPhysicsAndSync() {
        for (let i = 0; i < numNodes; i++) {
          const n = nodes[i];
          if (n.isPinned || (isDragging && i === numNodes - 1)) continue;
          const vx = (n.pos.x - n.oldPos.x) * damping;
          const vy = (n.pos.y - n.oldPos.y) * damping;
          const vz = (n.pos.z - n.oldPos.z) * damping;
          n.oldPos.copy(n.pos);
          n.pos.x += vx;
          n.pos.y += vy + gravityY;
          n.pos.z += vz;
        }

        for (let step = 0; step < constraintSteps; step++) {
          for (let i = 0; i < numNodes - 1; i++) {
            const n1 = nodes[i];
            const n2 = nodes[i + 1];
            diffScratch.subVectors(n2.pos, n1.pos);
            const dist = diffScratch.length();
            if (dist === 0) continue;
            const scalar = ((segmentLength - dist) / dist) * 0.5;
            diffScratch.multiplyScalar(scalar);

            if (!n1.isPinned) n1.pos.sub(diffScratch);
            if (isDragging && i + 1 === numNodes - 1) {
              n1.pos.sub(diffScratch);
            } else {
              n2.pos.add(diffScratch);
            }
          }
        }

        const strapPos = strapGeo.attributes.position;
        const stitchPos = stitchGeo.attributes.position;
        for (let i = 0; i < numNodes; i++) {
          const p = nodes[i].pos;
          strapPos.setXYZ(i * 2, p.x - strapWidth / 2, p.y, p.z);
          strapPos.setXYZ(i * 2 + 1, p.x + strapWidth / 2, p.y, p.z);
          stitchPos.setXYZ(i * 2, p.x - stitchWidth / 2, p.y, p.z + 0.003);
          stitchPos.setXYZ(i * 2 + 1, p.x + stitchWidth / 2, p.y, p.z + 0.003);
        }
        strapPos.needsUpdate = true;
        stitchPos.needsUpdate = true;
        strapGeo.computeVertexNormals();

        const endNode = nodes[numNodes - 1];
        const prevNode = nodes[numNodes - 3];
        idGroup.position.copy(endNode.pos);

        const dx = endNode.pos.x - prevNode.pos.x;
        const dy = endNode.pos.y - prevNode.pos.y;
        const targetRotZ = Math.atan2(dx, -dy) * 0.65;
        cardRotZ += (targetRotZ - cardRotZ) * 0.15;
        idGroup.rotation.z = cardRotZ;

        const vx = endNode.pos.x - endNode.oldPos.x;
        const idleSway = prefersReducedMotion ? 0 : Math.sin(Date.now() * 0.0014) * 0.1;
        const swayY = isDragging ? pointer.x * 0.42 : vx * 4.2 + idleSway;
        const targetRotY = flipOffset + swayY;
        cardRotY += (targetRotY - cardRotY) * 0.085;
        idGroup.rotation.y = cardRotY;
      }

      function renderOnce() {
        stepPhysicsAndSync();
        renderer.render(scene, camera);
      }

      function loop() {
        if (!isHeroVisible || document.hidden) {
          rafId = null;
          return;
        }
        renderOnce();
        rafId = requestAnimationFrame(loop);
      }

      function startLoop() {
        if (!rafId && isHeroVisible && !document.hidden) {
          rafId = requestAnimationFrame(loop);
        }
      }

      // Pause WebGL completely when Hero leaves viewport or tab is hidden
      const heroVisObserver = new IntersectionObserver(
        entries => {
          isHeroVisible = entries[0]?.isIntersecting ?? true;
          if (isHeroVisible) startLoop();
        },
        { threshold: 0.02 }
      );
      heroVisObserver.observe(stage);

      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && isHeroVisible) startLoop();
      });

      const handleResize = () => {
        const { w, h } = getStageSize();
        updateCameraFraming(w, h);
        renderer.setSize(w, h, false);
        renderOnce();
      };

      if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(handleResize).observe(stage);
      } else {
        window.addEventListener('resize', handleResize);
      }

      if (prefersReducedMotion) {
        for (let i = 0; i < 30; i++) stepPhysicsAndSync();
        renderer.render(scene, camera);
      } else {
        startLoop();
      }
    })();

    /* ════════════════════════════════════════════════════════════════════════
       5. AUTHENTICATED GMAIL CONTACT FORM HANDLER (/api/contact)
    ════════════════════════════════════════════════════════════════════════ */
    const contactForm = document.getElementById('contactForm');
    const submitBtn = document.getElementById('contactSubmitBtn');
    const btnText = submitBtn?.querySelector('.btn-text');
    const formStatus = document.getElementById('formStatus');
    let formStartedAt = Date.now();
    let isSubmitting = false;

    if (contactForm) {
      const fields = ['name', 'email', 'subject', 'message'];

      const setFieldError = (fieldId, msg) => {
        const input = document.getElementById(fieldId);
        const errSpan = document.getElementById(`err-${fieldId}`);
        if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
        if (errSpan) errSpan.textContent = msg || '';
      };

      fields.forEach(id => {
        document.getElementById(id)?.addEventListener('input', () => setFieldError(id, ''));
      });

      const showBanner = (type, message) => {
        if (!formStatus) return;
        formStatus.className = `form-status visible ${type}`;
        formStatus.setAttribute('role', type === 'error' ? 'alert' : 'status');
        formStatus.textContent = message;
      };

      contactForm.addEventListener('submit', async e => {
        e.preventDefault();
        if (isSubmitting) return;

        if (formStatus) formStatus.className = 'form-status';

        const nameVal = document.getElementById('name')?.value.trim() || '';
        const emailVal = document.getElementById('email')?.value.trim() || '';
        const subjectVal = document.getElementById('subject')?.value.trim() || '';
        const messageVal = document.getElementById('message')?.value.trim() || '';
        const honeypotVal = document.getElementById('company_website')?.value || '';

        let hasErrors = false;
        if (nameVal.length < 2) {
          setFieldError('name', 'Please enter your name (at least 2 characters).');
          hasErrors = true;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailVal)) {
          setFieldError('email', 'Please enter a valid email address.');
          hasErrors = true;
        }
        if (subjectVal.length < 2) {
          setFieldError('subject', 'Please enter a brief subject.');
          hasErrors = true;
        }
        if (messageVal.length < 10) {
          setFieldError('message', 'Please enter at least 10 characters.');
          hasErrors = true;
        }

        if (hasErrors) {
          const firstInvalid = contactForm.querySelector('[aria-invalid="true"]');
          firstInvalid?.focus();
          return;
        }

        isSubmitting = true;
        if (submitBtn) submitBtn.disabled = true;
        if (btnText) btnText.textContent = 'Sending...';

        try {
          const res = await fetch('/api/contact', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: nameVal,
              email: emailVal,
              subject: subjectVal,
              message: messageVal,
              company_website: honeypotVal,
              formStartedAt
            })
          });

          const data = await res.json().catch(() => ({}));

          if (res.ok && data.ok) {
            contactForm.reset();
            fields.forEach(f => setFieldError(f, ''));
            formStartedAt = Date.now();
            if (btnText) btnText.textContent = 'Message Sent ✓';
            showBanner(
              'success',
              data.message || 'Message sent! A confirmation email has been sent to your inbox.'
            );
            setTimeout(() => {
              if (btnText) btnText.textContent = 'Send Message';
            }, 4000);
          } else {
            if (data.fieldErrors && typeof data.fieldErrors === 'object') {
              Object.entries(data.fieldErrors).forEach(([k, msg]) => setFieldError(k, String(msg)));
            }
            if (btnText) btnText.textContent = 'Send Message';
            showBanner(
              'error',
              data.error ||
                'Unable to send message right now. Please email mjcamunggol@gmail.com directly.'
            );
          }
        } catch {
          if (btnText) btnText.textContent = 'Send Message';
          showBanner(
            'error',
            'Network error while sending message. Please try again or email mjcamunggol@gmail.com directly.'
          );
        } finally {
          isSubmitting = false;
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
  })
  .catch(err => {
    console.error('[Portfolio Init Error]', err);
  });