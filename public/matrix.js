const UNLIT = '#101116';

/** A grid of LEDs on a canvas. Draw into it freely; show() repaints only the LEDs that changed. */
export class Matrix {
  constructor(canvas, columns, rows) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { alpha: false });
    this.columns = columns;
    this.rows = rows;
    this.next = new Array(columns * rows).fill(UNLIT);
    this.shown = new Array(columns * rows).fill(null);
  }

  /** Fits the grid in a box of CSS pixels, using whole device pixels per LED so every dot is identical. */
  resize(width, height) {
    const ratio = window.devicePixelRatio || 1;
    this.pitch = Math.max(1, Math.floor(Math.min((width * ratio) / this.columns, (height * ratio) / this.rows)));
    this.canvas.width = this.columns * this.pitch;
    this.canvas.height = this.rows * this.pitch;
    this.canvas.style.width = `${this.canvas.width / ratio}px`;
    this.canvas.style.height = `${this.canvas.height / ratio}px`;
    this.shown.fill(null);
    this.show();
  }

  clear() {
    this.next.fill(UNLIT);
  }

  set(x, y, color) {
    if (x >= 0 && x < this.columns && y >= 0 && y < this.rows) this.next[y * this.columns + x] = color;
  }

  show() {
    const { context, pitch } = this;
    for (let i = 0; i < this.next.length; i++) {
      const color = this.next[i];
      if (color === this.shown[i]) continue;
      this.shown[i] = color;
      const x = (i % this.columns) * pitch;
      const y = Math.floor(i / this.columns) * pitch;
      context.fillStyle = '#000';
      context.fillRect(x, y, pitch, pitch);
      context.fillStyle = color;
      if (pitch < 4) {
        context.fillRect(x, y, Math.max(1, pitch - 1), Math.max(1, pitch - 1));
      } else {
        context.beginPath();
        context.arc(x + pitch / 2, y + pitch / 2, pitch * (color === UNLIT ? 0.3 : 0.42), 0, Math.PI * 2);
        context.fill();
      }
    }
  }
}
