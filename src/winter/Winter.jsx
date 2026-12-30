import { useEffect, useRef } from 'react';

// Keep the local preview independent of the seasonal production switch.
export const winter = import.meta.env.MODE === 'winter' || import.meta.env.VITE_WINTER_THEME === 'true';
if (winter) import('./winter.css');

// Exclude seasonal components when the theme is disabled.
export const WinterCrest = winter ? Crest : null;
export const WinterTitle = winter ? Title : null;
export const Steam = winter ? Vapour : null;
export const Snowfall = winter ? SnowCanvas : null;

function Crest() {
  return <span className="winter-crest" aria-hidden="true"><span className="winter-crystal" /></span>;
}

function Title() {
  return (
    <span className="winter-title" aria-hidden="true">
      <WinterCrest />
      <span className="winter-word">Y<span className="snow-letter round">O</span>U<span className="snow-letter">R</span></span>{' '}
      <span className="winter-word"><span className="snow-letter">D</span>AI<span className="snow-letter narrow">L</span>Y</span>{' '}
      <span className="winter-word"><span className="snow-letter">P</span>AUS<span className="snow-letter edge">E</span></span>
    </span>
  );
}

function Vapour() {
  return (
    <svg className="winter-steam" viewBox="0 0 120 150" fill="none" aria-hidden="true">
      <path d="M62 149 C67 119 11 103 41 65 S32 27 51 1 Q48 23 57 39 C79 82 19 80 68 127Z" />
      <path d="M80 150 C110 104 53 98 83 59 Q103 34 85 4 C120 41 80 56 92 87 Q111 121 80 150Z" />
      <path d="M31 145 C60 105 0 86 29 47 C20 92 75 92 31 145Z" />
    </svg>
  );
}

// Bake the soft edges once instead of applying blur to the full viewport.
function snowSprite(soft, onIvory) {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 48;
  const ctx = sprite.getContext('2d');
  const ivoryFlake = onIvory && !soft;
  if (ivoryFlake) {
    // A soft offset shadow keeps white flakes visible without drawing a ring.
    const shadow = ctx.createRadialGradient(24, 28, 0, 24, 28, 20);
    shadow.addColorStop(0, '#681f2d85');
    shadow.addColorStop(1, '#681f2d00');
    ctx.fillStyle = shadow;
    ctx.fillRect(0, 0, 48, 48);
  }
  const gradient = ivoryFlake
    ? ctx.createRadialGradient(23, 19, 0, 23, 19, 19)
    : ctx.createRadialGradient(24, 24, 0, 24, 24, 24);
  gradient.addColorStop(0, '#fffdf9');
  gradient.addColorStop(soft ? .25 : .65, soft ? '#fffdf9b0' : '#fffdf9f0');
  gradient.addColorStop(1, '#fffdf900');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 48, 48);
  return sprite;
}

const layers = [
  { size: 1.9, speed: 19, sway: 8, alpha: .55 },
  { size: 4, speed: 36, sway: 17, alpha: .91 },
  { size: 13, speed: 63, sway: 26, alpha: .55 },
];

function menuFlake(width, height, sprites) {
  const depth = Math.random();
  const near = depth > .92;
  return {
    x: Math.random() * (width + 48),
    y: Math.random() * (height + 48),
    phase: Math.random() * Math.PI * 2,
    frequency: .45 + Math.random() * .65,
    sway: 5 + depth * 12,
    speed: (17 + depth * 35) * (.85 + Math.random() * .3),
    size: near ? 10 + Math.random() * 11 : 3.6 + depth * 5.9,
    sprite: sprites[near ? 1 : 0],
    alpha: near ? .44 : .6 + depth * .34,
  };
}

function drawMenuSnow(ctx, flakes, width, height, time) {
  // A shared slow wind and individual oscillations keep nearby flakes from moving in lockstep.
  const wind = Math.sin(time * .27) + .36 * Math.sin(time * .63);
  for (const f of flakes) {
    const angle = f.phase + time * f.frequency;
    const drift = f.sway * (wind + .68 * Math.sin(angle)) + time * f.speed * .09;
    const fall = f.speed * time + 2.4 * Math.sin(angle * 1.4);
    const x = (f.x + drift + width + 48) % (width + 48) - 24;
    const y = (f.y + fall + height + 48) % (height + 48) - 24;
    ctx.globalAlpha = f.alpha * (.93 + .07 * Math.cos(angle));
    ctx.drawImage(f.sprite, x, y, f.size, f.size);
  }
}

function SnowCanvas({ scene }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const menu = scene === 'menu';
    const sprites = [snowSprite(false, menu), snowSprite(true, menu)];
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = 0, height = 0, flakes = [];
    let frame = 0, previous = 0, time = 0;

    function draw() {
      ctx.clearRect(0, 0, width, height);
      if (menu) return drawMenuSnow(ctx, flakes, width, height, time);
      const breeze = Math.sin(time * .48);
      for (const flake of flakes) {
        const { layer, x, y, phase, speed, size, alpha } = flake;
        const py = (y + time * speed) % (height + 32) - 16;
        const drift = Math.sin(time * .78 + phase) + breeze + py / height;
        const px = (x + layer.sway * drift + width + 32) % (width + 32) - 16;
        ctx.globalAlpha = alpha * (.85 + .15 * Math.sin(phase + time));
        ctx.drawImage(flake.sprite, px, py, size, size);
      }
    }

    function resize() {
      if (width === canvas.clientWidth && height === canvas.clientHeight) return;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * scale;
      canvas.height = height * scale;
      ctx.scale(scale, scale);
      const density = menu ? 1550 : 1320;
      const count = Math.min(menu ? 670 : 490, Math.ceil(width * height / density));
      flakes = Array.from({ length: count }, (_, index) => {
        if (menu) return menuFlake(width, height, sprites);
        const layer = layers[index % 13 === 0 ? 2 : index % 3 === 0 ? 1 : 0];
        const baseSize = layer.size * (.55 + Math.random() * .85);
        return {
          layer, x: Math.random() * (width + 32), y: Math.random() * (height + 32),
          phase: Math.random() * Math.PI * 2, speed: layer.speed * (.7 + Math.random() * .6),
          sprite: sprites[baseSize > 5 ? 1 : 0],
          size: baseSize,
          alpha: layer.alpha * (.6 + Math.random() * .4),
        };
      });
      draw();
    }

    function tick(now) {
      const elapsed = now - previous;
      if (menu || elapsed >= 1000 / 32) {
        time += Math.min(elapsed, menu ? 40 : 80) / 1000;
        previous = now;
        draw();
      }
      frame = requestAnimationFrame(tick);
    }
    function update() {
      cancelAnimationFrame(frame);
      if (!document.hidden && !reduced.matches) {
        previous = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }
    const dimensions = new ResizeObserver(resize);
    resize();
    dimensions.observe(canvas);
    update();
    document.addEventListener('visibilitychange', update);
    reduced.addEventListener('change', update);
    return () => {
      cancelAnimationFrame(frame);
      dimensions.disconnect();
      document.removeEventListener('visibilitychange', update);
      reduced.removeEventListener('change', update);
    };
  }, [scene]);

  return <canvas ref={canvasRef} className={`snowfall snowfall-${scene}`} aria-hidden="true" />;
}
