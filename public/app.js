const views = ['chat', 'research', 'youtube', 'create'];
const viewTitles = {
  chat: 'Conversación',
  research: 'Investigar la web',
  youtube: 'Resumir YouTube',
  create: 'Crear contenido'
};
const chatHistory = [];
let latestArtifact = { kind: '', prompt: '', answer: '' };
let toastTimer;

const byId = (id) => document.getElementById(id);

async function requestJson(path, data) {
  const options = data
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
    : {};
  const response = await fetch(path, options);
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error('El servidor devolvió una respuesta que no se pudo leer.');
  }
  if (!response.ok || result.error) {
    throw new Error(result.error || `La solicitud falló (${response.status}).`);
  }
  return result;
}

function showToast(message) {
  const toast = byId('toast');
  toast.textContent = message;
  toast.classList.add('visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 5200);
}

function setBusy(form, busy, pendingText) {
  const button = form.querySelector('button[type="submit"]');
  if (!button) return;
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.textContent = pendingText;
  } else {
    button.textContent = button.dataset.originalText || button.textContent;
  }
  button.disabled = busy;
}

function addMessage(role, text) {
  const message = document.createElement('article');
  message.className = `message ${role}`;
  const mark = document.createElement('span');
  mark.className = 'message-mark';
  mark.textContent = role === 'assistant' ? 'A' : 'T';
  const content = document.createElement('div');
  content.className = 'message-text';
  content.textContent = text;
  message.append(mark, content);
  byId('chat-log').append(message);
  message.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function refreshStatus() {
  const pill = byId('status-pill');
  const label = byId('status-label');
  try {
    const status = await requestJson('/api/status');
    if (!status.ollama) {
      pill.classList.add('error');
      label.textContent = status.detail ? 'Ollama no está activo' : 'No se pudo revisar Ollama';
      return;
    }
    if (!status.modelAvailable) {
      pill.classList.add('error');
      label.textContent = `Falta el modelo ${status.model}`;
      return;
    }
    pill.classList.add('ready');
    label.textContent = `Modelo local · ${status.model}`;
  } catch {
    pill.classList.add('error');
    label.textContent = 'No se pudo revisar Ollama';
  }
}

function activateView(name) {
  if (!views.includes(name)) return;
  document.querySelectorAll('.view').forEach((view) => view.classList.remove('active'));
  byId(`view-${name}`).classList.add('active');
  document.querySelectorAll('.nav-item').forEach((button) => {
    const active = button.dataset.view === name;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  byId('section-name').textContent = viewTitles[name];
  if (name === 'chat') byId('chat-input').focus();
}

document.querySelectorAll('.nav-item').forEach((button) => {
  button.addEventListener('click', () => activateView(button.dataset.view));
});

document.querySelectorAll('.suggestion').forEach((button) => {
  button.addEventListener('click', () => {
    byId('chat-input').value = button.dataset.prompt;
    byId('chat-input').focus();
  });
});

byId('chat-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const input = byId('chat-input');
  const message = input.value.trim();
  if (!message) return;
  input.value = '';
  byId('welcome').hidden = true;
  addMessage('user', message);
  setBusy(form, true, 'Pensando…');
  try {
    const result = await requestJson('/api/chat', { message, history: chatHistory });
    chatHistory.push({ role: 'user', content: message }, { role: 'assistant', content: result.answer });
    addMessage('assistant', result.answer);
  } catch (error) {
    addMessage('assistant', `No pude completar la respuesta. ${error.message}`);
  } finally {
    setBusy(form, false);
    input.focus();
  }
});

function showTextResult(container, title, text, sourceItems = []) {
  container.replaceChildren();
  container.hidden = false;
  const heading = document.createElement('h2');
  heading.textContent = title;
  const answer = document.createElement('div');
  answer.className = 'result-copy';
  answer.textContent = text;
  container.append(heading, answer);
  if (sourceItems.length) {
    const sources = document.createElement('div');
    sources.className = 'source-list';
    sourceItems.forEach((source, index) => {
      const link = document.createElement('a');
      link.className = 'source-item';
      link.href = source.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const titleText = document.createElement('strong');
      titleText.textContent = `[${index + 1}] ${source.title}`;
      const snippet = document.createElement('span');
      snippet.textContent = source.snippet || 'El buscador no incluyó un fragmento para este resultado.';
      const url = document.createElement('small');
      url.textContent = source.url;
      link.append(titleText, snippet, url);
      sources.append(link);
    });
    container.append(sources);
  }
}

byId('research-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  setBusy(form, true, 'Buscando…');
  byId('research-result').hidden = true;
  try {
    const result = await requestJson('/api/research', { query: byId('research-input').value.trim() });
    showTextResult(byId('research-result'), 'Lo que encontré', result.answer, result.sources);
  } catch (error) {
    showTextResult(byId('research-result'), 'No pude completar la investigación', error.message);
  } finally {
    setBusy(form, false);
  }
});

byId('youtube-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  setBusy(form, true, 'Leyendo subtítulos…');
  byId('youtube-result').hidden = true;
  try {
    const result = await requestJson('/api/youtube', { url: byId('youtube-input').value.trim() });
    showTextResult(byId('youtube-result'), 'Resumen del video', result.answer);
    const link = document.createElement('a');
    link.className = 'source-item';
    link.href = result.videoUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const title = document.createElement('strong');
    title.textContent = 'Abrir video original ↗';
    link.append(title);
    byId('youtube-result').append(link);
  } catch (error) {
    showTextResult(byId('youtube-result'), 'No pude resumir este video', error.message);
  } finally {
    setBusy(form, false);
  }
});

const creationNotes = {
  presentacion: 'Exportaré una presentación HTML que puedes abrir en el navegador.',
  documento: 'Descargarás un documento Markdown que puedes editar.',
  guion: 'El guion puede convertirse en un video sencillo de escenas con texto.',
  imagen: 'Crearé un concepto visual y una tarjeta SVG editable; no es una imagen fotorrealista.'
};

byId('create-kind').addEventListener('change', (event) => {
  byId('creation-note').textContent = creationNotes[event.target.value];
  byId('preview-button').hidden = event.target.value !== 'presentacion';
  byId('video-button').hidden = event.target.value !== 'guion';
});

byId('create-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const kind = byId('create-kind').value;
  const prompt = byId('create-input').value.trim();
  setBusy(form, true, 'Creando…');
  byId('create-result').hidden = true;
  try {
    const result = await requestJson('/api/create', { kind, prompt });
    latestArtifact = { kind, prompt, answer: result.answer };
    byId('create-output').textContent = result.answer;
    byId('preview-button').hidden = kind !== 'presentacion';
    byId('video-button').hidden = kind !== 'guion';
    byId('create-result').hidden = false;
  } catch (error) {
    showToast(`No pude crear el borrador. ${error.message}`);
  } finally {
    setBusy(form, false);
  }
});

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function markdownFragment(markdown) {
  const lines = markdown.split(/\r?\n/);
  const html = [];
  let inList = false;
  const endList = () => {
    if (inList) html.push('</ul>');
    inList = false;
  };
  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      endList();
      return;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    const bullet = /^[-*]\s+(.+)$/.exec(trimmed);
    if (heading) {
      endList();
      const level = Math.min(heading[1].length + 1, 4);
      html.push(`<h${level}>${escapeHtml(heading[2])}</h${level}>`);
    } else if (bullet) {
      if (!inList) html.push('<ul>');
      inList = true;
      html.push(`<li>${escapeHtml(bullet[1])}</li>`);
    } else {
      endList();
      html.push(`<p>${escapeHtml(trimmed)}</p>`);
    }
  });
  endList();
  return html.join('\n');
}

function presentationHtml(markdown) {
  const slides = markdown.split(/^\s*---\s*$/m).map((slide) => slide.trim()).filter(Boolean);
  const sections = slides.map((slide, index) => `
    <section class="slide">
      <div class="slide-count">${String(index + 1).padStart(2, '0')} / ${String(slides.length).padStart(2, '0')}</div>
      <div class="slide-content">${markdownFragment(slide)}</div>
      <div class="slide-footer">AKENO · PRESENTACIÓN</div>
    </section>`).join('\n');
  return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Presentación de Akeno</title>
  <style>
    *{box-sizing:border-box}body{margin:0;background:#100d17;color:#f5eef9;font-family:Segoe UI,Arial,sans-serif}
    .slide{position:relative;width:min(100vw,1280px);min-height:min(56.25vw,720px);margin:24px auto;padding:10% 12%;display:flex;flex-direction:column;justify-content:center;overflow:hidden;border:1px solid #554366;border-radius:20px;background:radial-gradient(ellipse at 87% 8%,#553c7155,transparent 50%),linear-gradient(140deg,#21172c,#171321 68%,#1d1828);box-shadow:0 20px 70px #0005}
    .slide:before{content:"";position:absolute;inset:auto -12% -40% 42%;height:90%;transform:rotate(-17deg);border:1px solid #c09af82b;border-radius:50%}
    .slide-count,.slide-footer{position:absolute;color:#c09af8;font-size:12px;letter-spacing:.18em}
    .slide-count{top:36px;left:45px}.slide-footer{right:45px;bottom:36px}
    .slide-content{position:relative;z-index:1}.slide h2{margin:0 0 30px;font-size:clamp(28px,5vw,60px);line-height:1.12;letter-spacing:-.04em}
    .slide h3,.slide h4{margin:18px 0;font-size:clamp(21px,3vw,34px);color:#d8baff}
    .slide p,.slide li{max-width:900px;color:#d9d2e0;font-size:clamp(16px,2.1vw,25px);line-height:1.65}
    .slide ul{padding-left:1.2em}.slide li{padding-left:.2em;margin:9px 0}
    @media(max-width:600px){.slide{min-height:75vh;margin:12px;padding:18% 9%;border-radius:12px}.slide-count{top:20px;left:22px}.slide-footer{right:22px;bottom:20px}}
    @media print{body{background:white}.slide{width:100%;height:100vh;min-height:0;margin:0;border:0;border-radius:0;box-shadow:none;page-break-after:always}}
  </style><body>${sections}</body></html>`;
}

function xmlEscape(text) {
  return text.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
  })[character]);
}

function imageSvg(prompt, answer) {
  const title = prompt.trim().replace(/\s+/g, ' ').slice(0, 72) || 'Una nueva idea';
  const summary = answer.trim().replace(/\s+/g, ' ').slice(0, 125) || 'Concepto visual original';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800" role="img" aria-labelledby="title description">
  <title id="title">${xmlEscape(title)}</title><desc id="description">${xmlEscape(summary)}</desc>
  <defs><linearGradient id="background" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#151022"/><stop offset="1" stop-color="#422858"/></linearGradient><radialGradient id="glow"><stop stop-color="#bd92f4" stop-opacity=".48"/><stop offset="1" stop-color="#bd92f4" stop-opacity="0"/></radialGradient></defs>
  <rect width="1200" height="800" rx="38" fill="url(#background)"/><circle cx="920" cy="210" r="290" fill="url(#glow)"/>
  <path d="M715 130c150-115 340-40 370 95s-85 242-8 370" fill="none" stroke="#d7bbff" stroke-opacity=".35" stroke-width="2"/>
  <path d="M770 100c195-70 310 36 311 156s-95 198-50 330" fill="none" stroke="#d7bbff" stroke-opacity=".18" stroke-width="2"/>
  <rect x="92" y="106" width="43" height="3" rx="2" fill="#d3b7ff"/><text x="153" y="113" fill="#d3b7ff" font-family="Segoe UI,Arial,sans-serif" font-size="16" letter-spacing="5">AKENO · CONCEPTO VISUAL</text>
  <text x="92" y="355" fill="#f3eff8" font-family="Segoe UI,Arial,sans-serif" font-size="58" font-weight="600">${xmlEscape(title.slice(0, 36))}</text>
  <text x="95" y="418" fill="#c7b9d1" font-family="Segoe UI,Arial,sans-serif" font-size="22">${xmlEscape(summary.slice(0, 80))}</text>
  <text x="95" y="706" fill="#a49caf" font-family="Segoe UI,Arial,sans-serif" font-size="14" letter-spacing="2">GRÁFICO VECTORIAL EDITABLE · NO ES UNA IMAGEN FOTORREALISTA</text>
</svg>`;
}

function artifactDetails() {
  switch (latestArtifact.kind) {
    case 'presentacion':
      return { file: 'presentacion-akeno.html', mime: 'text/html;charset=utf-8', content: presentationHtml(latestArtifact.answer) };
    case 'imagen':
      return { file: 'concepto-visual-akeno.svg', mime: 'image/svg+xml;charset=utf-8', content: imageSvg(latestArtifact.prompt, latestArtifact.answer) };
    case 'guion':
      return { file: 'guion-de-video-akeno.md', mime: 'text/markdown;charset=utf-8', content: latestArtifact.answer };
    default:
      return { file: 'documento-akeno.md', mime: 'text/markdown;charset=utf-8', content: latestArtifact.answer };
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

byId('download-button').addEventListener('click', () => {
  if (!latestArtifact.answer) return;
  const artifact = artifactDetails();
  downloadBlob(new Blob([artifact.content], { type: artifact.mime }), artifact.file);
});

byId('preview-button').addEventListener('click', () => {
  if (latestArtifact.kind !== 'presentacion' || !latestArtifact.answer) return;
  const blob = new Blob([presentationHtml(latestArtifact.answer)], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener,noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
});

function wrapCanvasText(context, text, maxWidth) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  words.forEach((word) => {
    const candidate = line ? `${line} ${word}` : word;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  });
  if (line) lines.push(line);
  return lines;
}

function renderVideoFrame(context, title, paragraphs, index, total) {
  const canvas = context.canvas;
  const gradient = context.createLinearGradient(0, 0, canvas.width, canvas.height);
  gradient.addColorStop(0, '#151022');
  gradient.addColorStop(1, '#422858');
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#d3b7ff';
  context.fillRect(112, 115, 40, 4);
  context.font = '600 19px Segoe UI, sans-serif';
  context.letterSpacing = '3px';
  context.fillText('AKENO · STORYBOARD', 170, 123);
  context.letterSpacing = '0px';
  context.textAlign = 'right';
  context.fillStyle = '#b7a6c5';
  context.font = '18px Segoe UI, sans-serif';
  context.fillText(`${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`, 1080, 123);
  context.textAlign = 'left';

  context.fillStyle = '#f3eff8';
  context.font = '600 52px Segoe UI, sans-serif';
  const headingLines = wrapCanvasText(context, title, 960).slice(0, 2);
  let y = 280;
  headingLines.forEach((line) => {
    context.fillText(line, 112, y);
    y += 68;
  });
  y += 46;
  context.fillStyle = '#d9d2e0';
  context.font = '26px Segoe UI, sans-serif';
  paragraphs.forEach((paragraph) => {
    const wrapped = wrapCanvasText(context, paragraph, 960);
    wrapped.slice(0, 3).forEach((line) => {
      if (y < 610) {
        context.fillText(line, 112, y);
        y += 41;
      }
    });
    y += 17;
  });
  context.fillStyle = '#a49caf';
  context.font = '16px Segoe UI, sans-serif';
  context.fillText('VIDEO DE STORYBOARD · SIN NARRACIÓN NI IMÁGENES GENERADAS', 112, 680);
}

function exportStoryboard() {
  if (!latestArtifact.answer) return;
  if (!HTMLCanvasElement.prototype.captureStream || !window.MediaRecorder) {
    showToast('Este navegador no permite grabar el storyboard. Puedes descargar el guion en Markdown.');
    return;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 720;
  const context = canvas.getContext('2d');
  if (!context) {
    showToast('No se pudo preparar el lienzo del video.');
    return;
  }

  const chunks = [];
  const mimeType = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
  if (!mimeType) {
    showToast('Este navegador no ofrece un formato WebM compatible para la grabación.');
    return;
  }

  const sections = latestArtifact.answer.split(/^\s*---\s*$/m).map((part) => part.trim()).filter(Boolean);
  const frames = (sections.length ? sections : latestArtifact.answer.split(/\n\s*\n/))
    .filter(Boolean)
    .slice(0, 6)
    .map((section, index) => {
      const lines = section.split(/\r?\n/).map((line) => line.replace(/^#{1,4}\s*/, '').replace(/^[-*]\s*/, '').trim()).filter(Boolean);
      return { title: lines[0] || `Escena ${index + 1}`, paragraphs: lines.slice(1, 5) };
    });
  if (!frames.length) {
    showToast('El guion no contiene escenas para exportar.');
    return;
  }

  let recorder;
  try {
    recorder = new MediaRecorder(canvas.captureStream(24), { mimeType });
  } catch (error) {
    showToast(`No se pudo iniciar la grabación. ${error.message}`);
    return;
  }

  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size) chunks.push(event.data);
  });
  recorder.addEventListener('stop', () => {
    downloadBlob(new Blob(chunks, { type: mimeType }), 'storyboard-akeno.webm');
    showToast('Storyboard exportado. Es un video visual de texto, sin voz ni imágenes generadas.');
  }, { once: true });

  const frameDuration = 2400;
  const startedAt = performance.now();
  try {
    recorder.start();
    const draw = () => {
      const elapsed = performance.now() - startedAt;
      const frameIndex = Math.min(Math.floor(elapsed / frameDuration), frames.length - 1);
      renderVideoFrame(context, frames[frameIndex].title, frames[frameIndex].paragraphs, frameIndex, frames.length);
      if (elapsed < frames.length * frameDuration) {
        requestAnimationFrame(draw);
      } else {
        recorder.stop();
      }
    };
    draw();
  } catch (error) {
    if (recorder.state === 'recording') recorder.stop();
    showToast(`No se pudo exportar el video. ${error.message}`);
  }
}

byId('video-button').addEventListener('click', exportStoryboard);
refreshStatus();
