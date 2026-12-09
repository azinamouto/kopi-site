document.addEventListener('DOMContentLoaded', () => {
  const main = document.querySelector('.kkeopi-home .home-main');
  const hero = main && main.querySelector('.hero');
  const menu = main && main.querySelector('.home-picks');
  if (!main || !hero || !menu) return;

  if (!window.gsap || !window.ScrollTrigger) {
    console.warn('Coffee parallax is unavailable because GSAP or ScrollTrigger did not load.');
    return;
  }

  const gsap = window.gsap;
  const ScrollTrigger = window.ScrollTrigger;
  gsap.registerPlugin(ScrollTrigger);

  const media = gsap.matchMedia();
  media.add({
    desktop: '(min-width: 701px) and (prefers-reduced-motion: no-preference)',
    mobile: '(max-width: 700px) and (prefers-reduced-motion: no-preference)'
  }, context => {
    const desktop = context.conditions.desktop;
    const stage = hero.querySelector('.coffee-steam-stage');
    const steamCanvas = stage && stage.querySelector('.coffee-steam-canvas');
    const steamContext = steamCanvas && steamCanvas.getContext('2d', { alpha: true, desynchronized: true });
    const cup = hero.querySelector('.cup-float');
    const heroArt = hero.querySelector('.hero-art');
    const heroCup = hero.querySelector('.hero-cup');
    const heroCopy = hero.querySelector('.hero-copy');
    const cupDepth = hero.querySelector('.cup-depth');
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const lines = gsap.utils.toArray(hero.querySelectorAll('.hero-line-mask > span:not(.hero-em-mask), .hero-em-mask > span'));
    const underline = hero.querySelector('.kkeopi-underline path');
    const menuHeading = menu.querySelector('#menu-heading');
    const counterLayers = main.querySelectorAll('.counter-wash, .home-picks, .coffee-footer');
    const menuCards = gsap.utils.toArray(menu.querySelectorAll('.home-pick-card'));
    const cardContents = gsap.utils.toArray(menu.querySelectorAll('.pick-content'));
    const skipMenu = document.querySelector('.skip-menu');
    const cleanupListeners = [];
    let scene;
    let skipRequested = false;
    let heroCopyHidden = false;
    let menuHidden = desktop;
    let mainVisible = true;
    let steamProgress = 0;
    let steamImage;
    let steamPixels;
    let steamSize = { width: 0, height: 0 };

    if (desktop && !steamContext) {
      console.error('Coffee steam canvas is unavailable; the scroll story will continue without atmospheric rendering.');
    }

    document.body.classList.add('coffee-gsap-ready');
    if (desktop) {
      document.body.classList.add('coffee-story-ready');
      menu.inert = true;
      menu.setAttribute('aria-hidden', 'true');
      gsap.set(counterLayers, { y: '100vh' });
      gsap.set(menuHeading, { autoAlpha: 0, y: 24 });
      gsap.set(cardContents, { autoAlpha: 0, y: 30 });
    }

    const underlineLength = underline.getTotalLength();
    gsap.set(underline, {
      strokeDasharray: underlineLength,
      strokeDashoffset: underlineLength
    });

    const entrance = gsap.timeline({ defaults: { ease: 'power3.out' } });
    entrance.fromTo(lines, { yPercent: 115 }, {
      yPercent: 0,
      duration: 0.68,
      stagger: 0.1
    });
    entrance.fromTo(underline, { strokeDashoffset: underlineLength }, {
      strokeDashoffset: 0,
      duration: 0.55,
      ease: 'power1.inOut'
    }, '-=0.2');
    entrance.fromTo(cup, { y: -46, scaleX: 0.97, scaleY: 0.92 }, {
      y: 0,
      scaleX: 1.015,
      scaleY: 1.04,
      duration: 0.48,
      ease: 'power2.out'
    }, '-=0.2');
    entrance.to(cup, { y: -4, scaleX: 0.995, scaleY: 0.99, duration: 0.11, ease: 'power1.out' });
    entrance.to(cup, { y: 0, scaleX: 1, scaleY: 1, duration: 0.14, ease: 'power1.in' });

    const clamp01 = value => Math.max(0, Math.min(1, value));
    const smooth01 = value => {
      const progress = clamp01(value);
      return progress * progress * (3 - 2 * progress);
    };

    const noiseSize = 64;
    const noiseField = new Float32Array(noiseSize * noiseSize);
    let seed = 72491;
    for (let index = 0; index < noiseField.length; index += 1) {
      seed = (seed * 16807) % 2147483647;
      noiseField[index] = seed / 2147483647;
    }

    const sampleNoise = (x, y) => {
      const floorX = Math.floor(x);
      const floorY = Math.floor(y);
      const fractionX = x - floorX;
      const fractionY = y - floorY;
      const smoothX = fractionX * fractionX * (3 - 2 * fractionX);
      const smoothY = fractionY * fractionY * (3 - 2 * fractionY);
      const x0 = floorX & (noiseSize - 1);
      const y0 = floorY & (noiseSize - 1);
      const x1 = (x0 + 1) & (noiseSize - 1);
      const y1 = (y0 + 1) & (noiseSize - 1);
      const top = noiseField[y0 * noiseSize + x0] * (1 - smoothX) +
        noiseField[y0 * noiseSize + x1] * smoothX;
      const bottom = noiseField[y1 * noiseSize + x0] * (1 - smoothX) +
        noiseField[y1 * noiseSize + x1] * smoothX;
      return top * (1 - smoothY) + bottom * smoothY;
    };

    const resizeSteamCanvas = () => {
      if (!desktop || !steamCanvas || !steamContext) return;
      const bounds = stage.getBoundingClientRect();
      const lowPower = (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) ||
        (navigator.deviceMemory && navigator.deviceMemory <= 4);
      const renderScale = lowPower ? 0.24 : 0.38;
      const width = Math.max(120, Math.min(360, Math.round(bounds.width * renderScale)));
      const height = Math.max(80, Math.min(220, Math.round(width * bounds.height / Math.max(bounds.width, 1))));
      steamCanvas.width = width;
      steamCanvas.height = height;
      steamSize = { width, height };
      steamImage = steamContext.createImageData(width, height);
      steamPixels = steamImage.data;
      drawSteam(steamProgress);
    };

    const mixColor = (from, to, amount) => from.map((value, index) =>
      Math.round(value + (to[index] - value) * amount)
    );
    const cream = [255, 244, 232];
    const caramel = [190, 125, 82];
    const espresso = [58, 36, 30];

    const drawSteam = progress => {
      if (!steamContext || !steamImage || !steamPixels || !steamSize.width || !mainVisible || document.hidden) return;
      if (progress < 0.22) {
        steamContext.clearRect(0, 0, steamSize.width, steamSize.height);
        stage.style.setProperty('--steam-opacity', '0');
        return;
      }

      const { width, height } = steamSize;
      const spread = smooth01((progress - 0.28) / 0.52);
      const atmosphere = smooth01((progress - 0.2) / 0.42);
      const fade = 1 - smooth01((progress - 0.84) / 0.12);
      const creamToCaramel = smooth01((progress - 0.24) / 0.28);
      const caramelToEspresso = smooth01((progress - 0.34) / 0.3);
      const warmColor = mixColor(cream, caramel, creamToCaramel);
      const baseColor = mixColor(warmColor, espresso, caramelToEspresso);
      const flow = (progress - 0.22) * 5.5;

      for (let y = 0; y < height; y += 1) {
        const v = y / height;
        const riseMask = smooth01((v - (0.76 - spread * 0.88)) / 0.11) *
          smooth01((1.02 - v) / 0.12);
        for (let x = 0; x < width; x += 1) {
          const u = x / width;
          const broadNoise = sampleNoise(u * 4.2 + flow * 0.13, v * 3.2 - flow * 0.28);
          const middleNoise = sampleNoise(u * 11 + flow * 0.42, v * 8 - flow * 0.76);
          const fineNoise = sampleNoise(u * 23 - flow * 0.7, v * 17 - flow * 1.1);
          const turbulence = broadNoise * 0.38 + middleNoise * 0.4 + fineNoise * 0.22;
          const curl = Math.sin(v * 7.5 + flow * 1.7 + (broadNoise - 0.5) * 5) +
            Math.sin(v * 15 - flow * 0.85 + fineNoise * 4) * 0.38;
          const center = 0.61 + curl * (0.012 + spread * 0.09) +
            (middleNoise - 0.5) * (0.035 + spread * 0.14);
          const plumeWidth = 0.025 + spread * (0.105 + v * 0.14);
          const distance = Math.abs(u - center) / (plumeWidth * (0.66 + turbulence * 0.78));
          const plume = smooth01((1.1 - distance + (turbulence - 0.5) * 0.8) * 1.4) * riseMask;
          const wisps = smooth01((turbulence - 0.5) / 0.3);
          const ambient = smooth01((broadNoise * 0.65 + middleNoise * 0.35 - 0.42) / 0.3);
          const density = Math.min(0.88, atmosphere * (
            0.12 + ambient * (0.44 + progress * 0.18) +
            plume * (0.42 + wisps * 0.38) + wisps * 0.12
          ));
          const highlight = (turbulence - 0.5) * 48 + plume * 18;
          const offset = (y * width + x) * 4;
          steamPixels[offset] = Math.max(0, Math.min(255, baseColor[0] + highlight));
          steamPixels[offset + 1] = Math.max(0, Math.min(255, baseColor[1] + highlight * 0.78));
          steamPixels[offset + 2] = Math.max(0, Math.min(255, baseColor[2] + highlight * 0.55));
          steamPixels[offset + 3] = Math.round(density * 255);
        }
      }

      steamContext.putImageData(steamImage, 0, 0);
      stage.style.setProperty('--steam-opacity', String(fade));
    };

    const syncAccessibility = progress => {
      if (!desktop) return;
      const hideHeroCopy = progress >= 0.31;
      const hideMenu = progress < 0.83;

      if (hideHeroCopy !== heroCopyHidden) {
        if (hideHeroCopy && heroCopy.contains(document.activeElement) && skipMenu) {
          skipMenu.focus({ preventScroll: true });
        }
        heroCopy.inert = hideHeroCopy;
        if (hideHeroCopy) heroCopy.setAttribute('aria-hidden', 'true');
        else heroCopy.removeAttribute('aria-hidden');
        heroCopyHidden = hideHeroCopy;
      }

      if (hideMenu !== menuHidden) {
        if (hideMenu && menu.contains(document.activeElement) && skipMenu) {
          skipMenu.focus({ preventScroll: true });
        }
        menu.inert = hideMenu;
        if (hideMenu) menu.setAttribute('aria-hidden', 'true');
        else menu.removeAttribute('aria-hidden');
        menuHidden = hideMenu;
      }

      if (skipRequested && !hideMenu) {
        skipRequested = false;
        menuHeading.focus({ preventScroll: true });
      }
    };

    if (desktop) resizeSteamCanvas();

    const resizeObserver = desktop && 'ResizeObserver' in window
      ? new ResizeObserver(resizeSteamCanvas)
      : null;
    if (resizeObserver) resizeObserver.observe(stage);
    else if (desktop) window.addEventListener('resize', resizeSteamCanvas);

    const handleVisibilityChange = () => {
      if (!document.hidden) drawSteam(steamProgress);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const sceneDistance = () => Math.round(window.innerHeight * 2.15);
    scene = gsap.timeline({
      onUpdate: () => {
        steamProgress = scene.progress();
        syncAccessibility(steamProgress);
        drawSteam(steamProgress);
      },
      scrollTrigger: {
        trigger: desktop ? main : hero,
        start: 'top top',
        end: () => `+=${desktop ? sceneDistance() : Math.round(window.innerHeight * 0.72)}`,
        pin: desktop,
        scrub: desktop ? 1 : 0.55,
        anticipatePin: desktop ? 1 : 0,
        invalidateOnRefresh: true,
        onToggle: self => document.body.classList.toggle('coffee-scene-pinned', desktop && self.isActive),
        onRefresh: () => {
          steamProgress = scene.progress();
          syncAccessibility(steamProgress);
          drawSteam(steamProgress);
        }
      }
    });

    if (desktop) {
      scene.to(hero.querySelector('.scene-halo'), { y: -28, scale: 1.08, duration: 0.28, ease: 'none' }, 0);
      scene.to(hero.querySelector('.scene-orbit'), { rotation: 18, scale: 1.12, duration: 0.28, ease: 'none' }, 0);
      scene.to(hero.querySelectorAll('.coffee-bean'), {
        y: index => index % 2 ? -48 : 36,
        rotation: index => index % 2 ? 22 : -18,
        duration: 0.28,
        ease: 'none'
      }, 0);
      scene.to(heroCopy, { y: -34, autoAlpha: 0, duration: 0.2, ease: 'power1.in' }, 0.05);
      scene.to(heroArt, {
        x: () => {
          const artRect = heroArt.getBoundingClientRect();
          return window.innerWidth / 2 - (artRect.left + artRect.width / 2) +
            Number(gsap.getProperty(heroArt, 'x'));
        },
        scale: 1.05,
        duration: 0.3,
        ease: 'power2.inOut'
      }, 0.06);
      scene.to(cup, {
        y: () => -window.innerHeight * 0.32,
        rotationZ: 9,
        rotationX: 4,
        scale: 0.86,
        autoAlpha: 0,
        duration: 0.55,
        ease: 'none'
      }, 0.13);
      scene.to(heroArt, { autoAlpha: 0, scale: 1.08, duration: 0.3, ease: 'power1.inOut' }, 0.32);

      scene.fromTo(counterLayers, { y: '100vh' }, { y: '0vh', duration: 0.22, ease: 'power2.inOut', immediateRender: false }, 0.72);
      scene.fromTo(menuCards, { '--card-reveal-y': '54px', autoAlpha: 0 }, {
        '--card-reveal-y': '0px',
        autoAlpha: 1,
        duration: 0.16,
        stagger: 0.018,
        ease: 'power3.out'
      }, 0.79);
      scene.fromTo(menu.querySelectorAll('.pick-drink'), { scale: 1.1 }, {
        scale: 1,
        duration: 0.18,
        stagger: 0.015,
        ease: 'power2.out'
      }, 0.79);
      scene.to(menuHeading, { autoAlpha: 1, y: 0, duration: 0.09, ease: 'power2.out' }, 0.78);
      scene.to(cardContents, {
        autoAlpha: 1,
        y: 0,
        duration: 0.1,
        stagger: 0.01,
        ease: 'power2.out'
      }, 0.81);
      scene.to({}, { duration: 0.06 }, 0.94);
    } else {
      scene.to(heroArt, { y: -24, autoAlpha: 0.88, ease: 'none', duration: 1 }, 0);
      scene.to(hero.querySelector('.scene-halo'), { y: 16, scale: 1.04, ease: 'none', duration: 1 }, 0);
      scene.to({}, { duration: 0.24 }, 0.76);
    }

    if (desktop) {
      menuCards.forEach(card => {
        const tiltState = { x: 0, y: 0, glowX: 50, glowY: 50 };
        const renderTilt = () => {
          card.style.setProperty('--coffee-tilt-x', `${tiltState.x}deg`);
          card.style.setProperty('--coffee-tilt-y', `${tiltState.y}deg`);
          card.style.setProperty('--coffee-glow-x', `${tiltState.glowX}%`);
          card.style.setProperty('--coffee-glow-y', `${tiltState.glowY}%`);
          card.style.setProperty('--drink-x', `${tiltState.y * -1.1}px`);
          card.style.setProperty('--drink-y', `${tiltState.x * 1.1}px`);
        };
        const tiltToX = gsap.quickTo(tiltState, 'x', { duration: 0.4, ease: 'power3.out', onUpdate: renderTilt });
        const tiltToY = gsap.quickTo(tiltState, 'y', { duration: 0.4, ease: 'power3.out', onUpdate: renderTilt });
        const glowToX = gsap.quickTo(tiltState, 'glowX', { duration: 0.6, ease: 'power3.out', onUpdate: renderTilt });
        const glowToY = gsap.quickTo(tiltState, 'glowY', { duration: 0.6, ease: 'power3.out', onUpdate: renderTilt });
        const pointerMove = event => {
          if (!finePointer.matches || event.pointerType === 'touch') return;
          const bounds = card.getBoundingClientRect();
          const x = (event.clientX - bounds.left) / bounds.width;
          const y = (event.clientY - bounds.top) / bounds.height;
          const tiltX = Math.max(-1, Math.min(1, (0.5 - y) * 2)) * 6;
          const tiltY = Math.max(-1, Math.min(1, (x - 0.5) * 2)) * 6;
          const magnitude = Math.hypot(tiltX, tiltY);
          const tilt = magnitude > 6 ? 6 / magnitude : 1;
          tiltToX(tiltX * tilt);
          tiltToY(tiltY * tilt);
          glowToX(x * 100);
          glowToY(y * 100);
        };
        const pointerReset = () => {
          tiltToX(0);
          tiltToY(0);
          glowToX(50);
          glowToY(50);
        };
        card.addEventListener('pointermove', pointerMove);
        card.addEventListener('pointerleave', pointerReset);
        card.addEventListener('pointercancel', pointerReset);
        cleanupListeners.push(() => {
          card.removeEventListener('pointermove', pointerMove);
          card.removeEventListener('pointerleave', pointerReset);
          card.removeEventListener('pointercancel', pointerReset);
          tiltToX.tween.kill();
          tiltToY.tween.kill();
          glowToX.tween.kill();
          glowToY.tween.kill();
          ['--coffee-tilt-x', '--coffee-tilt-y', '--coffee-glow-x', '--coffee-glow-y', '--drink-x', '--drink-y']
            .forEach(key => card.style.removeProperty(key));
        });
      });

      const pointerState = { bgX: 0, bgY: 0, midX: 0, midY: 0, frontX: 0, frontY: 0, tiltX: 0, tiltY: 0 };
      let pointerDirty = false;
      const renderPointer = () => {
        if (!pointerDirty) return;
        pointerDirty = false;
        hero.style.setProperty('--parallax-bg-x', `${pointerState.bgX}px`);
        hero.style.setProperty('--parallax-bg-y', `${pointerState.bgY}px`);
        heroArt.style.setProperty('--parallax-bg-x', `${pointerState.bgX}px`);
        heroArt.style.setProperty('--parallax-bg-y', `${pointerState.bgY}px`);
        heroArt.style.setProperty('--parallax-mid-x', `${pointerState.midX}px`);
        heroArt.style.setProperty('--parallax-mid-y', `${pointerState.midY}px`);
        cupDepth.style.setProperty('--parallax-front-x', `${pointerState.frontX}px`);
        cupDepth.style.setProperty('--parallax-front-y', `${pointerState.frontY}px`);
        heroCup.style.setProperty('--pointer-cup-x', `${pointerState.tiltX}deg`);
        heroCup.style.setProperty('--pointer-cup-y', `${pointerState.tiltY}deg`);
      };
      const quick = {};
      Object.keys(pointerState).forEach(key => {
        quick[key] = gsap.quickTo(pointerState, key, {
          duration: key.startsWith('bg') ? 1.2 : key.startsWith('mid') ? 0.85 : 0.65,
          ease: 'power3.out',
          onUpdate: () => { pointerDirty = true; }
        });
      });
      gsap.ticker.add(renderPointer);
      const pointerMove = event => {
        if (!finePointer.matches || event.pointerType === 'touch' || scene.progress() > 0.2) return;
        const bounds = hero.getBoundingClientRect();
        const x = Math.max(-1, Math.min(1, ((event.clientX - bounds.left) / bounds.width) * 2 - 1));
        const y = Math.max(-1, Math.min(1, ((event.clientY - bounds.top) / bounds.height) * 2 - 1));
        quick.bgX(-x * 7);
        quick.bgY(-y * 7);
        quick.midX(x * 10);
        quick.midY(y * 10);
        quick.frontX(x * 22);
        quick.frontY(y * 18);
        quick.tiltX(-y * 3);
        quick.tiltY(x * 3);
      };
      const pointerReset = () => Object.values(quick).forEach(setValue => setValue(0));
      hero.addEventListener('pointermove', pointerMove, { passive: true });
      hero.addEventListener('pointerleave', pointerReset);
      hero.addEventListener('pointercancel', pointerReset);
      window.addEventListener('blur', pointerReset);
      cleanupListeners.push(() => {
        gsap.ticker.remove(renderPointer);
        window.removeEventListener('blur', pointerReset);
        Object.values(quick).forEach(setValue => setValue.tween.kill());
        hero.removeEventListener('pointermove', pointerMove);
        hero.removeEventListener('pointerleave', pointerReset);
        hero.removeEventListener('pointercancel', pointerReset);
        hero.style.removeProperty('--parallax-bg-x');
        hero.style.removeProperty('--parallax-bg-y');
        heroArt.style.removeProperty('--parallax-bg-x');
        heroArt.style.removeProperty('--parallax-bg-y');
        heroArt.style.removeProperty('--parallax-mid-x');
        heroArt.style.removeProperty('--parallax-mid-y');
        cupDepth.style.removeProperty('--parallax-front-x');
        cupDepth.style.removeProperty('--parallax-front-y');
        heroCup.style.removeProperty('--pointer-cup-x');
        heroCup.style.removeProperty('--pointer-cup-y');
      });

      if (skipMenu) {
        const handleSkip = event => {
          event.preventDefault();
          skipRequested = true;
          const trigger = scene.scrollTrigger;
          if (trigger) {
            window.scrollTo({
              top: trigger.start + (trigger.end - trigger.start) * 0.91,
              behavior: 'smooth'
            });
          }
        };
        skipMenu.addEventListener('click', handleSkip);
        cleanupListeners.push(() => skipMenu.removeEventListener('click', handleSkip));
      }
    }

    let visibilityObserver;
    if ('IntersectionObserver' in window) {
      visibilityObserver = new IntersectionObserver(entries => {
        mainVisible = entries[0].isIntersecting;
        document.body.classList.toggle('motion-paused', !mainVisible);
        if (mainVisible) drawSteam(steamProgress);
      });
      visibilityObserver.observe(main);
    }

    const refresh = () => ScrollTrigger.refresh();
    window.addEventListener('load', refresh, { once: true });

    return () => {
      document.body.classList.remove('coffee-gsap-ready', 'coffee-story-ready', 'coffee-scene-pinned', 'motion-paused');
      if (desktop) {
        menu.inert = false;
        menu.removeAttribute('aria-hidden');
        heroCopy.inert = false;
        heroCopy.removeAttribute('aria-hidden');
      }
      window.removeEventListener('load', refresh);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (resizeObserver) resizeObserver.disconnect();
      else if (desktop) window.removeEventListener('resize', resizeSteamCanvas);
      cleanupListeners.forEach(cleanup => cleanup());
      if (visibilityObserver) visibilityObserver.disconnect();
      if (stage) stage.style.removeProperty('--steam-opacity');
    };
  });
});
