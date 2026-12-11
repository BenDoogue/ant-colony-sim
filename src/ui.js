// HUD: toolbar buttons, live stats, help panel, title screen, toasts.
import { PHER_MODES } from './renderer.js';

const $ = (s) => document.querySelector(s);
const fmt = (n) => n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(n);

export class UI {
  constructor(app) {
    this.app = app;
    this.helpOpen = false;
    this.minimapOpen = innerWidth > 700;
    this.lastStats = 0;
    this.els = {
      ants: $('#s-ants'), stored: $('#s-stored'), left: $('#s-left'), fps: $('#s-fps'), seed: $('#s-seed'), time: $('#s-time'),
      toast: $('#toast'), help: $('#help'), title: $('#title'), minimapWrap: $('#minimap-wrap'), speed: $('#speed-label'),
    };
    document.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); this._action(b.dataset.action); b.blur(); }));
    $('#start').addEventListener('click', () => app.start());
    this.els.title.addEventListener('click', (e) => { if (e.target === this.els.title) app.start(); });
    this.els.help.addEventListener('click', (e) => { if (e.target === this.els.help) this.toggleHelp(false); });
    this.els.minimapWrap.classList.toggle('hidden', !this.minimapOpen);
    this.sync();
  }

  _action(a) {
    const app = this.app;
    switch (a) {
      case 'pause': app.togglePause(); break;
      case 'speed': app.cycleSpeed(); break;
      case 'pher': app.cyclePheromones(); break;
      case 'tool-pan': app.setTool('pan'); break;
      case 'tool-food': app.setTool('food'); break;
      case 'tool-wall': app.setTool('wall'); break;
      case 'tool-erase': app.setTool('erase'); break;
      case 'zoom-in': app.camera.stepZoom(1); break;
      case 'zoom-out': app.camera.stepZoom(-1); break;
      case 'fit': app.camera.fit(); break;
      case 'reseed': app.newWorld(); break;
      case 'help': this.toggleHelp(); break;
      case 'minimap': this.toggleMinimap(); break;
      case 'close-help': this.toggleHelp(false); break;
    }
  }

  sync() {
    const app = this.app;
    document.querySelectorAll('[data-action^="tool-"]').forEach((b) => b.classList.toggle('active', b.dataset.action === 'tool-' + app.tool));
    const pb = document.querySelector('[data-action="pause"]');
    pb.querySelector('i').className = 'ic ic-' + (app.paused ? 'play' : 'pause');
    pb.title = app.paused ? 'Play (Space)' : 'Pause (Space)';
    this.els.speed.textContent = app.speed + 'x';
    const ph = document.querySelector('[data-action="pher"]');
    ph.classList.toggle('active', PHER_MODES[app.renderer.pherMode] !== 'off');
    ph.dataset.mode = PHER_MODES[app.renderer.pherMode];
    document.querySelector('[data-action="minimap"]').classList.toggle('active', this.minimapOpen);
    app.canvas.dataset.tool = app.tool;
  }

  update(now) {
    if (now - this.lastStats < 250) return;
    this.lastStats = now;
    const s = this.app.sim, e = this.els;
    e.ants.textContent = fmt(s.colony.count);
    e.stored.textContent = fmt(s.stats.delivered);
    e.left.textContent = fmt(s.world.totalFood);
    e.fps.textContent = Math.round(this.app.fps);
    e.seed.textContent = this.app.seedLabel;
    const secs = Math.floor(s.tick / 60);
    e.time.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  }

  toast(msg) {
    const t = this.els.toast;
    t.textContent = msg; t.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => t.classList.remove('show'), 1600);
  }

  toggleHelp(force) {
    this.helpOpen = force ?? !this.helpOpen;
    this.els.help.classList.toggle('hidden', !this.helpOpen);
  }

  toggleMinimap() {
    this.minimapOpen = !this.minimapOpen;
    this.els.minimapWrap.classList.toggle('hidden', !this.minimapOpen);
    this.sync();
  }

  hideTitle() { this.els.title.classList.add('gone'); document.body.classList.add('playing'); }
}
