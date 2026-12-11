// Pointer, keyboard and button wiring. All game actions go through app.handle.
import { eventToWorld, view, updateForecastNumbers } from './render.js';
import { findProvinceAt } from './map.js';
import { initAudio } from './audio.js';

export function bindInput(app) {
  const canvas = document.getElementById('map');
  document.addEventListener('pointerdown', () => { initAudio(); }, { once: true });

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const { x, y } = eventToWorld(e.clientX, e.clientY);
    const id = findProvinceAt(x, y);
    const rect = canvas.getBoundingClientRect();
    app.hoverAt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    if (id !== app.hover) {
      app.hover = id;
      canvas.style.cursor = id ? 'pointer' : 'default';
    }
  });

  canvas.addEventListener('pointerleave', () => {
    if (app.hover) { app.hover = null; }
    canvas.style.cursor = 'default';
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    initAudio();
    const { x, y } = eventToWorld(e.clientX, e.clientY);
    const id = findProvinceAt(x, y);
    if (id) app.onProvinceClick(id);
    else app.clearSelection();
  });

  document.addEventListener('click', (e) => {
    if (app.menuOpen && !e.target.closest('.menu')) {
      app.menuOpen = false;
      app.render();
    }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'backdrop') {
      if (e.target === el) app.handle('cancelModal', el.dataset);
      return;
    }
    if (el.tagName === 'BUTTON' && el.disabled) return;
    e.preventDefault();
    initAudio();
    app.handle(act, el.dataset);
  });

  document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'troop-range') {
      const v = Number(e.target.value);
      if (app.forecast) {
        app.forecast.troops = v;
        updateForecastNumbers(app);
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    initAudio();
    if (e.key === 'Escape') { app.handle('escape'); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (app.screen !== 'game' || app.modal || app.end) return;
    const el = e.target;
    const typing = el && el.closest && el.closest('input, textarea, select');
    const onButton = el && el.closest && el.closest('button, a, summary');
    if (typing) return;
    const arrows = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    if (arrows[e.key]) { e.preventDefault(); app.handle('moveSelection', { dir: arrows[e.key] }); return; }
    if (e.key === 'Enter' && !onButton && app.march) { e.preventDefault(); app.handle('pickTarget'); return; }
    if (e.key === ' ' && !onButton) { e.preventDefault(); app.handle('endSeason'); return; }
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === 'i' || k === 'r') {
      const btn = document.querySelector(`.order[data-act="${k === 'i' ? 'irrigate' : 'recruit'}"]`);
      if (btn && !btn.disabled) app.handle(btn.dataset.act);
    } else if (k === 'm') app.handle(app.march ? 'cancelMarch' : 'march');
  });

  window.addEventListener('resize', () => {
    if (view.canvas) app.render();
  });
}
