/**
 * Blood site enhancements: theme toggle and gallery lightbox.
 * External deferred JS file for CSP and testability.
 *
 * Preserves existing contracts:
 * - Search: existing /api/search contract (client-side filtering)
 * - Analytics: StatsBeacon integration (to be wired)
 * - Theme: localStorage persistence + system preference detection
 */

(function() {
  'use strict';

  // Theme toggle
  const themeToggle = document.getElementById('theme-toggle');
  if (themeToggle) {
    // Restore saved theme or detect system preference
    const saved = localStorage.getItem('theme');
    if (saved) {
      document.documentElement.setAttribute('data-theme', saved);
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      document.documentElement.setAttribute('data-theme', 'light');
    } else {
      document.documentElement.setAttribute('data-theme', 'dark');
    }

    themeToggle.addEventListener('click', function() {
      const current = document.documentElement.getAttribute('data-theme');
      const next = current === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('theme', next);
    });
  }

  // Gallery lightbox using native dialog
  const galleryItems = document.querySelectorAll('.gallery-item');
  let dialog = null;
  let currentIndex = 0;
  let images = [];
  let triggerElement = null;

  for (let i = 0; i < galleryItems.length; i++) {
    (function(index) {
      galleryItems[index].addEventListener('click', function(e) {
        // Preserve modifier-click behavior (open in new tab, etc.)
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) {
          return;
        }
        e.preventDefault();
        triggerElement = galleryItems[index];
        openLightbox(index);
      });
    })(i);
  }

  function openLightbox(index) {
    currentIndex = index;
    images = Array.from(galleryItems).map(function(item) {
      return item.querySelector('img');
    });

    // Create native dialog
    dialog = document.createElement('dialog');
    dialog.className = 'lightbox';
    dialog.setAttribute('aria-label', 'Image lightbox');

    const img = document.createElement('img');
    img.src = images[currentIndex].src;
    img.alt = images[currentIndex].alt;
    dialog.appendChild(img);

    const close = document.createElement('button');
    close.className = 'lightbox-close';
    close.setAttribute('aria-label', 'Close');
    close.textContent = '×';
    close.addEventListener('click', closeLightbox);
    dialog.appendChild(close);

    const prev = document.createElement('button');
    prev.className = 'lightbox-prev';
    prev.setAttribute('aria-label', 'Previous');
    prev.textContent = '‹';
    prev.addEventListener('click', function() { navigate(-1); });
    dialog.appendChild(prev);

    const next = document.createElement('button');
    next.className = 'lightbox-next';
    next.setAttribute('aria-label', 'Next');
    next.textContent = '›';
    next.addEventListener('click', function() { navigate(1); });
    dialog.appendChild(next);

    document.body.appendChild(dialog);
    dialog.showModal();

    // Keyboard navigation
    dialog.addEventListener('keydown', handleKeydown);
    close.focus();
  }

  function closeLightbox() {
    if (dialog) {
      dialog.close();
      document.body.removeChild(dialog);
      dialog = null;

      // Restore focus to trigger element
      if (triggerElement) {
        triggerElement.focus();
        triggerElement = null;
      }
    }
  }

  function navigate(direction) {
    currentIndex = (currentIndex + direction + images.length) % images.length;
    const img = dialog.querySelector('img');
    img.src = images[currentIndex].src;
    img.alt = images[currentIndex].alt;
  }

  function handleKeydown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeLightbox();
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      navigate(-1);
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      navigate(1);
    }
  }

  // Search UI
  const searchToggle = document.getElementById('search-toggle');
  const searchDialog = document.getElementById('search-dialog');
  const searchInput = document.getElementById('search-input');
  const searchResults = document.getElementById('search-results');
  let searchItems = [];
  let selectedIndex = -1;

  if (searchToggle && searchDialog && searchInput && searchResults) {
    // Load search items
    fetch('/api/search')
      .then(r => r.json())
      .then(items => { searchItems = items; })
      .catch(() => { searchItems = []; });

    // Toggle search dialog
    searchToggle.addEventListener('click', function() {
      searchDialog.showModal();
      searchInput.focus();
      selectedIndex = -1;
    });

    // Close on escape
    searchDialog.addEventListener('close', function() {
      searchInput.value = '';
      searchResults.innerHTML = '';
      selectedIndex = -1;
    });

    // Search input handler
    searchInput.addEventListener('input', function() {
      const query = this.value.toLowerCase().trim();
      if (query.length < 2) {
        searchResults.innerHTML = '';
        selectedIndex = -1;
        return;
      }

      const matches = searchItems.filter(item =>
        item.title.toLowerCase().includes(query) ||
        (item.description && item.description.toLowerCase().includes(query)) ||
        (item.searchText && item.searchText.toLowerCase().includes(query))
      ).slice(0, 10);

      if (matches.length === 0) {
        searchResults.innerHTML = '<li class="search-no-results">No results found</li>';
        selectedIndex = -1;
        return;
      }

      searchResults.innerHTML = matches.map((item, i) =>
        `<li class="search-result" data-index="${i}">
          <a href="${item.href}" ${item.external ? 'target="_blank" rel="noopener noreferrer"' : ''}>
            <strong>${item.title}</strong>
            ${item.description ? `<br><small>${item.description}</small>` : ''}
          </a>
        </li>`
      ).join('');

      selectedIndex = -1;
    });

    // Keyboard navigation
    searchInput.addEventListener('keydown', function(e) {
      const items = searchResults.querySelectorAll('.search-result');
      if (items.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        selectedIndex = (selectedIndex + 1) % items.length;
        updateSelection(items);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        selectedIndex = selectedIndex <= 0 ? items.length - 1 : selectedIndex - 1;
        updateSelection(items);
      } else if (e.key === 'Enter' && selectedIndex >= 0) {
        e.preventDefault();
        items[selectedIndex].querySelector('a').click();
      }
    });

    function updateSelection(items) {
      items.forEach((item, i) => {
        item.classList.toggle('selected', i === selectedIndex);
      });
      if (selectedIndex >= 0) {
        items[selectedIndex].scrollIntoView({ block: 'nearest' });
      }
    }
  }

})();
