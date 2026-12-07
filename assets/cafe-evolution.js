// Progressive visual enhancements; ordering and data remain with existing clients.
document.addEventListener('DOMContentLoaded', () => {
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  const pointer = matchMedia('(hover: hover) and (pointer: fine)');
  const surfaceCleanups = new WeakMap();
  function mountSurface(surface) {
    const controller = new AbortController();
    const options = {passive:true, signal:controller.signal};
    const current = [0, 0, 0, 0];
    const target = [0, 0, 0, 0];
    const velocity = [0, 0, 0, 0];
    let pointerY = 0;
    let scrollOffset = 0;
    let frame = 0;
    let previousTime = 0;
    const clamp = value => Math.max(-1, Math.min(1, value));
    const updateScroll = () => {
      if (!motion.matches) return;
      const box = surface.getBoundingClientRect();
      const centerOffset = (window.innerHeight / 2 - box.top - box.height / 2) / Math.max(window.innerHeight, 1);
      scrollOffset = clamp(centerOffset) * 5;
      target[1] = pointerY * 7 + scrollOffset;
      if (!frame) frame = requestAnimationFrame(render);
    };
    const render = time => {
      frame = 0;
      if (!motion.matches) return;
      const elapsed = Math.min((time - (previousTime || time - 16.67)) / 1000, .064);
      previousTime = time;
      const steps = Math.max(1, Math.ceil(elapsed / .016));
      const step = elapsed / steps;
      let moving = false;
      for (let iteration = 0; iteration < steps; iteration++) {
        current.forEach((value, index) => {
          velocity[index] += ((target[index] - value) * 120 - velocity[index] * 14) * step;
          current[index] = value + velocity[index] * step;
          if (Math.abs(target[index] - current[index]) < .015 && Math.abs(velocity[index]) < .015) {
            current[index] = target[index];
            velocity[index] = 0;
          } else moving = true;
        });
      }
      const [x, y, tiltX, tiltY] = current;
      surface.style.setProperty('--parallax-x', `${x}px`);
      surface.style.setProperty('--parallax-y', `${y}px`);
      surface.style.setProperty('--tilt-x', `${tiltX}deg`);
      surface.style.setProperty('--tilt-y', `${tiltY}deg`);
      if (moving) frame = requestAnimationFrame(render);
      else previousTime = 0;
    };
    surface.addEventListener('pointermove', event => {
      if (!motion.matches || !pointer.matches || event.pointerType === 'touch') return;
      const box = surface.getBoundingClientRect();
      const x = clamp((event.clientX - box.left) / box.width - .5);
      const y = clamp((event.clientY - box.top) / box.height - .5);
      pointerY = y;
      target[0] = x * 7;
      target[1] = y * 7 + scrollOffset;
      target[2] = -y * 3;
      target[3] = x * 3;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(render);
      surface.style.setProperty('--highlight-x', `${(x + .5) * 100}%`);
      surface.style.setProperty('--highlight-y', `${(y + .5) * 100}%`);
    }, options);
    surface.addEventListener('pointerleave', () => {
      pointerY = 0;
      target[0] = target[2] = target[3] = 0;
      updateScroll();
      ['--highlight-x','--highlight-y'].forEach(key => surface.style.removeProperty(key));
    }, options);
    surface.addEventListener('pointercancel', () => {
      pointerY = 0;
      target[0] = target[2] = target[3] = 0;
      updateScroll();
    }, options);
    window.addEventListener('scroll', updateScroll, options);
    motion.addEventListener('change', () => {
      if (motion.matches) {
        updateScroll();
        return;
      }
      cancelAnimationFrame(frame);
      frame = previousTime = 0;
      current.fill(0);
      target.fill(0);
      velocity.fill(0);
      ['--parallax-x','--parallax-y','--tilt-x','--tilt-y','--highlight-x','--highlight-y'].forEach(key => surface.style.removeProperty(key));
    }, options);
    updateScroll();
    surfaceCleanups.set(surface, () => {
      controller.abort();
      cancelAnimationFrame(frame);
    });
  }
  const observer = 'IntersectionObserver' in window ? new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    if (motion.matches) entry.target.classList.add('reveal-in');
    observer.unobserve(entry.target);
  }), {threshold:.08}) : null;
  function mount(element, index) {
    if (surfaceCleanups.has(element)) return;
    mountSurface(element);
    element.style.animationDelay = `${element.matches('.home-picks>a') ? index * 110 : index % 3 * 65}ms`;
    observer?.observe(element);
  }
  document.querySelectorAll('.home-picks>a,.cart-card').forEach(mount);
  const grid = document.querySelector('.products-grid');
  if (grid) {
    new MutationObserver(records => {
      for (const record of records) {
        record.removedNodes.forEach(element => {
          if (element.parentElement === grid || !surfaceCleanups.has(element)) return;
          observer?.unobserve(element);
          surfaceCleanups.get(element)();
          surfaceCleanups.delete(element);
        });
      }
      grid.querySelectorAll('.cart-card').forEach(mount);
    }).observe(grid, {childList:true});
  }
  // Existing filters own visibility; animate their newly visible results.
  document.querySelectorAll('.filter-chip, #resetMenu').forEach(control => control.addEventListener('click', () => {
    if (!motion.matches) return;
    document.querySelectorAll('.cart-card').forEach(card => {
      card.classList.remove('reveal-in');
      requestAnimationFrame(() => { if (card.style.display !== 'none') card.classList.add('reveal-in'); });
    });
  }));
});
