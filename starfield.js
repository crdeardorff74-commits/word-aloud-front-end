/**
 * Starfield: the moving star background of the Official Intelligence site
 * (its js/starfield.js, which came from TANTЯO). 400 stars drifting away from
 * the viewer out to depth 1000, projected with k = 128 / z, shrinking and
 * fading as they go, with a short trail while they're still close.
 *
 * Drawn on a fixed full-window canvas behind the page (#starfield in
 * styles.css). The canvas is see-through; the page's background behind it
 * is the site's black (--space in styles.css). With prefers-reduced-motion the field is
 * drawn once and stays still. requestAnimationFrame pauses in hidden tabs.
 */
(() => {
    const NUM_STARS = 400;
    const MAX_DEPTH = 1000;
    const SPEED = 1;

    const canvas = document.createElement('canvas');
    if (!canvas.getContext) return;
    canvas.id = 'starfield';
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = 0, h = 0, cx = 0, cy = 0;
    const stars = [];

    function createStar(z) {
        return { x: (Math.random() - 0.5) * 2000, y: (Math.random() - 0.5) * 2000, z };
    }
    for (let i = 0; i < NUM_STARS; i++) stars.push(createStar(Math.random() * MAX_DEPTH));

    function resize() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        w = window.innerWidth;
        h = window.innerHeight;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        cx = w / 2;
        cy = h / 2;
    }

    function draw(move) {
        ctx.clearRect(0, 0, w, h);
        for (const s of stars) {
            if (move) {
                s.z += SPEED;
                if (s.z >= MAX_DEPTH) { Object.assign(s, createStar(1)); }
            }
            const k = 128 / s.z;
            const px = s.x * k + cx;
            const py = s.y * k + cy;
            if (px < 0 || px > w || py < 0 || py > h) continue;
            const depth = 1 - s.z / MAX_DEPTH;
            const size = depth * 2;
            ctx.fillStyle = 'rgba(255,255,255,' + depth + ')';
            ctx.beginPath();
            ctx.arc(px, py, size, 0, Math.PI * 2);
            ctx.fill();
            // Not for z just above 0, where z - 2 flips sign and the line
            // shoots across the screen
            if (s.z < 300 && s.z > SPEED * 2) {
                const k2 = 128 / (s.z - SPEED * 2);
                ctx.strokeStyle = 'rgba(255,255,255,' + depth * 0.5 + ')';
                ctx.lineWidth = size / 2;
                ctx.beginPath();
                ctx.moveTo(px, py);
                ctx.lineTo(s.x * k2 + cx, s.y * k2 + cy);
                ctx.stroke();
            }
        }
    }

    const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');

    function frame() {
        if (still && still.matches) { draw(false); return; }
        draw(true);
        requestAnimationFrame(frame);
    }

    function start() {
        document.body.prepend(canvas);
        resize();
        frame();
        window.addEventListener('resize', () => { resize(); if (still && still.matches) draw(false); });
        if (still && still.addEventListener) {
            still.addEventListener('change', () => { if (!still.matches) frame(); });
        }
    }

    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start);
})();
