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
    const stage = hero.querySelector('.coffee-liquid-stage');
    const cup = hero.querySelector('.cup-float');
    const rimAnchor = hero.querySelector('.cup-rim-anchor');
    const heroArt = hero.querySelector('.hero-art');
    const heroCup = hero.querySelector('.hero-cup');
    const heroCopy = hero.querySelector('.hero-copy');
    const cupDepth = hero.querySelector('.cup-depth');
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const liquidCanvas = stage.querySelector('.coffee-liquid-canvas');
    const liquidContext = liquidCanvas && liquidCanvas.getContext('2d', { alpha: true, desynchronized: true });
    const drop = stage.querySelector('.coffee-drop');
    const splash = stage.querySelector('.coffee-splash');
    const crown = splash.querySelector('.splash-crown');
    const splashDrops = gsap.utils.toArray(splash.querySelectorAll('.splash-droplets path'));
    const splashRipples = gsap.utils.toArray(splash.querySelectorAll('.splash-ripples ellipse'));
    const lines = gsap.utils.toArray(hero.querySelectorAll('.hero-line-mask > span:not(.hero-em-mask), .hero-em-mask > span'));
    const underline = hero.querySelector('.kkeopi-underline path');
    const menuHeading = menu.querySelector('#menu-heading');
    const menuCards = gsap.utils.toArray(menu.querySelectorAll('.home-pick-card'));
    const cardContents = gsap.utils.toArray(menu.querySelectorAll('.pick-content'));
    const skipMenu = document.querySelector('.skip-menu');
    const cleanupListeners = [];
    let scene;
    let skipRequested = false;
    let heroCopyHidden = false;
    let menuHidden = desktop;
    let liquidFrame = 0;
    let liquidVisible = true;
    let mainVisible = true;
    let liquidHasPaint = false;
    let liquidSize = { width: 0, height: 0, scale: 1 };
    const liquidState = { progress: 0, boost: 0 };
    const liquidColors = {
      cream: getComputedStyle(document.body).getPropertyValue('--coffee-wave-foam').trim() || '#FFF4E8',
      latte: getComputedStyle(document.body).getPropertyValue('--coffee-wave-latte').trim() || '#E8C7A3',
      caramel: getComputedStyle(document.body).getPropertyValue('--coffee-wave-caramel').trim() || '#C87944',
      espresso: getComputedStyle(document.body).getPropertyValue('--coffee-wave-espresso').trim() || '#3A241E'
    };

    if (!liquidContext) {
      console.error('Coffee liquid canvas is unavailable; the scroll story will continue without animated waves.');
    }

    document.body.classList.add('coffee-gsap-ready');
    if (desktop) {
      document.body.classList.add('coffee-story-ready');
      menu.inert = true;
      menu.setAttribute('aria-hidden', 'true');
      gsap.set(menu, { yPercent: 100 });
      gsap.set(menuHeading, { autoAlpha: 0, y: 24 });
      gsap.set(cardContents, { autoAlpha: 0, y: 38 });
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

    const syncAccessibility = progress => {
      if (!desktop) return;
      const hideHeroCopy = progress >= 0.25;
      const hideMenu = progress < 0.84;

      if (hideHeroCopy !== heroCopyHidden) {
        if (hideHeroCopy && heroCopy.contains(document.activeElement)) {
          skipMenu.focus({ preventScroll: true });
        }
        heroCopy.inert = hideHeroCopy;
        if (hideHeroCopy) heroCopy.setAttribute('aria-hidden', 'true');
        else heroCopy.removeAttribute('aria-hidden');
        heroCopyHidden = hideHeroCopy;
      }

      if (hideMenu !== menuHidden) {
        if (hideMenu && menu.contains(document.activeElement)) {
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

    const setDropX = gsap.quickSetter(drop, 'x', 'px');
    const setDropY = gsap.quickSetter(drop, 'y', 'px');
    const setDropScaleX = gsap.quickSetter(drop, 'scaleX');
    const setDropScaleY = gsap.quickSetter(drop, 'scaleY');
    const clamp01 = value => Math.max(0, Math.min(1, value));
    const lerp = (from, to, amount) => from + (to - from) * amount;
    const smooth01 = value => {
      const progress = clamp01(value);
      return progress * progress * (3 - 2 * progress);
    };
    const liquidLayers = [
      { color: 'caramel', base: 1.04, rise: 0.94, dive: 0.42, amplitude: 0.052, frequency: 1.08, speed: 0.34, phase: 0.4, foam: 0.22, swell: 0.65 },
      { color: 'latte', base: 1.16, rise: 0.8, dive: 0.58, amplitude: 0.066, frequency: 1.72, speed: -0.25, phase: 2.3, foam: 0.3, swell: 0.9 },
      { color: 'espresso', base: 1.27, rise: 0.66, dive: 0.75, amplitude: 0.038, frequency: 0.84, speed: 0.17, phase: 4.1, foam: 0.12, swell: 1.2 }
    ];
    const swirlPaths = [
      { base: 0.2, dive: 0.1, speed: 0.14, drift: 0.035, phase: 0.2, start: 0.04, control1: -0.12, control1X: 0.14, control2: 0.13, control2X: 0.76, end: -0.06 },
      { base: 0.48, dive: 0.13, speed: -0.12, drift: 0.045, phase: 1.4, start: -0.03, control1: 0.15, control1X: 0.22, control2: -0.12, control2X: 0.88, end: 0.08 },
      { base: 0.75, dive: 0.18, speed: 0.2, drift: 0.04, phase: 2.7, start: 0.08, control1: -0.19, control1X: 0.18, control2: 0.18, control2X: 0.72, end: -0.03 }
    ];
    const liquidGradients = {
      caramel: [
        [0, 'rgba(231,163,106,0.62)'],
        [0.045, '#E7A36A'],
        [0.28, liquidColors.caramel],
        [0.72, '#8A4F32'],
        [1, liquidColors.espresso]
      ],
      latte: [
        [0, 'rgba(255,244,232,0.58)'],
        [0.05, liquidColors.cream],
        [0.3, liquidColors.latte],
        [0.76, '#A97956'],
        [1, liquidColors.espresso]
      ],
      espresso: [
        [0, 'rgba(104,70,51,0.72)'],
        [0.05, '#684633'],
        [0.48, liquidColors.espresso],
        [1, '#211411']
      ]
    };

    const surfaceY = (x, layer, base, amplitude, time, width) => {
      const phase = x / width * Math.PI * 2 * layer.frequency;
      return base + amplitude * (
        Math.sin(phase + time * layer.speed + layer.phase) * 0.58 +
        Math.sin(phase * 0.53 - time * layer.speed * 0.72 + layer.phase * 1.7) * 0.3 +
        Math.cos(phase * 1.43 + time * layer.speed * 0.38) * 0.12
      );
    };

    const traceSurface = (layer, base, amplitude, time, closePath) => {
      const { width, height } = liquidSize;
      const segments = desktop ? 34 : 18;
      let previousX = 0;
      let previousY = surfaceY(0, layer, base, amplitude, time, width);
      liquidContext.beginPath();
      liquidContext.moveTo(previousX, previousY);

      for (let index = 1; index <= segments; index += 1) {
        const x = width * index / segments;
        const y = surfaceY(x, layer, base, amplitude, time, width);
        liquidContext.quadraticCurveTo(
          previousX,
          previousY,
          (previousX + x) / 2,
          (previousY + y) / 2
        );
        previousX = x;
        previousY = y;
      }

      liquidContext.quadraticCurveTo(previousX, previousY, width, previousY);
      if (closePath) {
        liquidContext.lineTo(width, height);
        liquidContext.lineTo(0, height);
        liquidContext.closePath();
      }
    };

    const drawLiquid = timestamp => {
      if (!liquidContext || !liquidSize.width || !liquidSize.height) return;
      const { width, height } = liquidSize;
      const time = timestamp * 0.001;
      const progress = clamp01(liquidState.progress);
      const rise = smooth01((progress - 0.33) / 0.27);
      const dive = smooth01((progress - 0.6) / 0.25);
      const visibility = smooth01((progress - 0.32) / 0.07);
      const swell = liquidState.boost;

      if (progress < 0.32 || !visibility) {
        if (liquidHasPaint) liquidContext.clearRect(0, 0, width, height);
        liquidHasPaint = false;
        return;
      }

      liquidHasPaint = true;
      liquidContext.clearRect(0, 0, width, height);
      const layers = desktop ? liquidLayers : liquidLayers.slice(1);
      layers.forEach(layer => {
        const base = height * (layer.base - rise * layer.rise - dive * layer.dive - swell * layer.swell);
        const amplitude = height * (layer.amplitude + swell * 0.24);
        if (base > height + amplitude) return;

        liquidContext.save();
        liquidContext.globalAlpha = visibility;
        const gradient = liquidContext.createLinearGradient(0, Math.max(0, Math.min(height - 1, base)), 0, height);
        liquidGradients[layer.color].forEach(([stop, color]) => gradient.addColorStop(stop, color));
        liquidContext.fillStyle = gradient;
        traceSurface(layer, base, amplitude, time, true);
        liquidContext.fill();

        liquidContext.globalAlpha = visibility * layer.foam * 0.46 * (1 - dive * 0.52);
        liquidContext.strokeStyle = liquidColors.cream;
        liquidContext.lineCap = 'round';
        liquidContext.lineWidth = Math.max(2, height * 0.009);
        liquidContext.shadowColor = liquidColors.cream;
        liquidContext.shadowBlur = height * 0.018;
        liquidContext.setLineDash([width * 0.003, width * 0.055, width * 0.01, width * 0.12]);
        liquidContext.lineDashOffset = -time * layer.speed * 36;
        traceSurface(layer, base, amplitude, time, false);
        liquidContext.stroke();

        liquidContext.globalAlpha = visibility * layer.foam * 0.48;
        liquidContext.shadowBlur = 0;
        liquidContext.setLineDash([]);
        liquidContext.fillStyle = liquidColors.cream;
        for (let index = 0; index < (desktop ? 18 : 8); index += 1) {
          const x = width * ((index * 0.173 + time * layer.speed * 0.014 + 1) % 1);
          const y = surfaceY(x, layer, base, amplitude, time, width);
          const radius = height * (0.003 + index % 4 * 0.00075);
          liquidContext.beginPath();
          liquidContext.ellipse(x, y, radius * 2.4, radius * 0.8, Math.sin(index + time * 0.2) * 0.18, 0, Math.PI * 2);
          liquidContext.fill();
        }
        liquidContext.restore();
      });

      const swirlOpacity = smooth01((progress - 0.43) / 0.3) * (1 - smooth01((progress - 0.82) / 0.12));
      if (swirlOpacity > 0) {
        liquidContext.save();
        liquidContext.globalCompositeOperation = 'screen';
        liquidContext.lineCap = 'round';
        liquidContext.lineWidth = Math.max(8, height * 0.02);
        liquidContext.shadowBlur = height * 0.025;
        liquidContext.shadowColor = liquidColors.cream;
        swirlPaths.forEach(path => {
          const y = height * (path.base - dive * path.dive) + Math.sin(time * path.speed + path.phase) * height * path.drift;
          const xDrift = Math.cos(time * path.speed + path.phase) * width * 0.025;
          const gradient = liquidContext.createLinearGradient(0, y, width, y + height * 0.08);
          gradient.addColorStop(0, 'rgba(255,244,232,0)');
          gradient.addColorStop(0.35, 'rgba(200,121,68,0.3)');
          gradient.addColorStop(0.72, 'rgba(255,244,232,0.18)');
          gradient.addColorStop(1, 'rgba(255,244,232,0)');
          liquidContext.globalAlpha = swirlOpacity * 0.38;
          liquidContext.strokeStyle = gradient;
          liquidContext.beginPath();
          liquidContext.moveTo(-width * 0.08, y + height * path.start);
          liquidContext.bezierCurveTo(
            width * path.control1X + xDrift,
            y + height * path.control1,
            width * path.control2X - xDrift,
            y + height * path.control2,
            width * 1.08,
            y + height * path.end
          );
          liquidContext.stroke();
        });
        liquidContext.restore();
      }

      const bubbleOpacity = smooth01((progress - 0.5) / 0.14) * (1 - smooth01((progress - 0.91) / 0.09));
      const bubbleCount = desktop ? 8 : 3;
      for (let index = 0; index < bubbleCount; index += 1) {
        const speed = 0.025 + index % 3 * 0.006;
        const travel = (time * speed + index * 0.173) % 1.25;
        const x = width * (0.12 + ((index * 37) % 76) / 100);
        const y = height * (1.13 - travel);
        if (y < -20 || y > height + 20) continue;
        const radius = 3 + index % 4 * (desktop ? 1.8 : 1.3);
        const alpha = bubbleOpacity * (0.16 + (index % 3) * 0.035);
        const bubble = liquidContext.createRadialGradient(
          x - radius * 0.35, y - radius * 0.4, 0,
          x, y, radius
        );
        bubble.addColorStop(0, `rgba(255,244,232,${alpha * 0.9})`);
        bubble.addColorStop(0.46, `rgba(232,199,163,${alpha * 0.42})`);
        bubble.addColorStop(1, 'rgba(255,244,232,0)');
        liquidContext.fillStyle = bubble;
        liquidContext.beginPath();
        liquidContext.arc(x, y, radius, 0, Math.PI * 2);
        liquidContext.fill();
      }

      if (dive > 0) {
        liquidContext.save();
        liquidContext.globalCompositeOperation = 'screen';
        liquidContext.globalAlpha = dive * 0.12;
        for (let index = 0; index < (desktop ? 4 : 2); index += 1) {
          const x = width * (0.18 + index * (desktop ? 0.22 : 0.38)) + Math.sin(time * 0.035 + index) * width * 0.025;
          const rayWidth = width * (0.12 + index % 2 * 0.05);
          liquidContext.save();
          liquidContext.translate(x, height / 2);
          liquidContext.rotate(Math.sin(time * 0.025 + index) * 0.035);
          const ray = liquidContext.createLinearGradient(-rayWidth / 2, 0, rayWidth / 2, 0);
          ray.addColorStop(0, 'rgba(255,244,232,0)');
          ray.addColorStop(0.28, 'rgba(255,244,232,0.05)');
          ray.addColorStop(0.5, 'rgba(255,244,232,0.16)');
          ray.addColorStop(0.72, 'rgba(232,199,163,0.05)');
          ray.addColorStop(1, 'rgba(255,244,232,0)');
          liquidContext.fillStyle = ray;
          liquidContext.beginPath();
          liquidContext.moveTo(-rayWidth * 0.32, -height * 0.72);
          liquidContext.bezierCurveTo(-rayWidth * 0.2, -height * 0.24, rayWidth * 0.08, height * 0.22, rayWidth * 0.12, height * 0.72);
          liquidContext.lineTo(rayWidth * 0.38, height * 0.72);
          liquidContext.bezierCurveTo(rayWidth * 0.14, height * 0.18, rayWidth * 0.4, -height * 0.22, rayWidth * 0.28, -height * 0.72);
          liquidContext.closePath();
          liquidContext.fill();
          liquidContext.restore();
        }
        liquidContext.restore();
      }
    };

    const drawLiquidFrame = timestamp => {
      liquidFrame = 0;
      if (!liquidVisible || document.hidden || !liquidContext || liquidState.progress < 0.32 || liquidState.progress >= 0.94) return;
      drawLiquid(timestamp);
      liquidFrame = window.requestAnimationFrame(drawLiquidFrame);
    };

    const setLiquidVisibility = visible => {
      liquidVisible = visible;
      if (!visible && liquidFrame) {
        window.cancelAnimationFrame(liquidFrame);
        liquidFrame = 0;
      } else if (visible && !liquidFrame && liquidState.progress >= 0.32 && liquidState.progress < 0.94) {
        liquidFrame = window.requestAnimationFrame(drawLiquidFrame);
      }
    };

    const resizeLiquidCanvas = () => {
      if (!liquidCanvas || !liquidContext) return;
      const rect = stage.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio || 1, desktop ? 1.5 : 1.25);
      liquidSize = { width: rect.width, height: rect.height, scale };
      liquidCanvas.width = Math.max(1, Math.round(rect.width * scale));
      liquidCanvas.height = Math.max(1, Math.round(rect.height * scale));
      liquidContext.setTransform(scale, 0, 0, scale, 0, 0);
      liquidHasPaint = false;
      drawLiquid(performance.now());
    };

    resizeLiquidCanvas();
    const liquidResizeObserver = 'ResizeObserver' in window
      ? new ResizeObserver(resizeLiquidCanvas)
      : null;
    if (liquidResizeObserver) liquidResizeObserver.observe(stage);
    else window.addEventListener('resize', resizeLiquidCanvas);
    const handleVisibilityChange = () => setLiquidVisibility(mainVisible && !document.hidden);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    setLiquidVisibility(!document.hidden);

    const renderDrop = progress => {
      if (!desktop) return;
      const active = progress >= 0.08 && progress <= 0.26;
      if (!active) {
        drop.style.opacity = '0';
        drop.style.visibility = 'hidden';
        return;
      }

      const stageRect = stage.getBoundingClientRect();
      const rimRect = rimAnchor.getBoundingClientRect();
      const formation = clamp01((progress - 0.08) / 0.07);
      const fallProgress = clamp01((progress - 0.15) / 0.1);
      const fall = fallProgress * fallProgress;
      const anchorX = rimRect.left + rimRect.width / 2 - stageRect.left;
      const anchorY = rimRect.top + rimRect.height / 2 - stageRect.top;
      const targetX = stageRect.width / 2;
      const dropWidth = drop.offsetWidth;
      const dropHeight = drop.offsetHeight;
      const impactY = stageRect.height * 0.88 - dropHeight * 0.88;
      const opacity = clamp01((progress - 0.08) / 0.018) * (1 - clamp01((progress - 0.24) / 0.02));

      setDropX(lerp(anchorX, targetX, fall) - dropWidth / 2);
      setDropY(lerp(anchorY, impactY, fall));
      setDropScaleX(1 - formation * 0.18 + fall * 0.12);
      setDropScaleY(0.45 + formation * 0.75 - fall * 0.18);
      drop.style.opacity = String(opacity);
      drop.style.visibility = 'visible';
    };

    const waveBoost = gsap.quickTo(liquidState, 'boost', {
      duration: 1.1,
      ease: 'power2.out'
    });

    const sceneDistance = () => Math.round(window.innerHeight * 2.8);
    scene = gsap.timeline({
      onUpdate: () => {
        const progress = scene.progress();
        liquidState.progress = progress;
        syncAccessibility(progress);
        renderDrop(progress);
        if (progress < 0.32) drawLiquid(performance.now());
        setLiquidVisibility(mainVisible && !document.hidden);
      },
      scrollTrigger: {
        trigger: desktop ? main : hero,
        start: 'top top',
        end: () => `+=${desktop ? sceneDistance() : Math.round(window.innerHeight * 0.75)}`,
        pin: desktop,
        scrub: desktop ? 1.1 : 0.55,
        anticipatePin: desktop ? 1 : 0,
        invalidateOnRefresh: true,
        onToggle: self => document.body.classList.toggle('coffee-scene-pinned', desktop && self.isActive),
        onUpdate: self => {
          waveBoost(Math.min(Math.abs(self.getVelocity()) / 22000, 0.075));
        },
        onRefresh: self => {
          const progress = scene.progress();
          liquidState.progress = progress;
          syncAccessibility(progress);
          renderDrop(progress);
          setLiquidVisibility(mainVisible && !document.hidden);
        },
        onScrubComplete: () => waveBoost(0),
        onLeave: () => waveBoost(0),
        onLeaveBack: () => waveBoost(0)
      }
    });

    if (desktop) {
      // Separate depth planes keep the artwork dimensional as the cup turns.
      scene.to(hero.querySelector('.scene-halo'), { y: -28, scale: 1.08, duration: 0.25, ease: 'none' }, 0);
      scene.to(hero.querySelector('.scene-orbit'), { rotation: 18, scale: 1.12, duration: 0.25, ease: 'none' }, 0);
      scene.to(hero.querySelectorAll('.coffee-bean'), { y: index => index % 2 ? -48 : 36, rotation: index => index % 2 ? 22 : -18, duration: 0.25, ease: 'none' }, 0);
      scene.to(heroCopy, { y: -34, autoAlpha: 0, duration: 0.19, ease: 'power1.in' }, 0.06);
      scene.to(heroArt, {
        x: () => {
          const artRect = heroArt.getBoundingClientRect();
          const stageRect = stage.getBoundingClientRect();
          return stageRect.left + stageRect.width / 2 - (artRect.left + artRect.width / 2) + Number(gsap.getProperty(heroArt, 'x'));
        },
        duration: 0.22,
        ease: 'power2.inOut'
      }, 0.03);
      scene.to(cup, { rotationZ: 12, rotationX: 3, duration: 0.22, ease: 'power2.inOut' }, 0.03);
      scene.to(heroArt, { autoAlpha: 0, scale: 0.94, duration: 0.09, ease: 'power1.inOut' }, 0.18);

      scene.fromTo(splash, { autoAlpha: 0, xPercent: -50, scale: 0.88 }, {
        autoAlpha: 1,
        scale: 1,
        duration: 0.035,
        ease: 'power1.out'
      }, 0.25);
      scene.fromTo(crown, { autoAlpha: 0, scaleY: 0.12 }, {
        autoAlpha: 1,
        scaleY: 1,
        duration: 0.06,
        ease: 'back.out(1.5)'
      }, 0.25);
      scene.to(crown, { autoAlpha: 0, duration: 0.085, ease: 'power1.out' }, 0.3);
      scene.fromTo(splashRipples, { scaleX: 0.32, scaleY: 0.2, autoAlpha: 0.9 }, {
        scaleX: 2.45,
        scaleY: 1.5,
        autoAlpha: 0,
        duration: 0.1,
        stagger: 0.01,
        ease: 'power1.out'
      }, 0.25);
      scene.fromTo(splashDrops, { y: 0, scale: 0.18, autoAlpha: 0 }, {
        y: index => -18 - (index % 5) * 5,
        scale: 1,
        autoAlpha: 1,
        duration: 0.07,
        stagger: 0.004,
        ease: 'power2.out'
      }, 0.26);
      scene.to(splashDrops, { y: -38, autoAlpha: 0, duration: 0.055, ease: 'power1.in' }, 0.315);
      scene.to(splash, { autoAlpha: 0, duration: 0.025 }, 0.325);

      scene.to(menu, { yPercent: 0, duration: 0.2, ease: 'power2.inOut' }, 0.73);
      // Keep reveal translation separate from each card's pointer-driven tilt.
      scene.fromTo(menuCards, { '--card-reveal-y': '64px', autoAlpha: 0 }, {
        '--card-reveal-y': '0px', autoAlpha: 1, duration: 0.14, stagger: 0.018, ease: 'power3.out'
      }, 0.79);
      scene.fromTo(menu.querySelectorAll('.pick-drink'), { scale: 1.14 }, {
        scale: 1, duration: 0.18, stagger: 0.015, ease: 'power2.out'
      }, 0.79);
      scene.to(menuHeading, { autoAlpha: 1, y: 0, duration: 0.07, ease: 'power2.out' }, 0.78);
      scene.to(cardContents, {
        autoAlpha: 1,
        y: 0,
        duration: 0.08,
        stagger: 0.01,
        ease: 'power2.out'
      }, 0.8);
      scene.to({}, { duration: 0.07 }, 0.93);
    } else {
      scene.to(heroArt, { y: -28, ease: 'none', duration: 1 }, 0);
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
          const axisX = Math.max(-1, Math.min(1, (0.5 - y) * 2));
          const axisY = Math.max(-1, Math.min(1, (x - 0.5) * 2));
          const tiltX = axisX * 6;
          const tiltY = axisY * 6;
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
          ['--coffee-tilt-x', '--coffee-tilt-y', '--coffee-glow-x', '--coffee-glow-y', '--drink-x', '--drink-y'].forEach(key => card.style.removeProperty(key));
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
        hero.querySelector('.cup-depth').style.removeProperty('--parallax-front-x');
        hero.querySelector('.cup-depth').style.removeProperty('--parallax-front-y');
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
        setLiquidVisibility(mainVisible && !document.hidden);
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
      if (liquidResizeObserver) liquidResizeObserver.disconnect();
      else window.removeEventListener('resize', resizeLiquidCanvas);
      if (liquidFrame) window.cancelAnimationFrame(liquidFrame);
      liquidFrame = 0;
      cleanupListeners.forEach(cleanup => cleanup());
      if (visibilityObserver) visibilityObserver.disconnect();
      waveBoost.tween.kill();
    };
  });
});
