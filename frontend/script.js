/* ═══════════════════════════════════════════════════════════════════════════
   ZOZO — Your Personal AI Voice Assistant
   script.js | Phase 5 — Real-Time Voice Streaming, Barge-In & Transcription
   ═══════════════════════════════════════════════════════════════════════════ */


/* ─────────────────────────────────────────────────────────────────────────
   01. Configuration
   ───────────────────────────────────────────────────────────────────────── */

const CONFIG = {
  API_BASE_URL: 'https://zozo-backend-bk6i.onrender.com',
  WS_LIVE_URL: 'wss://zozo-backend-bk6i.onrender.com/ws/live',

  ENDPOINT_HEALTH: '/health',
  ENDPOINT_CHAT: '/chat',
  ENDPOINT_TRANSCRIBE: '/transcribe',

  HEALTH_POLL_INTERVAL: 30_000,

  MAX_CHARS: 2000,
  WARN_CHARS: 200,
  DANGER_CHARS: 50,

  MIN_TYPING_MS: 600,

  AI_NAME: 'ZOZO',
  USER_NAME: 'You',

  VOICE_ERROR_RESET_MS: 4500,

  LIVE_INPUT_SAMPLE_RATE: 16000,
  LIVE_OUTPUT_SAMPLE_RATE: 24000,
};


/* ─────────────────────────────────────────────────────────────────────────
   02. DOM References
   ───────────────────────────────────────────────────────────────────────── */

const DOM = {
  chatContainer: document.getElementById('chatContainer'),
  inputForm: document.getElementById('inputForm'),
  messageInput: document.getElementById('messageInput'),
  sendBtn: document.getElementById('sendBtn'),
  micBtn: document.getElementById('micBtn'),
  micLabel: document.getElementById('micLabel'),
  liveBtn: document.getElementById('liveBtn'),
  liveLabel: document.getElementById('liveLabel'),
  charCount: document.getElementById('charCount'),

  connectionStatus: document.getElementById('connectionStatus'),
  statusDot: document.getElementById('statusDot'),
  statusLabel: document.getElementById('statusLabel'),

  orbContainer: document.getElementById('orbContainer'),
  voiceStatus: document.getElementById('voiceStatus'),
  voiceStatusLabel: document.getElementById('voiceStatusLabel'),
  soundWave: document.getElementById('soundWave'),
};


/* ─────────────────────────────────────────────────────────────────────────
   03. Application State
   ───────────────────────────────────────────────────────────────────────── */

const STATE = {
  isFetching: false,
  backendAlive: false,
  healthPollId: null,
  currentAbortController: null,

  // Phase 4 MediaRecorder voice system
  speechSupported: false,
  mediaRecorder: null,
  audioStream: null,
  audioChunks: [],
  isListening: false,
  isTranscribing: false,
  discardRecording: false,

  voiceBaseText: '',

  isApplyingTranscript: false,

  voiceStatusResetTimer: null,

  // Phase 5 Real-Time Live Voice system
  liveSupported: false,
  liveSessionId: 0,
  isLiveConnecting: false,
  isLiveActive: false,
  liveSocket: null,
  liveMicStream: null,
  liveCaptureCtx: null,
  liveWorkletNode: null,
  livePlaybackCtx: null,
  liveNextPlayTime: 0,
  liveActiveSources: new Set(),
  liveTurnComplete: true,
  liveUserTranscript: '',
  liveAITranscript: '',
  liveLeftoverByte: null,
};


/* ─────────────────────────────────────────────────────────────────────────
   04. Initialisation
   ───────────────────────────────────────────────────────────────────────── */

function init() {
  console.log('[ZOZO] Initialising...');

  initMediaRecorder();
  initLiveVoiceSupport();

  attachEventListeners();

  syncTextareaHeight();
  updateSendButton();
  updateCharCount();

  clearPlaceholderMessages();

  appendAIMessage(
    `Hi there! 👋 I'm <strong>${CONFIG.AI_NAME}</strong>, your personal AI voice assistant. ` +
    `Type a message below, tap <strong>Speak</strong> to transcribe, or tap <strong>Live</strong> ` +
    `for a real-time voice conversation in Bengali or English.`
  );

  checkHealth();

  if (CONFIG.HEALTH_POLL_INTERVAL > 0) {
    STATE.healthPollId = setInterval(
      checkHealth,
      CONFIG.HEALTH_POLL_INTERVAL
    );
  }

  console.log('[ZOZO] Ready.');
}


/* ─────────────────────────────────────────────────────────────────────────
   05. Health Check
   ───────────────────────────────────────────────────────────────────────── */

async function checkHealth() {
  setConnectionStatus('connecting');

  try {
    const res = await fetch(
      `${CONFIG.API_BASE_URL}${CONFIG.ENDPOINT_HEALTH}`,
      {
        method: 'GET',
        signal: AbortSignal.timeout(6000),
      }
    );

    if (res.ok) {
      STATE.backendAlive = true;
      setConnectionStatus('connected');
    } else {
      throw new Error(`HTTP ${res.status}`);
    }

  } catch (err) {
    STATE.backendAlive = false;
    setConnectionStatus('error');

    console.warn('[ZOZO] Health check failed:', err.message);
  }
}


/* ─────────────────────────────────────────────────────────────────────────
   06. UI State Helpers
   ───────────────────────────────────────────────────────────────────────── */

function setConnectionStatus(status) {
  const el = DOM.connectionStatus;

  el.classList.remove('is-connected', 'is-error');

  const labels = {
    connecting: 'Connecting…',
    connected: 'Connected',
    error: 'Offline',
  };

  if (status === 'connected') {
    el.classList.add('is-connected');
  }

  if (status === 'error') {
    el.classList.add('is-error');
  }

  DOM.statusLabel.textContent = labels[status] ?? 'Unknown';
}


function setOrbState(mode) {
  const orb = DOM.orbContainer;

  orb.classList.remove(
    'is-thinking',
    'is-listening',
    'is-speaking'
  );

  if (mode !== 'idle') {
    orb.classList.add(`is-${mode}`);
  }
}


function setVoiceStatus(mode, label) {
  if (STATE.voiceStatusResetTimer) {
    clearTimeout(STATE.voiceStatusResetTimer);
    STATE.voiceStatusResetTimer = null;
  }

  const vs = DOM.voiceStatus;

  vs.classList.remove(
    'is-listening',
    'is-speaking',
    'is-thinking',
    'is-error'
  );

  if (mode !== 'idle') {
    vs.classList.add(`is-${mode}`);
  }

  const defaults = {
    idle: STATE.speechSupported
      ? 'Tap Speak to transcribe or Live to talk'
      : 'Voice unavailable in this browser',

    listening: 'Recording… Speak in Bengali or English',
    speaking: 'ZOZO is speaking…',
    thinking: 'Processing…',
    error: 'Voice input error',
  };

  DOM.voiceStatusLabel.textContent =
    label ?? defaults[mode] ?? '';

  const showWave =
    mode === 'listening' || mode === 'speaking';

  DOM.soundWave.classList.toggle('is-active', showWave);
}


function setInputLocked(locked) {
  const blockAll = locked || STATE.isLiveActive || STATE.isLiveConnecting;

  DOM.messageInput.disabled = blockAll;

  DOM.sendBtn.disabled =
    blockAll || DOM.messageInput.value.trim().length === 0;

  DOM.sendBtn.classList.toggle('is-loading', locked);

  DOM.micBtn.disabled =
    blockAll || STATE.isTranscribing || !STATE.speechSupported;

  if (DOM.liveBtn) {
    DOM.liveBtn.disabled =
      locked || STATE.isTranscribing || !STATE.liveSupported;
  }
}


/* ─────────────────────────────────────────────────────────────────────────
   07. Chat Rendering — Append Messages
   ───────────────────────────────────────────────────────────────────────── */

function clearPlaceholderMessages() {
  DOM.chatContainer
    .querySelectorAll('article.message')
    .forEach(el => el.remove());
}


function nowTimeString() {
  return new Date().toLocaleTimeString(
    [],
    {
      hour: '2-digit',
      minute: '2-digit',
    }
  );
}


function appendUserMessage(text, isLive = false) {
  const article = document.createElement('article');

  article.className = 'message message--user';
  article.setAttribute('aria-label', 'You said');

  const escaped = escapeHTML(text).replace(/\n/g, '<br>');
  const badge = isLive ? `<span class="live-badge">Live</span>` : '';

  article.innerHTML = `
    <div class="message-body">
      <header class="message-meta">
        <span class="message-sender">${escapeHTML(CONFIG.USER_NAME)}</span>
        ${badge}
        <time class="message-time" datetime="${new Date().toISOString()}">
          ${nowTimeString()}
        </time>
      </header>

      <div class="message-bubble">
        <p>${escaped}</p>
      </div>
    </div>

    <div class="message-avatar message-avatar--user" aria-hidden="true">
      <span>U</span>
    </div>
  `;

  DOM.chatContainer.appendChild(article);

  scrollToBottom();

  return article;
}


function appendAIMessage(html, isLive = false) {
  const article = document.createElement('article');

  article.className = 'message message--ai';
  article.setAttribute('aria-label', `${CONFIG.AI_NAME} says`);

  const badge = isLive ? `<span class="live-badge">Live</span>` : '';

  article.innerHTML = `
    <div class="message-avatar" aria-hidden="true">
      <div class="avatar-orb"></div>
    </div>

    <div class="message-body">
      <header class="message-meta">
        <span class="message-sender">${escapeHTML(CONFIG.AI_NAME)}</span>
        ${badge}
        <time class="message-time" datetime="${new Date().toISOString()}">
          ${nowTimeString()}
        </time>
      </header>

      <div class="message-bubble">
        <p>${html}</p>
      </div>
    </div>
  `;

  DOM.chatContainer.appendChild(article);

  scrollToBottom();

  return article;
}


function appendErrorMessage(message) {
  const article = document.createElement('article');

  article.className = 'message message--ai message--error';
  article.setAttribute('aria-label', 'Error');

  article.innerHTML = `
    <div class="message-avatar" aria-hidden="true">
      <div class="avatar-orb"
        style="background:radial-gradient(circle at 35% 35%,#ff6b6b,#c0392b,#7a0000);
        box-shadow:0 0 16px rgba(239,68,68,0.60)">
      </div>
    </div>

    <div class="message-body">
      <header class="message-meta">
        <span class="message-sender" style="color:#f87171">
          ${escapeHTML(CONFIG.AI_NAME)}
        </span>

        <time class="message-time" datetime="${new Date().toISOString()}">
          ${nowTimeString()}
        </time>
      </header>

      <div class="message-bubble"
        style="border-color:rgba(239,68,68,0.25);background:rgba(239,68,68,0.08)">
        <p>⚠️ ${escapeHTML(message)}</p>
      </div>
    </div>
  `;

  DOM.chatContainer.appendChild(article);

  scrollToBottom();
}


/* ─────────────────────────────────────────────────────────────────────────
   08. Typing Indicator
   ───────────────────────────────────────────────────────────────────────── */

function showTypingIndicator() {
  hideTypingIndicator();

  const wrapper = document.createElement('div');

  wrapper.id = 'liveTypingWrapper';
  wrapper.className = 'message message--ai';
  wrapper.setAttribute(
    'aria-label',
    `${CONFIG.AI_NAME} is thinking`
  );

  wrapper.innerHTML = `
    <div class="message-avatar" aria-hidden="true">
      <div class="avatar-orb"></div>
    </div>

    <div class="message-body">
      <div class="typing-indicator">
        <span></span>
        <span></span>
        <span></span>
      </div>
    </div>
  `;

  DOM.chatContainer.appendChild(wrapper);

  scrollToBottom();

  return wrapper;
}


function hideTypingIndicator() {
  document.getElementById('liveTypingWrapper')?.remove();
}


/* ─────────────────────────────────────────────────────────────────────────
   09. Scroll
   ───────────────────────────────────────────────────────────────────────── */

function scrollToBottom() {
  DOM.chatContainer.scrollTo({
    top: DOM.chatContainer.scrollHeight,
    behavior: 'smooth',
  });
}


/* ─────────────────────────────────────────────────────────────────────────
   10. Send Message Flow (Phase 3 Text Chat)
   ───────────────────────────────────────────────────────────────────────── */

async function handleSend() {
  if (STATE.isFetching || STATE.isLiveActive || STATE.isLiveConnecting) return;

  if (STATE.isTranscribing) {
    setVoiceStatus(
      'thinking',
      'Please wait — audio transcription is in progress.'
    );
    return;
  }

  const text = DOM.messageInput.value.trim();

  if (!text) {
    DOM.messageInput.focus();
    flashInput();
    return;
  }

  STATE.isFetching = true;

  clearInput();

  if (STATE.isListening) {
    stopVoiceRecording(true);
  }

  appendUserMessage(text);

  setInputLocked(true);

  setOrbState('thinking');
  setVoiceStatus('thinking');

  const typingStart = Date.now();

  showTypingIndicator();

  try {
    let responseText = null;
    let errorText = null;

    try {
      const data = await postChat(text);

      responseText =
        data.response ??
        'I received your message but had no content to return.';

    } catch (err) {
      if (err.name === 'AbortError') {
        errorText = 'Request was cancelled.';

      } else if (!navigator.onLine) {
        errorText = 'No internet connection. Please check your network.';

      } else if (
        err.message.includes('Failed to fetch') ||
        err.message.includes('NetworkError')
      ) {
        errorText =
          `Cannot reach the ZOZO backend at ${CONFIG.API_BASE_URL}. ` +
          `Please make sure your FastAPI server is running.`;

      } else {
        errorText = err.message || 'An unexpected error occurred.';
      }

      console.error('[ZOZO] Chat fetch error:', err);

      setConnectionStatus('error');
    }

    const elapsed = Date.now() - typingStart;

    if (elapsed < CONFIG.MIN_TYPING_MS) {
      await sleep(CONFIG.MIN_TYPING_MS - elapsed);
    }

    hideTypingIndicator();

    if (responseText !== null) {
      appendAIMessage(
        escapeHTML(responseText).replace(/\n/g, '<br>')
      );

      setOrbState('speaking');
      setVoiceStatus('speaking');

      await sleep(1800);

      setOrbState('idle');
      setVoiceStatus('idle');

    } else {
      appendErrorMessage(errorText);

      setOrbState('idle');
      setVoiceStatus('idle');
    }

  } finally {
    hideTypingIndicator();

    STATE.isFetching = false;

    setInputLocked(false);

    if (!STATE.isListening && !STATE.isLiveActive) {
      setOrbState('idle');

      if (!STATE.voiceStatusResetTimer) {
        setVoiceStatus('idle');
      }
    }

    DOM.messageInput.focus();

    updateSendButton();
  }
}


/* ─────────────────────────────────────────────────────────────────────────
   11. Fetch — POST /chat
   ───────────────────────────────────────────────────────────────────────── */

async function postChat(message) {
  STATE.currentAbortController = new AbortController();

  const res = await fetch(
    `${CONFIG.API_BASE_URL}${CONFIG.ENDPOINT_CHAT}`,
    {
      method: 'POST',

      headers: {
        'Content-Type': 'application/json',
      },

      body: JSON.stringify({ message }),

      signal: STATE.currentAbortController.signal,
    }
  );

  if (!res.ok) {
    let detail = `Server error ${res.status}`;

    try {
      const errBody = await res.json();

      detail =
        errBody?.detail ??
        errBody?.message ??
        detail;

    } catch {
      // Ignore parse errors.
    }

    throw new Error(detail);
  }

  return res.json();
}


/* ─────────────────────────────────────────────────────────────────────────
   12. Phase 4 Voice Recording — MediaRecorder + Gemini Transcription
   ───────────────────────────────────────────────────────────────────────── */

/**
 * Check browser recording support.
 */
function initMediaRecorder() {
  STATE.speechSupported = !!(
    navigator.mediaDevices?.getUserMedia &&
    window.MediaRecorder
  );

  if (!STATE.speechSupported) {
    DOM.micBtn.classList.add('is-error');

    DOM.micBtn.setAttribute('aria-disabled', 'true');

    DOM.micBtn.title =
      'Audio recording is not supported in this browser.';

    setVoiceStatus(
      'idle',
      'Voice recording unavailable in this browser.'
    );

    console.warn('[ZOZO] MediaRecorder is not supported.');

    return;
  }

  DOM.micBtn.setAttribute('aria-disabled', 'false');

  DOM.micBtn.title = 'Click to record and transcribe voice';

  setVoiceStatus('idle');

  console.log('[ZOZO] MediaRecorder ready.');
}


/**
 * Toggle microphone recording.
 */
function toggleVoiceRecognition() {
  if (
    STATE.isFetching ||
    STATE.isTranscribing ||
    STATE.isLiveActive ||
    STATE.isLiveConnecting
  ) {
    return;
  }

  if (!STATE.speechSupported) {
    setVoiceStatus(
      'error',
      'Voice recording is not supported. Please use Chrome or Edge.'
    );

    return;
  }

  if (STATE.isListening) {
    stopVoiceRecording(false);
  } else {
    startVoiceRecording();
  }
}


/**
 * Start recording from the microphone.
 */
async function startVoiceRecording() {
  if (
    STATE.isListening ||
    STATE.isTranscribing ||
    STATE.isFetching ||
    STATE.isLiveActive ||
    STATE.isLiveConnecting
  ) {
    return;
  }

  if (!navigator.onLine) {
    setVoiceStatus(
      'error',
      'You are offline. Please check your internet connection.'
    );

    scheduleVoiceStatusReset();

    return;
  }

  try {
    STATE.audioStream =
      await navigator.mediaDevices.getUserMedia({
        audio: true,
      });

    // Check again after microphone permission is granted.
    if (
      STATE.isFetching ||
      STATE.isTranscribing ||
      STATE.isListening ||
      STATE.isLiveActive
    ) {
      STATE.audioStream
        .getTracks()
        .forEach(track => track.stop());

      STATE.audioStream = null;

      return;
    }

    STATE.voiceBaseText = DOM.messageInput.value.trim();

    STATE.audioChunks = [];

    STATE.discardRecording = false;

    const mimeCandidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
      'audio/mp4',
    ];

    const selectedMime = mimeCandidates.find(type =>
      MediaRecorder.isTypeSupported(type)
    );

    STATE.mediaRecorder = selectedMime
      ? new MediaRecorder(
          STATE.audioStream,
          { mimeType: selectedMime }
        )
      : new MediaRecorder(STATE.audioStream);

    const recorder = STATE.mediaRecorder;

    recorder.ondataavailable = event => {
      if (event.data && event.data.size > 0) {
        STATE.audioChunks.push(event.data);
      }
    };

    recorder.onstop = async () => {
      const chunks = STATE.audioChunks;

      const mimeType =
        recorder.mimeType || 'audio/webm';

      STATE.audioChunks = [];

      STATE.isListening = false;

      if (STATE.audioStream) {
        STATE.audioStream
          .getTracks()
          .forEach(track => track.stop());

        STATE.audioStream = null;
      }

      resetMicButtonUI();

      if (
        STATE.discardRecording ||
        STATE.isFetching
      ) {
        STATE.discardRecording = false;

        if (!STATE.isLiveActive) {
          setOrbState('idle');
        }

        if (!STATE.isFetching && !STATE.isLiveActive) {
          setVoiceStatus('idle');
        }

        return;
      }

      if (!chunks.length) {
        setOrbState('idle');

        setVoiceStatus(
          'error',
          'No audio recorded. Please try again.'
        );

        scheduleVoiceStatusReset();

        return;
      }

      const audioBlob = new Blob(
        chunks,
        { type: mimeType }
      );

      await uploadAudioForTranscription(audioBlob);
    };

    recorder.onerror = event => {
      console.error(
        '[ZOZO] Recording error:',
        event.error
      );

      STATE.discardRecording = true;

      STATE.isListening = false;

      if (STATE.audioStream) {
        STATE.audioStream
          .getTracks()
          .forEach(track => track.stop());

        STATE.audioStream = null;
      }

      resetMicButtonUI();

      setOrbState('idle');

      setVoiceStatus(
        'error',
        'Recording failed. Please try again.'
      );

      scheduleVoiceStatusReset();
    };

    recorder.start();

    STATE.isListening = true;

    DOM.micBtn.setAttribute('aria-pressed', 'true');

    DOM.micBtn.setAttribute(
      'aria-label',
      'Stop voice input'
    );

    DOM.micBtn.title = 'Click to stop recording';

    DOM.micBtn.classList.remove('is-error');

    DOM.micBtn.classList.add('is-listening');

    DOM.micLabel.textContent = 'Stop';

    if (DOM.liveBtn) {
      DOM.liveBtn.disabled = true;
    }

    setOrbState('listening');

    setVoiceStatus(
      'listening',
      'Recording… Speak in Bengali or English'
    );

    console.log(
      '[ZOZO] Audio recording started:',
      recorder.mimeType
    );

  } catch (err) {
    console.error('[ZOZO] Microphone error:', err);

    if (STATE.audioStream) {
      STATE.audioStream
        .getTracks()
        .forEach(track => track.stop());

      STATE.audioStream = null;
    }

    STATE.isListening = false;

    resetMicButtonUI();

    setOrbState('idle');

    if (
      err.name === 'NotAllowedError' ||
      err.name === 'PermissionDeniedError'
    ) {
      setVoiceStatus(
        'error',
        'Microphone permission denied. Allow microphone access in Chrome.'
      );

    } else if (err.name === 'NotFoundError') {
      setVoiceStatus(
        'error',
        'No microphone detected. Please connect a microphone.'
      );

    } else {
      setVoiceStatus(
        'error',
        'Could not start recording. Please try again.'
      );
    }

    scheduleVoiceStatusReset();
  }
}


/**
 * Stop recording.
 * discard=true means the recording should not be uploaded.
 */
function stopVoiceRecording(discard = false) {
  STATE.discardRecording = discard;

  const recorder = STATE.mediaRecorder;

  if (recorder && recorder.state !== 'inactive') {
    recorder.stop();

  } else {
    STATE.isListening = false;

    if (STATE.audioStream) {
      STATE.audioStream
        .getTracks()
        .forEach(track => track.stop());

      STATE.audioStream = null;
    }

    resetMicButtonUI();
  }
}


/**
 * Send recorded audio to FastAPI /transcribe.
 */
async function uploadAudioForTranscription(audioBlob) {
  if (STATE.isTranscribing || STATE.isFetching) return;

  STATE.isTranscribing = true;

  DOM.micBtn.disabled = true;
  if (DOM.liveBtn) DOM.liveBtn.disabled = true;

  setOrbState('thinking');

  setVoiceStatus(
    'thinking',
    'Transcribing your voice…'
  );

  try {
    const formData = new FormData();

    let extension = 'webm';

    if (audioBlob.type.includes('ogg')) {
      extension = 'ogg';

    } else if (audioBlob.type.includes('mp4')) {
      extension = 'mp4';

    } else if (audioBlob.type.includes('wav')) {
      extension = 'wav';
    }

    formData.append(
      'audio',
      audioBlob,
      `zozo-recording.${extension}`
    );

    const response = await fetch(
      `${CONFIG.API_BASE_URL}${CONFIG.ENDPOINT_TRANSCRIBE}`,
      {
        method: 'POST',
        body: formData,
      }
    );

    if (!response.ok) {
      let detail =
        `Transcription server error (${response.status})`;

      try {
        const errorData = await response.json();

        detail = errorData.detail || detail;

      } catch {
        // Ignore invalid error response.
      }

      throw new Error(detail);
    }

    const data = await response.json();

    const transcript =
      (data.transcript || '').trim();

    if (!transcript) {
      throw new Error(
        'No speech was recognized. Please try again.'
      );
    }

    // Preserve existing text and add the new transcript.
    const combinedText = joinTranscriptParts(
      STATE.voiceBaseText,
      transcript
    );

    STATE.isApplyingTranscript = true;

    try {
      DOM.messageInput.value =
        combinedText.slice(0, CONFIG.MAX_CHARS);

    } finally {
      STATE.isApplyingTranscript = false;
    }

    syncTextareaHeight();

    updateCharCount();

    updateSendButton();

    setOrbState('idle');

    setVoiceStatus(
      'idle',
      'Transcript ready — edit or press Send'
    );

    DOM.messageInput.focus();

    const length = DOM.messageInput.value.length;

    DOM.messageInput.setSelectionRange(
      length,
      length
    );

    console.log(
      '[ZOZO] Transcription successful:',
      transcript
    );

  } catch (err) {
    console.error(
      '[ZOZO] Transcription error:',
      err
    );

    setOrbState('idle');

    setVoiceStatus(
      'error',
      err.message || 'Audio transcription failed.'
    );

    scheduleVoiceStatusReset();

  } finally {
    STATE.isTranscribing = false;

    DOM.micBtn.disabled = STATE.isFetching || STATE.isLiveActive;
    if (DOM.liveBtn) {
      DOM.liveBtn.disabled =
        STATE.isFetching || !STATE.liveSupported;
    }

    STATE.mediaRecorder = null;

    STATE.voiceBaseText = '';

    updateSendButton();
  }
}


/**
 * Reset microphone button UI.
 */
function resetMicButtonUI() {
  DOM.micBtn.setAttribute('aria-pressed', 'false');

  DOM.micBtn.setAttribute(
    'aria-label',
    'Start voice input'
  );

  DOM.micBtn.title = 'Click to record and transcribe voice';

  DOM.micBtn.classList.remove('is-listening');

  DOM.micLabel.textContent = 'Speak';

  if (DOM.liveBtn && !STATE.isTranscribing && !STATE.isFetching) {
    DOM.liveBtn.disabled = !STATE.liveSupported;
  }
}


/**
 * Reset temporary voice errors.
 */
function scheduleVoiceStatusReset() {
  if (STATE.voiceStatusResetTimer) {
    clearTimeout(STATE.voiceStatusResetTimer);
  }

  STATE.voiceStatusResetTimer = setTimeout(() => {
    STATE.voiceStatusResetTimer = null;

    if (
      !STATE.isListening &&
      !STATE.isTranscribing &&
      !STATE.isFetching &&
      !STATE.isLiveActive &&
      !STATE.isLiveConnecting
    ) {
      setVoiceStatus('idle');
    }

  }, CONFIG.VOICE_ERROR_RESET_MS);
}


/**
 * Join two transcript segments.
 */
function joinTranscriptParts(left, right) {
  const a = (left || '').trim();
  const b = (right || '').trim();

  if (!a) return b;
  if (!b) return a;

  return `${a} ${b}`;
}


/* ─────────────────────────────────────────────────────────────────────────
   13. Phase 5 — Real-Time Live Voice Streaming (WebSocket + Web Audio API)
   ───────────────────────────────────────────────────────────────────────── */

/**
 * Inline AudioWorklet processor code:
 * Resamples browser microphone audio from native AudioContext sampleRate
 * down to 16 kHz mono and encodes signed 16-bit little-endian PCM chunks.
 */
const LIVE_CAPTURE_WORKLET_CODE = `
class ZozoPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.remainder = new Float32Array(0);
    this.pos = 0;
    this.chunkSamples = 2048; // 128 ms at 16 kHz (4096 bytes)
    this.sampleQueue = new Int16Array(this.chunkSamples);
    this.queueIndex = 0;

    this.port.onmessage = event => {
      if (event.data && event.data.type === 'flush') {
        this.flush();
      }
    };
  }

  encodeQueue(count) {
    const outBuffer = new ArrayBuffer(count * 2);
    const view = new DataView(outBuffer);
    for (let i = 0; i < count; i++) {
      view.setInt16(i * 2, this.sampleQueue[i], true); // little-endian
    }
    return outBuffer;
  }

  flush() {
    if (this.remainder.length > 0) {
      const step = sampleRate / this.targetRate;
      const totalLen = this.remainder.length;
      let pos = this.pos;

      while (pos < totalLen) {
        const idx = Math.floor(pos);
        const frac = pos - idx;
        const nextIdx = idx + 1 < totalLen ? idx + 1 : idx;
        const sample =
          this.remainder[idx] + frac * (this.remainder[nextIdx] - this.remainder[idx]);
        const clamped = Math.max(-1, Math.min(1, sample));
        const int16 = clamped < 0
          ? Math.round(clamped * 32768)
          : Math.round(clamped * 32767);

        this.sampleQueue[this.queueIndex++] = int16;

        if (this.queueIndex >= this.chunkSamples) {
          const fullBuffer = this.encodeQueue(this.chunkSamples);
          this.port.postMessage(fullBuffer, [fullBuffer]);
          this.queueIndex = 0;
        }

        pos += step;
      }
    }

    let finalBuffer = null;
    if (this.queueIndex > 0) {
      finalBuffer = this.encodeQueue(this.queueIndex);
    }

    this.queueIndex = 0;
    this.remainder = new Float32Array(0);
    this.pos = 0;

    if (finalBuffer) {
      this.port.postMessage({ type: 'flushed', buffer: finalBuffer }, [finalBuffer]);
    } else {
      this.port.postMessage({ type: 'flushed', buffer: null });
    }
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) {
      return true;
    }

    const channelData = input[0];
    const combined = new Float32Array(this.remainder.length + channelData.length);
    combined.set(this.remainder, 0);
    combined.set(channelData, this.remainder.length);

    const step = sampleRate / this.targetRate;
    const totalLen = combined.length;
    let pos = this.pos;

    while (pos + 1 < totalLen) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const sample = combined[idx] + frac * (combined[idx + 1] - combined[idx]);
      const clamped = Math.max(-1, Math.min(1, sample));
      const int16 = clamped < 0
        ? Math.round(clamped * 32768)
        : Math.round(clamped * 32767);

      this.sampleQueue[this.queueIndex++] = int16;

      if (this.queueIndex >= this.chunkSamples) {
        const outBuffer = this.encodeQueue(this.chunkSamples);
        this.port.postMessage(outBuffer, [outBuffer]);
        this.queueIndex = 0;
      }

      pos += step;
    }

    const consumed = Math.min(totalLen, Math.floor(pos));
    this.remainder = combined.slice(consumed);
    this.pos = pos - consumed;

    return true;
  }
}

registerProcessor('zozo-pcm-capture', ZozoPcmCaptureProcessor);
`;


/**
 * Verify WebSocket and Web Audio API AudioWorklet support.
 */
function initLiveVoiceSupport() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;

  STATE.liveSupported = !!(
    navigator.mediaDevices?.getUserMedia &&
    window.WebSocket &&
    AudioCtx &&
    window.AudioWorkletNode
  );

  if (!DOM.liveBtn) return;

  if (!STATE.liveSupported) {
    DOM.liveBtn.disabled = true;
    DOM.liveBtn.setAttribute('aria-disabled', 'true');
    DOM.liveBtn.title = 'Real-time voice requires Chrome, Edge, or a modern browser with AudioWorklet.';
    console.warn('[ZOZO] Live Voice AudioWorklet is not supported.');
    return;
  }

  DOM.liveBtn.setAttribute('aria-disabled', 'false');
  DOM.liveBtn.title = 'Start real-time live voice conversation';
  console.log('[ZOZO] Live Voice Web Audio pipeline ready.');
}


/**
 * Toggle Live Voice conversation on or off.
 */
function toggleLiveVoice() {
  if (!STATE.liveSupported) {
    setVoiceStatus(
      'error',
      'Real-time voice is not supported in this browser.'
    );
    scheduleVoiceStatusReset();
    return;
  }

  if (STATE.isFetching || STATE.isTranscribing) {
    return;
  }

  if (STATE.isLiveActive || STATE.isLiveConnecting) {
    stopLiveSession(true);
  } else {
    startLiveSession();
  }
}


/**
 * Connect to /ws/live and start real-time 16 kHz PCM capture + 24 kHz playback.
 */
async function startLiveSession() {
  if (STATE.isLiveActive || STATE.isLiveConnecting) return;

  if (!navigator.onLine) {
    setVoiceStatus(
      'error',
      'You are offline. Please check your internet connection.'
    );
    scheduleVoiceStatusReset();
    return;
  }

  // Stop any Phase 4 recording cleanly if active
  if (STATE.isListening) {
    stopVoiceRecording(true);
  }

  const sessionId = ++STATE.liveSessionId;

  STATE.isLiveConnecting = true;
  STATE.liveUserTranscript = '';
  STATE.liveAITranscript = '';
  STATE.liveTurnComplete = true;
  STATE.liveLeftoverByte = null;

  updateLiveButtonUI('connecting');
  setInputLocked(true);
  setOrbState('thinking');
  setVoiceStatus('thinking', 'Connecting to ZOZO Live…');

  try {
    // 1. Request microphone access with echo cancellation
    const micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    if (sessionId !== STATE.liveSessionId || !STATE.isLiveConnecting) {
      micStream.getTracks().forEach(track => track.stop());
      return;
    }

    STATE.liveMicStream = micStream;

    // 2. Initialize playback AudioContext (24 kHz output)
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    STATE.livePlaybackCtx = new AudioCtx({
      sampleRate: CONFIG.LIVE_OUTPUT_SAMPLE_RATE,
    });
    if (STATE.livePlaybackCtx.state === 'suspended') {
      await STATE.livePlaybackCtx.resume();
    }

    if (sessionId !== STATE.liveSessionId || !STATE.isLiveConnecting) {
      cleanupLiveResources();
      return;
    }

    STATE.liveNextPlayTime = 0;

    // 3. Initialize capture AudioContext + AudioWorklet (16 kHz PCM encoder)
    STATE.liveCaptureCtx = new AudioCtx({
      sampleRate: CONFIG.LIVE_INPUT_SAMPLE_RATE,
    });
    if (STATE.liveCaptureCtx.state === 'suspended') {
      await STATE.liveCaptureCtx.resume();
    }

    if (sessionId !== STATE.liveSessionId || !STATE.isLiveConnecting) {
      cleanupLiveResources();
      return;
    }

    const workletBlob = new Blob(
      [LIVE_CAPTURE_WORKLET_CODE],
      { type: 'application/javascript' }
    );
    const workletUrl = URL.createObjectURL(workletBlob);

    try {
      await STATE.liveCaptureCtx.audioWorklet.addModule(workletUrl);
    } finally {
      URL.revokeObjectURL(workletUrl);
    }

    if (sessionId !== STATE.liveSessionId || !STATE.isLiveConnecting) {
      cleanupLiveResources();
      return;
    }

    // 4. Open WebSocket connection to FastAPI /ws/live
    const ws = new WebSocket(CONFIG.WS_LIVE_URL);
    ws.binaryType = 'arraybuffer';
    STATE.liveSocket = ws;

    ws.onopen = () => {
      if (
        sessionId !== STATE.liveSessionId ||
        STATE.liveSocket !== ws ||
        !STATE.isLiveConnecting
      ) {
        try {
          ws.close();
        } catch {
          // Ignore WebSocket close errors.
        }
        return;
      }

      console.log('[ZOZO] WebSocket connected to /ws/live');
    };

    ws.onmessage = event => {
      if (sessionId !== STATE.liveSessionId || STATE.liveSocket !== ws) {
        return;
      }

      if (typeof event.data === 'string') {
        handleLiveJsonEvent(event.data);
      } else if (event.data instanceof ArrayBuffer) {
        enqueueLivePcmAudio(event.data);
      }
    };

    ws.onerror = err => {
      if (sessionId !== STATE.liveSessionId || STATE.liveSocket !== ws) {
        return;
      }

      console.error('[ZOZO] Live WebSocket error:', err);
      if (STATE.isLiveActive || STATE.isLiveConnecting) {
        stopLiveSession(
          false,
          'Live connection error. Ensure FastAPI backend is running.'
        );
      }
    };

    ws.onclose = () => {
      if (sessionId !== STATE.liveSessionId || STATE.liveSocket !== ws) {
        return;
      }

      console.log('[ZOZO] Live WebSocket closed.');
      if (STATE.isLiveActive || STATE.isLiveConnecting) {
        stopLiveSession(false);
      }
    };

  } catch (err) {
    if (sessionId !== STATE.liveSessionId) {
      return;
    }

    console.error('[ZOZO] Failed to start Live session:', err);

    let msg = 'Could not start Live voice session.';
    if (
      err.name === 'NotAllowedError' ||
      err.name === 'PermissionDeniedError'
    ) {
      msg = 'Microphone permission denied. Allow microphone access in your browser.';
    } else if (err.name === 'NotFoundError') {
      msg = 'No microphone detected. Please connect a microphone.';
    }

    stopLiveSession(false, msg);
  }
}


/**
 * Connect microphone MediaStream through AudioWorkletNode into WebSocket.
 */
function startLiveMicrophoneStreaming() {
  if (
    !STATE.isLiveActive ||
    !STATE.liveCaptureCtx ||
    !STATE.liveMicStream ||
    !STATE.liveSocket
  ) {
    return;
  }

  const micSource = STATE.liveCaptureCtx.createMediaStreamSource(
    STATE.liveMicStream
  );

  const workletNode = new AudioWorkletNode(
    STATE.liveCaptureCtx,
    'zozo-pcm-capture'
  );

  // Silent sink keeps the AudioWorklet graph active without mic self-monitoring
  const silentGain = STATE.liveCaptureCtx.createGain();
  silentGain.gain.value = 0;

  workletNode.port.onmessage = event => {
    const pcmBuffer = event.data;
    if (
      STATE.isLiveActive &&
      STATE.liveSocket &&
      STATE.liveSocket.readyState === WebSocket.OPEN &&
      pcmBuffer instanceof ArrayBuffer &&
      pcmBuffer.byteLength > 0 &&
      pcmBuffer.byteLength % 2 === 0
    ) {
      STATE.liveSocket.send(pcmBuffer);
    }
  };

  micSource.connect(workletNode);
  workletNode.connect(silentGain);
  silentGain.connect(STATE.liveCaptureCtx.destination);

  STATE.liveWorkletNode = workletNode;
  console.log(
    '[ZOZO] Streaming 16 kHz mono PCM audio (capture rate:',
    STATE.liveCaptureCtx.sampleRate,
    'Hz)'
  );
}


/**
 * Flush any remaining PCM samples from the AudioWorklet before closing the socket.
 */
function flushLiveWorklet(workletNode, ws) {
  return new Promise(resolve => {
    if (
      !workletNode ||
      !ws ||
      ws.readyState !== WebSocket.OPEN
    ) {
      resolve();
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };

    const timer = setTimeout(finish, 50);

    workletNode.port.onmessage = event => {
      const data = event.data;

      if (data instanceof ArrayBuffer) {
        if (
          ws.readyState === WebSocket.OPEN &&
          data.byteLength > 0 &&
          data.byteLength % 2 === 0
        ) {
          ws.send(data);
        }
        return;
      }

      if (data && data.type === 'flushed') {
        const finalBuf = data.buffer;
        if (
          ws.readyState === WebSocket.OPEN &&
          finalBuf instanceof ArrayBuffer &&
          finalBuf.byteLength > 0 &&
          finalBuf.byteLength % 2 === 0
        ) {
          ws.send(finalBuf);
        }
        finish();
      }
    };

    try {
      workletNode.port.postMessage({ type: 'flush' });
    } catch {
      finish();
    }
  });
}


/**
 * Handle JSON status, transcript, turn_complete, and interrupted events from /ws/live.
 */
function handleLiveJsonEvent(rawText) {
  let payload;
  try {
    payload = JSON.parse(rawText);
  } catch {
    return;
  }

  const type = payload.type;

  if (type === 'status') {
    if (payload.status === 'connecting') {
      if (!STATE.isLiveConnecting) return;

      setVoiceStatus(
        'thinking',
        payload.message || 'Connecting to ZOZO Live…'
      );
    } else if (payload.status === 'connected') {
      if (
        !STATE.isLiveConnecting ||
        !STATE.liveSocket ||
        !STATE.liveMicStream
      ) {
        return;
      }

      STATE.isLiveConnecting = false;
      STATE.isLiveActive = true;

      updateLiveButtonUI('live');
      setInputLocked(false);
      startLiveMicrophoneStreaming();

      setOrbState('listening');
      setVoiceStatus(
        'listening',
        'Live — Listening in Bengali or English…'
      );
      console.log('[ZOZO] Live session active:', payload.model);
    }
    return;
  }

  if (type === 'input_transcript') {
    const chunk = payload.text || '';
    if (chunk) {
      STATE.liveUserTranscript += chunk;
      renderLiveTranscriptBubble(
        'user',
        STATE.liveUserTranscript,
        Boolean(payload.finished)
      );
    }
    if (payload.finished) {
      finalizeLiveBubble('user');
      STATE.liveUserTranscript = '';
    }
    return;
  }

  if (type === 'output_transcript') {
    // Finalize user bubble once ZOZO starts replying
    if (STATE.liveUserTranscript) {
      finalizeLiveBubble('user');
      STATE.liveUserTranscript = '';
    }

    const chunk = payload.text || '';
    if (chunk) {
      STATE.liveAITranscript += chunk;
      renderLiveTranscriptBubble(
        'ai',
        STATE.liveAITranscript,
        Boolean(payload.finished)
      );
    }
    if (payload.finished) {
      finalizeLiveBubble('ai');
      STATE.liveAITranscript = '';
    }
    return;
  }

  if (type === 'turn_complete') {
    finalizeLiveBubble('user');
    finalizeLiveBubble('ai');
    STATE.liveUserTranscript = '';
    STATE.liveAITranscript = '';
    STATE.liveTurnComplete = true;

    if (STATE.isLiveActive && STATE.liveActiveSources.size === 0) {
      setOrbState('listening');
      setVoiceStatus(
        'listening',
        'Live — Listening in Bengali or English…'
      );
    }
    return;
  }

  if (type === 'interrupted') {
    clearLivePlaybackQueue();
    finalizeLiveBubble('ai');
    STATE.liveAITranscript = '';
    STATE.liveTurnComplete = true;

    if (STATE.isLiveActive) {
      setOrbState('listening');
      setVoiceStatus(
        'listening',
        'Live — Listening in Bengali or English…'
      );
    }
    return;
  }

  if (type === 'go_away') {
    setVoiceStatus(
      'thinking',
      payload.message || 'Live session approaching time limit…'
    );
    return;
  }

  if (type === 'error') {
    stopLiveSession(
      false,
      payload.message || 'Live voice session encountered an error.'
    );
  }
}


/**
 * Decode 24 kHz 16-bit little-endian mono PCM and schedule gapless playback.
 */
function enqueueLivePcmAudio(arrayBuffer) {
  if (!STATE.isLiveActive || !STATE.livePlaybackCtx) return;

  if (STATE.livePlaybackCtx.state === 'suspended') {
    STATE.livePlaybackCtx.resume().catch(() => {});
  }

  let incoming = new Uint8Array(arrayBuffer);
  if (STATE.liveLeftoverByte !== null) {
    const merged = new Uint8Array(incoming.length + 1);
    merged[0] = STATE.liveLeftoverByte;
    merged.set(incoming, 1);
    incoming = merged;
    STATE.liveLeftoverByte = null;
  }

  if (incoming.length % 2 !== 0) {
    STATE.liveLeftoverByte = incoming[incoming.length - 1];
    incoming = incoming.subarray(0, incoming.length - 1);
  }

  const sampleCount = incoming.length / 2;
  if (sampleCount === 0) return;

  const view = new DataView(
    incoming.buffer,
    incoming.byteOffset,
    incoming.byteLength
  );
  const floatData = new Float32Array(sampleCount);

  for (let i = 0; i < sampleCount; i++) {
    const int16 = view.getInt16(i * 2, true); // little-endian
    floatData[i] = int16 / 32768.0;
  }

  const audioBuffer = STATE.livePlaybackCtx.createBuffer(
    1,
    sampleCount,
    CONFIG.LIVE_OUTPUT_SAMPLE_RATE
  );
  audioBuffer.getChannelData(0).set(floatData);

  const source = STATE.livePlaybackCtx.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(STATE.livePlaybackCtx.destination);

  const now = STATE.livePlaybackCtx.currentTime;
  if (STATE.liveNextPlayTime < now + 0.02) {
    STATE.liveNextPlayTime = now + 0.04;
  }

  STATE.liveTurnComplete = false;
  STATE.liveActiveSources.add(source);

  setOrbState('speaking');
  setVoiceStatus('speaking', 'ZOZO is speaking…');

  source.onended = () => {
    STATE.liveActiveSources.delete(source);

    if (
      STATE.isLiveActive &&
      STATE.liveActiveSources.size === 0 &&
      STATE.liveTurnComplete
    ) {
      setOrbState('listening');
      setVoiceStatus(
        'listening',
        'Live — Listening in Bengali or English…'
      );
    }
  };

  source.start(STATE.liveNextPlayTime);
  STATE.liveNextPlayTime += audioBuffer.duration;
}


/**
 * Stop any currently scheduled or playing 24 kHz audio buffers immediately.
 */
function clearLivePlaybackQueue() {
  STATE.liveActiveSources.forEach(source => {
    try {
      source.onended = null;
      source.stop();
      source.disconnect();
    } catch {
      // Ignore already stopped sources.
    }
  });
  STATE.liveActiveSources.clear();
  STATE.liveNextPlayTime = 0;
  STATE.liveLeftoverByte = null;
}


/**
 * Render or update an in-progress live transcript bubble in the chat log.
 */
function renderLiveTranscriptBubble(role, text, isFinal) {
  const cleanText = (text || '').trim();
  if (!cleanText) return;

  const bubbleId =
    role === 'user' ? 'liveUserBubble' : 'liveAIBubble';
  let article = document.getElementById(bubbleId);

  if (!article) {
    article =
      role === 'user'
        ? appendUserMessage(cleanText, true)
        : appendAIMessage(escapeHTML(cleanText).replace(/\n/g, '<br>'), true);
    article.id = bubbleId;
  } else {
    const p = article.querySelector('.message-bubble p');
    if (p) {
      p.innerHTML = escapeHTML(cleanText).replace(/\n/g, '<br>');
    }
    scrollToBottom();
  }

  if (isFinal) {
    article.removeAttribute('id');
  }
}


/**
 * Finalize an active live transcript bubble so the next turn creates a new one.
 */
function finalizeLiveBubble(role) {
  const bubbleId =
    role === 'user' ? 'liveUserBubble' : 'liveAIBubble';
  document.getElementById(bubbleId)?.removeAttribute('id');
}


/**
 * Gracefully stop the Live Voice session and clean up all audio/socket resources.
 */
function stopLiveSession(sendStopFrame = true, errorMessage = null) {
  STATE.liveSessionId++;

  const ws = STATE.liveSocket;
  const workletNode = STATE.liveWorkletNode;
  const wasActive = STATE.isLiveActive;

  STATE.liveSocket = null;
  STATE.isLiveActive = false;
  STATE.isLiveConnecting = false;

  // Stop microphone tracks immediately so no further input is captured
  if (STATE.liveMicStream) {
    STATE.liveMicStream
      .getTracks()
      .forEach(track => track.stop());
    STATE.liveMicStream = null;
  }

  finalizeLiveBubble('user');
  finalizeLiveBubble('ai');
  STATE.liveUserTranscript = '';
  STATE.liveAITranscript = '';
  STATE.liveTurnComplete = true;

  updateLiveButtonUI('idle');
  setInputLocked(false);

  if (!STATE.isListening && !STATE.isFetching) {
    setOrbState('idle');
    if (errorMessage) {
      setVoiceStatus('error', errorMessage);
      scheduleVoiceStatusReset();
    } else {
      setVoiceStatus('idle');
    }
  }

  updateSendButton();

  const closeSocketAndCleanup = () => {
    if (ws) {
      try {
        if (sendStopFrame && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'stop' }));
        }
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        if (
          ws.readyState === WebSocket.OPEN ||
          ws.readyState === WebSocket.CONNECTING
        ) {
          ws.close();
        }
      } catch {
        // Ignore WebSocket close errors.
      }
    }

    cleanupLiveResources();
  };

  if (
    sendStopFrame &&
    wasActive &&
    ws &&
    ws.readyState === WebSocket.OPEN &&
    workletNode
  ) {
    flushLiveWorklet(workletNode, ws).finally(closeSocketAndCleanup);
  } else {
    closeSocketAndCleanup();
  }
}


/**
 * Release microphone tracks, AudioWorklet nodes, and AudioContexts.
 */
function cleanupLiveResources() {
  clearLivePlaybackQueue();

  if (STATE.liveWorkletNode) {
    try {
      STATE.liveWorkletNode.port.onmessage = null;
      STATE.liveWorkletNode.disconnect();
    } catch {
      // Ignore disconnect errors.
    }
    STATE.liveWorkletNode = null;
  }

  if (STATE.liveMicStream) {
    STATE.liveMicStream
      .getTracks()
      .forEach(track => track.stop());
    STATE.liveMicStream = null;
  }

  if (STATE.liveCaptureCtx) {
    STATE.liveCaptureCtx.close().catch(() => {});
    STATE.liveCaptureCtx = null;
  }

  if (STATE.livePlaybackCtx) {
    STATE.livePlaybackCtx.close().catch(() => {});
    STATE.livePlaybackCtx = null;
  }
}


/**
 * Update Live button label and visual state.
 */
function updateLiveButtonUI(mode) {
  if (!DOM.liveBtn || !DOM.liveLabel) return;

  DOM.liveBtn.classList.remove('is-connecting', 'is-live');

  if (mode === 'connecting') {
    DOM.liveBtn.setAttribute('aria-pressed', 'false');
    DOM.liveBtn.setAttribute('aria-label', 'Connecting live voice');
    DOM.liveBtn.title = 'Connecting live voice…';
    DOM.liveBtn.classList.add('is-connecting');
    DOM.liveLabel.textContent = 'Connecting…';
  } else if (mode === 'live') {
    DOM.liveBtn.setAttribute('aria-pressed', 'true');
    DOM.liveBtn.setAttribute('aria-label', 'End live voice conversation');
    DOM.liveBtn.title = 'Click to end live voice conversation';
    DOM.liveBtn.classList.add('is-live');
    DOM.liveLabel.textContent = 'End Live';
  } else {
    DOM.liveBtn.setAttribute('aria-pressed', 'false');
    DOM.liveBtn.setAttribute('aria-label', 'Start real-time live voice conversation');
    DOM.liveBtn.title = 'Start real-time live voice conversation';
    DOM.liveLabel.textContent = 'Live';
  }
}


/* ─────────────────────────────────────────────────────────────────────────
   14. Input Helpers
   ───────────────────────────────────────────────────────────────────────── */

function clearInput() {
  STATE.isApplyingTranscript = true;

  try {
    DOM.messageInput.value = '';

  } finally {
    STATE.isApplyingTranscript = false;
  }

  STATE.voiceBaseText = '';

  syncTextareaHeight();

  updateCharCount();

  updateSendButton();
}


function updateSendButton() {
  const hasText =
    DOM.messageInput.value.trim().length > 0;

  DOM.sendBtn.disabled =
    !hasText ||
    STATE.isFetching ||
    STATE.isLiveActive ||
    STATE.isLiveConnecting;
}


function updateCharCount() {
  const len = DOM.messageInput.value.length;

  const remaining = CONFIG.MAX_CHARS - len;

  const cc = DOM.charCount;

  if (remaining <= CONFIG.WARN_CHARS) {
    cc.textContent = `${remaining}`;

    cc.classList.toggle(
      'is-warning',
      remaining > CONFIG.DANGER_CHARS
    );

    cc.classList.toggle(
      'is-danger',
      remaining <= CONFIG.DANGER_CHARS
    );

  } else {
    cc.textContent = '';

    cc.classList.remove(
      'is-warning',
      'is-danger'
    );
  }
}


function syncTextareaHeight() {
  const ta = DOM.messageInput;

  ta.style.height = 'auto';

  ta.style.height = `${ta.scrollHeight}px`;
}


function flashInput() {
  DOM.inputForm.classList.add('input-flash');

  setTimeout(() => {
    DOM.inputForm.classList.remove('input-flash');
  }, 500);
}


function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}


function escapeHTML(str) {
  const map = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  };

  return String(str).replace(
    /[&<>"']/g,
    ch => map[ch]
  );
}


/* ─────────────────────────────────────────────────────────────────────────
   15. Event Listeners
   ───────────────────────────────────────────────────────────────────────── */

function attachEventListeners() {

  // Send button / form submit
  DOM.inputForm.addEventListener('submit', event => {
    event.preventDefault();

    handleSend();
  });


  // Enter sends; Shift + Enter creates a new line
  DOM.messageInput.addEventListener('keydown', event => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey
    ) {
      event.preventDefault();

      handleSend();
    }
  });


  // Manual input changes
  DOM.messageInput.addEventListener('input', () => {
    if (
      !STATE.isApplyingTranscript &&
      STATE.isListening
    ) {
      stopVoiceRecording(true);

      setVoiceStatus(
        'idle',
        'Manual edit detected — recording stopped'
      );
    }

    syncTextareaHeight();

    updateCharCount();

    updateSendButton();
  });


  // Phase 4 Microphone button (Voice-to-Text transcription)
  DOM.micBtn.addEventListener('click', () => {
    toggleVoiceRecognition();
  });


  // Phase 5 Live Voice button (Real-time voice conversation)
  if (DOM.liveBtn) {
    DOM.liveBtn.addEventListener('click', () => {
      toggleLiveVoice();
    });
  }


  // Browser online / offline events
  window.addEventListener('online', () => {
    checkHealth();
  });


  window.addEventListener('offline', () => {
    setConnectionStatus('error');

    if (STATE.isLiveActive || STATE.isLiveConnecting) {
      stopLiveSession(
        false,
        'Internet connection lost — live session ended.'
      );
    }

    if (STATE.isListening) {
      stopVoiceRecording(true);

      setVoiceStatus(
        'error',
        'Internet connection lost — recording stopped.'
      );

      scheduleVoiceStatusReset();
    }
  });


  // Cleanup on page unload
  window.addEventListener('beforeunload', () => {
    STATE.currentAbortController?.abort();

    if (STATE.isLiveActive || STATE.isLiveConnecting) {
      stopLiveSession(true);
    }

    if (STATE.isListening) {
      stopVoiceRecording(true);
    }

    if (STATE.healthPollId) {
      clearInterval(STATE.healthPollId);
    }

    if (STATE.voiceStatusResetTimer) {
      clearTimeout(STATE.voiceStatusResetTimer);
    }

    if (STATE.audioStream) {
      STATE.audioStream
        .getTracks()
        .forEach(track => track.stop());
    }
  });
}


/* ─────────────────────────────────────────────────────────────────────────
   16. Boot
   ───────────────────────────────────────────────────────────────────────── */

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);

} else {
  init();
}