/* ═══════════════════════════════════════════════════════
   BEBOB GLOBAL NAV  ·  nav.js
   Handles back button + logo behavior on every page.
   Include after nav.css, before closing </body>.
═══════════════════════════════════════════════════════ */
(function () {
  'use strict';

  document.addEventListener('DOMContentLoaded', function () {
    const header  = document.querySelector('.app-header');
    if (!header) return;

    const backBtn = header.querySelector('.nav-back');

    // ── BACK BUTTON ──
    if (backBtn) {
      const dest = sessionStorage.getItem('bebob_back') || header.dataset.back;

      if (!dest) {
        // Home page or no destination — hide the back button
        backBtn.classList.add('nav-back-hidden');
      } else {
        backBtn.addEventListener('click', function () {
          sessionStorage.removeItem('bebob_back');
          // Soft fade-out before navigate (matches index.html fade transition)
          document.body.style.transition = 'opacity .18s ease';
          document.body.style.opacity = '0';
          setTimeout(function () {
            window.location.href = dest;
          }, 160);
        });
      }
    }

    // ── LOGO → HOME ──
    const logoLink = header.querySelector('.nav-logo-link');
    if (logoLink) {
      // Logo href is already set in HTML; add the same fade-out
      logoLink.addEventListener('click', function (e) {
        const href = logoLink.getAttribute('href');
        if (!href || href === '#') return;
        // Don't double-navigate if already on that page
        const current = window.location.pathname.split('/').pop() || 'index.html';
        if (href === current) return;
        e.preventDefault();
        document.body.style.transition = 'opacity .18s ease';
        document.body.style.opacity = '0';
        setTimeout(function () {
          window.location.href = href;
        }, 160);
      });
    }

    // ── FADE IN on page load ──
    // Only trigger if the body isn't already made visible by inline script
    if (!document.body.classList.contains('visible') &&
        getComputedStyle(document.body).opacity !== '1') {
      document.body.style.opacity = '0';
      requestAnimationFrame(function () {
        document.body.style.transition = 'opacity .22s ease';
        document.body.style.opacity = '1';
      });
    }
  });
})();
