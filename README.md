# Akeno

Akeno es una asistente web local para Windows. Usa Ollama para conversar y redactar, y ofrece herramientas de búsqueda web, resumen de videos con subtítulos accesibles y exportación de borradores.

## Requisitos

- Windows PowerShell 5.1 o posterior.
- Ollama instalado y en ejecución.
- Un modelo de texto descargado en Ollama; por defecto se usa `llama3.2`.
- Conexión a Internet para investigar la web o consultar páginas de YouTube.

## Iniciar

1. En Ollama, descarga el modelo predeterminado:

   ```powershell
   ollama pull llama3.2
   ```

2. Desde esta carpeta, inicia el servidor local:

   ```powershell
   .\start.ps1
   ```

3. Abre <http://127.0.0.1:8787/>. Deja abierta la ventana de PowerShell mientras uses Akeno; `Ctrl+C` detiene el servidor.

Si prefieres otro modelo, configúralo en esa ventana antes de iniciar:

```powershell
$env:AKENO_OLLAMA_MODEL = "qwen2.5:7b"
.\start.ps1
```

Para cambiar la dirección de Ollama, define `AKENO_OLLAMA_URL` antes de iniciar, por ejemplo `http://127.0.0.1:11434`.

## Qué hace

- Conversación en español con un modelo local. El historial vive en la pestaña actual y no se guarda en el servidor.
- Investigación con resultados de Bing, fragmentos y enlaces para comprobar las fuentes. El resumen se limita a la información que esos fragmentos muestran; no sustituye leer los artículos.
- Resumen de videos de YouTube cuando hay subtítulos públicos accesibles. Si no existen o el formato no es compatible, Akeno lo indica en vez de inventar una transcripción.
- Descarga de presentaciones HTML, documentos Markdown, guiones de video e ilustraciones SVG sencillas.
- Exportación opcional del guion como storyboard de texto en WebM, si el navegador admite `MediaRecorder`.

## Límites importantes

Ollama ejecuta modelos de texto; por sí solo no genera imágenes fotorrealistas ni videos cinematográficos. El SVG es una tarjeta vectorial editable y el WebM exportado es un storyboard con texto, sin voz ni escenas generadas. Para generación visual avanzada se necesitaría integrar un modelo o servicio específico adicional.

Las búsquedas envían la consulta al buscador público Bing, y los resúmenes de YouTube solicitan páginas/subtítulos a YouTube. Las conversaciones y borradores se procesan con el Ollama local configurado. No se requiere una clave API.
