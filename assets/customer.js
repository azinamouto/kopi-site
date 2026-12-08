// Hold Ctrl and press A, S, D together to open the staff sign-in page.
(() => {
  const held = new Set();
  const reset = () => held.clear();

  document.addEventListener('keydown', event => {
    if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
      reset();
      return;
    }
    if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;

    const key = event.key.toLowerCase();
    if (!['a', 's', 'd'].includes(key)) return;
    if (key === 's' && held.has('a')) event.preventDefault();
    if (key === 'd' && held.has('a') && held.has('s')) {
      event.preventDefault();
      window.location.assign('/kkeopisecretportal');
      reset();
      return;
    }
    held.add(key);
  }, true);

  document.addEventListener('keyup', event => {
    if (event.key === 'Control') reset();
    else held.delete(event.key.toLowerCase());
  }, true);
  window.addEventListener('blur', reset);
})();

// Keyboard-friendly dialogs, with focus restored to the control that opened them.
document.addEventListener('DOMContentLoaded', () => {
  const dialogs = [...document.querySelectorAll('.checkout-modal, .customizer-modal')];
  const focusHistory = new WeakMap();
  const focusable = dialog => [...dialog.querySelectorAll('button, a[href], input, textarea, select, [tabindex="0"]')].filter(el => !el.disabled && el.getClientRects().length);
  dialogs.forEach(dialog => {
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const title = dialog.querySelector('h2');
    if (title) { title.id ||= `${dialog.id}-title`; dialog.setAttribute('aria-labelledby', title.id); }
    let wasOpen = dialog.classList.contains('open');
    new MutationObserver(() => {
      const open = dialog.classList.contains('open');
      if (open === wasOpen) return;
      wasOpen = open;
      if (open) {
        focusHistory.set(dialog, document.activeElement);
        (focusable(dialog)[0] || dialog).focus();
        // Retry after visibility transitions, without stealing focus from the user.
        setTimeout(() => {
          if (dialog.classList.contains('open') && !dialog.contains(document.activeElement)
              && (document.activeElement === document.body || document.activeElement === focusHistory.get(dialog))) {
            (focusable(dialog)[0] || dialog).focus();
          }
        }, 420);
      } else {
        const previous = focusHistory.get(dialog);
        if (previous?.isConnected) previous.focus();
      }
      document.body.style.overflow = dialogs.some(d => d.classList.contains('open')) ? 'hidden' : '';
    }).observe(dialog, {attributes:true, attributeFilter:['class']});
    dialog.addEventListener('keydown', event => {
      if (event.key !== 'Tab') return;
      const elements = focusable(dialog), first = elements[0], last = elements.at(-1);
      if (!first) return;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
  });
  document.querySelectorAll('.chip').forEach(chip => {
    chip.setAttribute('aria-pressed', String(chip.classList.contains('active')));
    chip.addEventListener('click', () => chip.parentElement.querySelectorAll('.chip').forEach(item => item.setAttribute('aria-pressed', String(item.classList.contains('active')))));
  });
  document.querySelectorAll('.heart').forEach(heart => {
    heart.setAttribute('aria-pressed', String(heart.classList.contains('active')));
    heart.addEventListener('click', () => heart.setAttribute('aria-pressed', String(heart.classList.contains('active'))));
  });
});

// Fixed tide follows the viewport, then docks seamlessly in the footer slot.
document.addEventListener('DOMContentLoaded', () => {
  const tide = document.querySelector('.coffee-footer .coffee-tide');
  if (!tide) return;
  const footer = tide.closest('.coffee-footer');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const waveCurrent = [0, 0, 0];
  const waveTarget = [0, 0, 0];
  const waveVelocity = [0, 0, 0];
  let frame = 0;
  let previousTime = 0;
  const clamp = value => Math.max(0, Math.min(1, value));
  function render(time) {
    frame = 0;
    footer.classList.toggle('has-scroll-tide', !motion.matches);
    const height = tide.offsetHeight;
    const top = footer.getBoundingClientRect().top;
    const dockStart = top + window.scrollY + height - window.innerHeight;
    const progress = motion.matches ? 1 : clamp(window.scrollY / Math.max(1, dockStart));
    // Reach full size and opacity at docking, before the dark footer appears.
    tide.style.setProperty('--tide-opacity', String(0.25 + 0.85 * progress - 0.1 * progress * progress));
    tide.style.setProperty('--tide-scale', String(0.45 + 0.65 * progress - 0.1 * progress * progress));
    tide.style.setProperty('--tide-dock', Math.min(0, top - (window.innerHeight - height)) + 'px');
    tide.style.setProperty('--tide-back', (12 * (1 - progress)) + 'px');
    tide.style.setProperty('--tide-mid', (7 * (1 - progress)) + 'px');
    tide.style.setProperty('--tide-front', (3 * (1 - progress)) + 'px');
    if (motion.matches) {
      waveTarget.fill(0);
      waveCurrent.fill(0);
      waveVelocity.fill(0);
      previousTime = 0;
    } else {
      waveTarget[0] = -18 * progress;
      waveTarget[1] = -45 * progress;
      waveTarget[2] = -90 * progress;
      const elapsed = Math.min((time - (previousTime || time - 16.67)) / 1000, .064);
      previousTime = time;
      const steps = Math.max(1, Math.ceil(elapsed / .016));
      const step = elapsed / steps;
      let moving = false;
      for (let iteration = 0; iteration < steps; iteration++) {
        waveCurrent.forEach((value, index) => {
          waveVelocity[index] += ((waveTarget[index] - value) * 120 - waveVelocity[index] * 14) * step;
          waveCurrent[index] = value + waveVelocity[index] * step;
          if (Math.abs(waveTarget[index] - waveCurrent[index]) < .015 && Math.abs(waveVelocity[index]) < .015) {
            waveCurrent[index] = waveTarget[index];
            waveVelocity[index] = 0;
          } else moving = true;
        });
      }
      if (moving) frame = requestAnimationFrame(render);
      else previousTime = 0;
    }
    tide.style.setProperty('--tide-shift-back', `${waveCurrent[0]}px`);
    tide.style.setProperty('--tide-shift-mid', `${waveCurrent[1]}px`);
    tide.style.setProperty('--tide-shift-front', `${waveCurrent[2]}px`);
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  window.addEventListener('scroll', schedule, { passive:true });
  window.addEventListener('resize', schedule, { passive:true });
  motion.addEventListener('change', schedule);
  if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(document.body);
  schedule();
});

// A soft liquid follower keeps the native pointer precise and usable.
document.addEventListener('DOMContentLoaded', () => {
  const enabled = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  const cursor = document.createElement('div');
  cursor.className = 'coffee-cursor';
  cursor.setAttribute('aria-hidden', 'true');
  document.body.append(cursor);
  let x = 0, y = 0, targetX = 0, targetY = 0;
  let scale = 1, targetScale = 1, frame = 0, previousTime = 0;
  let visible = false;

  function hide() {
    visible = false;
    cursor.classList.remove('is-visible');
    cancelAnimationFrame(frame);
    frame = 0;
    previousTime = 0;
  }

  function render(time) {
    frame = 0;
    if (!visible || !enabled.matches) return;
    const elapsed = previousTime ? Math.min(time - previousTime, 64) : 16;
    previousTime = time;
    const ease = 1 - Math.exp(-elapsed / 65);
    x += (targetX - x) * ease;
    y += (targetY - y) * ease;
    scale += (targetScale - scale) * ease;
    const dx = targetX - x, dy = targetY - y;
    const distance = Math.hypot(dx, dy);
    const stretch = Math.min(distance / 180, 0.45);
    const angle = Math.atan2(dy, dx);
    cursor.style.transform = `translate3d(${x}px,${y}px,0) rotate(${angle}rad) scale(${scale * (1 + stretch)},${scale / (1 + stretch)})`;
    if (distance > 0.1 || Math.abs(targetScale - scale) > 0.01) frame = requestAnimationFrame(render);
    else previousTime = 0;
  }

  document.addEventListener('pointermove', event => {
    if (!enabled.matches || event.pointerType !== 'mouse') { hide(); return; }
    targetX = event.clientX;
    targetY = event.clientY;
    targetScale = event.target.closest('a, button, summary, input, select, textarea, [role="button"]') ? 1.65 : 1;
    if (!visible) {
      x = targetX; y = targetY;
      visible = true;
      cursor.classList.add('is-visible');
    }
    if (!frame) frame = requestAnimationFrame(render);
  }, { passive:true });
  document.documentElement.addEventListener('pointerleave', hide);
  window.addEventListener('blur', hide);
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
  enabled.addEventListener('change', hide);
});
