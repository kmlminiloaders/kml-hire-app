// A user gesture is required to unlock audio. Never store customer data here.
export const quoteAlerts = String.raw`function quoteAlerts() {
  const button = document.getElementById('quoteSound');
  const status = document.getElementById('quoteSoundStatus');
  let audio;
  const heard = new Set();

  function chime() {
    if (audio?.state !== 'running') return;
    for (const [offset, frequency] of [[0, 659], [0.16, 988]]) {
      const start = audio.currentTime + offset;
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
      tone.connect(gain).connect(audio.destination);
      tone.start(start);
      tone.stop(start + 0.41);
    }
  }

  function reset() {
    audio?.close().catch(() => {});
    audio = null;
    button.textContent = 'Enable quote sound';
    button.setAttribute('aria-pressed', 'false');
  }

  button.onclick = async () => {
    if (audio?.state === 'running') {
      reset();
      status.textContent = 'Sound off';
      return;
    }
    try {
      audio ??= new AudioContext();
      await audio.resume();
      chime();
      button.textContent = 'Mute quote sound';
      button.setAttribute('aria-pressed', 'true');
      status.textContent = 'On for this tab until reload';
    } catch {
      reset();
      status.textContent = 'Audio unavailable. Check browser permissions.';
    }
  };

  const notify = (id, previous, next) => {
    if (!id || !previous || previous === 'accepted' || next !== 'accepted' || heard.has(id)) return;
    heard.add(id);
    status.textContent = 'New quote accepted';
    try {
      if (audio && audio.state !== 'running') {
        reset();
        status.textContent += ' · Enable sound again';
      } else chime();
    } catch {
      reset();
      status.textContent += ' · Audio unavailable';
    }
  };

  // Background tabs may be throttled. Do not write ledger data in the background.
  let checking = false;
  setInterval(async () => {
    if (checking || !document.hidden || audio?.state !== 'running' || !ledgerReady || ledgerBlocked) return;
    checking = true;
    try {
      const {quotes} = await apiCall('/api/quotes');
      const known = new Map(db.quotes.map(q => [q.apiId, q.status]));
      for (const q of quotes) notify(q.id, known.get(q.id), q.status);
    } catch {
      status.textContent = 'Check connection or sign in again for quote alerts';
    } finally {
      checking = false;
    }
  }, 30000);
  return notify;
}`;
