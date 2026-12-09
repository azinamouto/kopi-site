document.addEventListener('DOMContentLoaded', async () => {
  const byId = id => document.getElementById(id);
  const field = byId('orderSearchInput');
  const main = byId('trackerMainCard');
  const banner = byId('statusMessageBanner');
  const codeHint = byId('codeHint');
  const defaultHint = codeHint.textContent;
  const syncLabel = byId('liveSyncTimestamp');
  const copyButton = byId('copyTrackLinkBtn');
  const audioButton = byId('trackerAudioBtn');
  const vibrationButton = byId('trackerVibrationBtn');
  const notificationButton = byId('notificationBtn');
  const notices = document.createElement('div');
  notices.className = 'order-notifications';
  notices.setAttribute('aria-live', 'polite');
  notices.setAttribute('aria-relevant', 'additions');
  document.body.appendChild(notices);

  const phases = ['PENDING', 'PREPARING', 'READY', 'COMPLETED'];
  const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  const codePattern = /^[A-Za-z0-9_-]{32}$/;
  const pollMs = 5000;
  let code = '';
  let manualLookup = null;
  let order = null;
  let timer;
  let activeRequest;
  const retryAt = { passcode: 0, link: 0 };
  let audioEnabled = true;
  let vibrationEnabled = typeof navigator.vibrate === 'function';
  let notificationsEnabled = false;
  let audio;

  function unlockAudio() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    try {
      audio ||= new Audio();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
    } catch {}
  }

  function playAlert(status) {
    if (!audioEnabled || audio?.state !== 'running') return;
    try {
      const now = audio.currentTime;
      const note = (frequency, offset, duration, level, type = 'sine') => {
        const tone = audio.createOscillator();
        const volume = audio.createGain();
        const start = now + offset;
        tone.type = type;
        tone.frequency.setValueAtTime(frequency, start);
        volume.gain.setValueAtTime(0, start);
        volume.gain.linearRampToValueAtTime(level, start + 0.008);
        volume.gain.exponentialRampToValueAtTime(0.001, start + duration);
        tone.connect(volume);
        volume.connect(audio.destination);
        tone.onended = () => { tone.disconnect(); volume.disconnect(); };
        tone.start(start);
        tone.stop(start + duration);
      };
      if (status === 'READY') {
        // Two counter-bell strikes with quieter metallic overtones.
        for (const offset of [0, 0.4]) {
          note(1046.5, offset, 1.1, 0.13);
          note(2093, offset, 0.7, 0.045);
          note(2815, offset, 0.35, 0.02);
        }
      } else if (status === 'CANCELLED') {
        for (const offset of [0, 0.3]) note(155, offset, 0.2, 0.055, 'triangle');
      } else {
        const frequencies = status === 'COMPLETED' ? [523.25, 659.25, 783.99] : [659.25, 880];
        frequencies.forEach((frequency, index) => note(frequency, index * 0.16, 0.45, 0.09));
      }
    } catch { /* Visual alerts must still work if audio is unavailable. */ }
  }

  function label(status, delivery) {
    return {
      PENDING: 'Received', PREPARING: 'Preparing',
      READY: delivery ? 'Out for delivery' : 'Ready for pickup',
      COMPLETED: 'Completed', CANCELLED: 'Cancelled',
    }[status];
  }

  function description(status, delivery) {
    return {
      PENDING: 'We’ve received your order and added it to the queue.',
      PREPARING: 'The KKEOPI team is preparing your order.',
      READY: delivery ? 'Your rider is on the way.' : 'Your order is ready at the food cart counter.',
      COMPLETED: delivery ? 'Your order has been delivered. Enjoy!' : 'Your order has been picked up. Enjoy!',
      CANCELLED: 'This order was cancelled. Please check with the KKEOPI team.',
    }[status];
  }

  function showUpdate(title, description, status) {
    const notice = document.createElement('section');
    notice.className = 'order-notification order-notification-attention';
    const heading = document.createElement('strong');
    heading.textContent = title;
    const message = document.createElement('p');
    message.textContent = description;
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.textContent = 'Dismiss';
    dismiss.addEventListener('click', () => notice.remove());
    notice.append(heading, message, dismiss);
    notices.appendChild(notice);
    while (notices.children.length > 3) notices.firstElementChild.remove();

    if (notificationsEnabled && window.Notification?.permission === 'granted') {
      try { new Notification('KKEOPI: ' + title, { body: description }); } catch {}
    }
    playAlert(status);
    try {
      if (vibrationEnabled) navigator.vibrate(status === 'READY' ? [200, 100, 200, 100, 400] :
        status === 'CANCELLED' ? [300, 100, 300] : [120, 80, 120]);
    } catch {}
  }

  function elapsed() {
    if (!order || terminal()) return;
    const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(order.created_at)) / 60000));
    byId('displayElapsedTimer').textContent = minutes < 1 ? 'Placed just now' : 'Elapsed: ' + minutes + ' min';
  }

  function terminal() {
    return ['COMPLETED', 'CANCELLED'].includes(order?.status);
  }

  function render(statusText, message, view) {
    const firstResult = view === 'loaded' && document.body.dataset.view === 'loading';
    const delivery = order?.fulfillment === 'delivery';
    const stepIndex = phases.indexOf(order?.status);
    byId('displayOrderType').textContent = order ? (delivery ? 'Delivery order' : 'Pickup order') : 'Order progress';
    byId('displayPlacedTime').textContent = order ? timeFormat.format(new Date(order.created_at)) : '—';
    byId('displayCurrentStatus').textContent = statusText;
    byId('displayElapsedTimer').textContent = order ? '' : 'Elapsed: —';
    elapsed();
    byId('brewCaption').textContent = statusText === 'Waiting' ? 'Your daily ritual, made with care.' : statusText;
    byId('readyStepLabel').textContent = label('READY', delivery);
    byId('timelineProgressBar').style.setProperty('--progress', Math.max(0, stepIndex) * 100 / (phases.length - 1));
    phases.forEach((phase, index) => {
      const step = byId('step-' + phase.toLowerCase());
      step.classList.toggle('completed', index < stepIndex);
      step.classList.toggle('active', index === stepIndex);
      if (index === stepIndex) step.setAttribute('aria-current', 'step');
      else step.removeAttribute('aria-current');
    });
    copyButton.disabled = !order;
    banner.textContent = message;
    codeHint.textContent = view === 'error' ? message : defaultHint;
    document.body.dataset.view = view;
    document.body.dataset.orderStatus = order?.status || '';
    main.setAttribute('aria-busy', String(view === 'loading'));
    if (firstResult && window.matchMedia('(max-width: 52rem)').matches &&
        (document.activeElement === document.body || byId('orderLookupForm').contains(document.activeElement))) {
      main.focus();
    }
  }

  function schedule(delay = pollMs) {
    clearTimeout(timer);
    if ((code || manualLookup) && !document.hidden && !terminal()) timer = setTimeout(poll, delay);
  }

  async function poll() {
    if ((!code && !manualLookup) || document.hidden || terminal() || activeRequest) return;
    const bucket = manualLookup ? 'passcode' : 'link';
    const wait = retryAt[bucket] - Date.now();
    if (wait > 0) { schedule(wait); return; }
    const request = new AbortController();
    activeRequest = request;
    const timeout = setTimeout(() => request.abort(), 12000);
    let delay = pollMs;
    try {
      const response = await fetch('api/track-order', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(manualLookup || { code }),
        credentials: manualLookup ? 'same-origin' : 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: request.signal,
      });
      if (activeRequest !== request) return;
      if (response.status === 404) {
        code = '';
        manualLookup = null;
        order = null;
        window.history.replaceState(null, '', trackingUrl());
        render('Not found', 'No matching receipt. Check your passcode or open your private receipt link.', 'error');
        field.setAttribute('aria-invalid', 'true');
        syncLabel.textContent = 'No active order';
        return;
      }
      if (response.status === 429) {
        const waitSeconds = Number(response.headers.get('Retry-After'));
        delay = Math.max(pollMs, (waitSeconds > 0 ? waitSeconds : 30) * 1000);
        retryAt[bucket] = Date.now() + delay;
        if (!order) render('Please wait', 'Too many lookups. We’ll retry automatically.', 'error');
        syncLabel.textContent = 'Too many lookups. Retrying shortly…';
        return;
      }
      if (!response.ok) throw new Error('Tracking unavailable');
      const { data, tracking_token: token } = await response.json();
      if (activeRequest !== request) return;
      if (![...phases, 'CANCELLED'].includes(data?.status) || !Number.isFinite(Date.parse(data.created_at))) {
        throw new Error('Tracking unavailable');
      }
      if (manualLookup) {
        if (!codePattern.test(token || '')) throw new Error('Tracking unavailable');
        code = token;
        manualLookup = null;
        window.history.replaceState(null, '', trackingUrl());
      }
      const previousStatus = order?.status;
      order = data;
      const delivery = data.fulfillment === 'delivery';
      const title = label(data.status, delivery);
      const message = description(data.status, delivery);
      if (data.status !== previousStatus) render(title, message, 'loaded');
      if (previousStatus && data.status !== previousStatus) showUpdate(title, message, data.status);
      syncLabel.textContent = (terminal() ? 'Final status · ' : 'Last checked · ') + timeFormat.format(new Date());
    } catch {
      if (activeRequest !== request) return;
      delay = 10000;
      if (!order) render('Unavailable', 'Can’t reach the tracker right now. We’ll retry automatically.', 'error');
      syncLabel.textContent = 'Connection interrupted. Retrying…';
    } finally {
      clearTimeout(timeout);
      if (activeRequest === request) {
        activeRequest = null;
        schedule(delay);
      }
    }
  }

  function trackingUrl() {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = code ? 'code=' + code : '';
    return url.href;
  }

  function startTracking(value) {
    activeRequest?.abort();
    activeRequest = null;
    clearTimeout(timer);
    order = null;
    notices.replaceChildren();
    byId('copyLinkText').textContent = 'Copy link';
    const candidate = value.trim().normalize('NFC');
    code = codePattern.test(candidate) ? candidate : '';
    manualLookup = !code && candidate.length <= 8 && /^[\p{L}\p{M}\p{N} _-]+$/u.test(candidate)
      ? { code: candidate } : null;
    field.setAttribute('aria-invalid', String(Boolean(candidate && !code && !manualLookup)));
    if (!code && !manualLookup) {
      render(candidate ? 'Check the code' : 'Waiting', 'Enter your 1–8 character passcode or the full code from an older receipt.', candidate ? 'error' : 'idle');
      syncLabel.textContent = 'No active order';
    } else {
      render('Finding order', 'Checking your order code…', 'loading');
      syncLabel.textContent = 'Connecting…';
    }
    window.history.replaceState(null, '', trackingUrl());
    return poll();
  }

  document.addEventListener('pointerdown', unlockAudio);
  document.addEventListener('keydown', unlockAudio);
  audioButton.addEventListener('click', () => {
    audioEnabled = !audioEnabled;
    if (audioEnabled) { unlockAudio(); playAlert('READY'); }
    audioButton.setAttribute('aria-pressed', String(audioEnabled));
    byId('trackerAudioLabel').textContent = audioEnabled ? 'Sound on' : 'Sound off';
  });
  vibrationButton.hidden = !vibrationEnabled;
  vibrationButton.addEventListener('click', () => {
    vibrationEnabled = !vibrationEnabled;
    vibrationButton.setAttribute('aria-pressed', String(vibrationEnabled));
    byId('trackerVibrationLabel').textContent = vibrationEnabled ? 'Vibration on' : 'Vibration off';
    try { navigator.vibrate(vibrationEnabled ? [120, 80, 120] : 0); } catch {}
  });
  if (!window.Notification) notificationButton.hidden = true;
  notificationButton.addEventListener('click', async () => {
    try {
      notificationsEnabled = !notificationsEnabled && await Notification.requestPermission() === 'granted';
    } catch { notificationsEnabled = false; }
    notificationButton.setAttribute('aria-pressed', String(notificationsEnabled));
    byId('notificationLabel').textContent = notificationsEnabled ? 'Browser alerts on' : 'Browser alerts off';
  });
  copyButton.addEventListener('click', async () => {
    if (!order) return;
    try {
      await navigator.clipboard.writeText(trackingUrl());
      byId('copyLinkText').textContent = 'Link copied';
    } catch {
      byId('copyLinkText').textContent = 'Copy the link from the address bar';
    }
  });
  byId('orderLookupForm').addEventListener('submit', event => {
    event.preventDefault();
    return startTracking(field.value);
  });
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (!document.hidden) return poll();
  });
  setInterval(elapsed, 30000);

  const linkedToken = new URLSearchParams(window.location.hash.slice(1)).get('code');
  if (linkedToken && codePattern.test(linkedToken)) {
    await startTracking(linkedToken);
  } else if (window.location.hash) {
    window.history.replaceState(null, '', trackingUrl());
  }
});
