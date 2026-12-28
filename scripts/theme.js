const STORAGE_KEY = 'theme';

function preferredTheme() {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === 'light' || stored === 'dark') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
}

export function initTheme() {
  applyTheme(preferredTheme());
}

export function createThemeToggle() {
  const wrapper = document.createElement('div');
  wrapper.className = 'theme-toggle-wrapper nav-tools-wrapper';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'nav-theme-toggle';

  const sync = () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    button.setAttribute('aria-pressed', String(dark));
    button.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    button.textContent = dark ? '☀' : '☾';
  };

  button.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem(STORAGE_KEY, next);
    applyTheme(next);
    sync();
  });

  sync();
  wrapper.append(button);
  return wrapper;
}

const canHover = window.matchMedia('(hover: hover) and (pointer: fine)');

/** Zooms the image inside `container` toward the cursor; disabled on touch devices. */
export function addHoverMagnifier(container, scale = 2) {
  container.classList.add('magnifier');
  const getImg = () => container.querySelector('img');

  container.addEventListener('pointermove', (e) => {
    const img = getImg();
    if (!img || e.pointerType !== 'mouse' || !canHover.matches) return;
    const rect = container.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    img.style.transformOrigin = `${x}% ${y}%`;
    img.style.transform = `scale(${scale})`;
  });

  container.addEventListener('pointerleave', () => {
    const img = getImg();
    if (img) img.style.transform = '';
  });
}
