/* MixMind DJ – UI widgets: knobs, vertical and horizontal sliders */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  class Knob {
    constructor(el, opts) {
      this.el = el;
      this.min = +el.dataset.min; this.max = +el.dataset.max; this.def = +el.dataset.def;
      this.value = this.def; this.onChange = opts.onChange; this.dragging = false;
      el.innerHTML = `<div class="kw"><svg viewBox="0 0 42 42"><path class="bg" d="" fill="none" stroke="#000" stroke-width="3"/><path class="arc" d="" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg><div class="dial"></div></div><div class="lab">${el.dataset.label}</div>`;
      el.style.color = 'var(--c, var(--ai))';
      this.dial = el.querySelector('.dial');
      this.arc = el.querySelector('.arc');
      el.querySelector('.bg').setAttribute('d', this._arcPath(-135, 135));
      let y0 = 0, v0 = 0;
      el.addEventListener('pointerdown', e => {
        this.dragging = true; y0 = e.clientY; v0 = this.value; el.setPointerCapture(e.pointerId);
      });
      el.addEventListener('pointermove', e => {
        if (!this.dragging) return;
        const range = this.max - this.min;
        const v = clamp(v0 + (y0 - e.clientY) / (e.shiftKey ? 600 : 160) * range, this.min, this.max);
        this.set(v); this.onChange(v);
      });
      const up = () => { this.dragging = false; };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
      el.addEventListener('dblclick', () => { this.set(this.def); this.onChange(this.def); });
      el.addEventListener('wheel', e => {
        e.preventDefault();
        const v = clamp(this.value - Math.sign(e.deltaY) * (this.max - this.min) / 40, this.min, this.max);
        this.set(v); this.onChange(v);
      }, { passive: false });
      this.set(this.def);
    }
    _ang(v) { return -135 + 270 * (v - this.min) / (this.max - this.min); }
    _arcPath(a0, a1) {
      const r = 18, c = 21;
      const p = a => [c + r * Math.sin(a * Math.PI / 180), c - r * Math.cos(a * Math.PI / 180)];
      const [x0, y0] = p(a0), [x1, y1] = p(a1);
      const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
      return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${large} ${a1 > a0 ? 1 : 0} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
    }
    set(v) {
      if (Math.abs(v - this.value) < 1e-4 && this._drawn) return;
      this._drawn = true;
      this.value = v;
      const a = this._ang(v), a0 = this._ang(this.def);
      this.dial.style.transform = `rotate(${a}deg)`;
      this.arc.setAttribute('d', Math.abs(a - a0) < 0.5 ? '' : this._arcPath(Math.min(a, a0), Math.max(a, a0)));
    }
  }

  class VSlider {
    constructor(el, opts) {
      this.el = el; this.min = opts.min; this.max = opts.max; this.value = opts.value;
      this.def = opts.def != null ? opts.def : opts.value;
      this.onChange = opts.onChange; this.dragging = false;
      this.handle = el.querySelector('.handle');
      const fromEvent = e => {
        const r = el.getBoundingClientRect();
        const f = 1 - clamp((e.clientY - r.top - 6) / (r.height - 12), 0, 1);
        return this.min + f * (this.max - this.min);
      };
      let grabOff = 0;
      el.addEventListener('pointerdown', e => {
        this.dragging = true; el.setPointerCapture(e.pointerId);
        if (e.target === this.handle) grabOff = fromEvent(e) - this.value; else grabOff = 0;
        const v = clamp(fromEvent(e) - grabOff, this.min, this.max); this.set(v); this.onChange(v);
      });
      el.addEventListener('pointermove', e => {
        if (!this.dragging) return;
        const v = clamp(fromEvent(e) - grabOff, this.min, this.max); this.set(v); this.onChange(v);
      });
      const up = () => { this.dragging = false; };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
      el.addEventListener('dblclick', () => { this.set(this.def); this.onChange(this.def); });
      new ResizeObserver(() => this.set(this.value, true)).observe(el);
      this.set(this.value, true);
    }
    set(v, force) {
      if (!force && Math.abs(v - this.value) < 1e-5) return;
      this.value = v;
      const f = (v - this.min) / (this.max - this.min);
      const h = this.el.clientHeight;
      this.handle.style.top = (6 + (1 - f) * (h - 12)) + 'px';
    }
  }

  class HSlider {
    constructor(el, opts) {
      this.el = el; this.min = opts.min; this.max = opts.max; this.value = opts.value; this.def = opts.value;
      this.onChange = opts.onChange; this.dragging = false;
      this.handle = el.querySelector('.handle');
      const fromEvent = e => {
        const r = el.getBoundingClientRect();
        const f = clamp((e.clientX - r.left - 6) / (r.width - 12), 0, 1);
        return this.min + f * (this.max - this.min);
      };
      el.addEventListener('pointerdown', e => {
        this.dragging = true; el.setPointerCapture(e.pointerId);
        const v = fromEvent(e); this.set(v); this.onChange(v);
      });
      el.addEventListener('pointermove', e => { if (this.dragging) { const v = fromEvent(e); this.set(v); this.onChange(v); } });
      const up = () => { this.dragging = false; };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
      el.addEventListener('dblclick', () => { this.set(this.def); this.onChange(this.def); });
      new ResizeObserver(() => this.set(this.value, true)).observe(el);
      this.set(this.value, true);
    }
    set(v, force) {
      if (!force && Math.abs(v - this.value) < 1e-5) return;
      this.value = v;
      const f = (v - this.min) / (this.max - this.min);
      this.handle.style.left = (6 + f * (this.el.clientWidth - 12)) + 'px';
    }
  }

  root.Widgets = { Knob, VSlider, HSlider };
})(window);
