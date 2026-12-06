$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$PublicRoot = Join-Path $Root 'public'
$Port = 8787
$OllamaUrl = $env:AKENO_OLLAMA_URL
$OllamaModel = $env:AKENO_OLLAMA_MODEL

if ([string]::IsNullOrWhiteSpace($OllamaUrl)) { $OllamaUrl = 'http://127.0.0.1:11434' }
if ([string]::IsNullOrWhiteSpace($OllamaModel)) { $OllamaModel = 'llama3.2' }
$OllamaUrl = $OllamaUrl.TrimEnd('/')

function Send-Response {
    param(
        [System.Net.HttpListenerResponse]$Response,
        [int]$StatusCode,
        [string]$ContentType,
        [byte[]]$Body
    )
    $Response.StatusCode = $StatusCode
    $Response.ContentType = $ContentType
    $Response.ContentLength64 = $Body.Length
    $Response.Headers['X-Content-Type-Options'] = 'nosniff'
    $Response.Headers['X-Frame-Options'] = 'DENY'
    $Response.Headers['Content-Security-Policy'] = "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' blob: data:; connect-src 'self'; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'"
    $Response.Headers['Cache-Control'] = 'no-store'
    $Response.OutputStream.Write($Body, 0, $Body.Length)
    $Response.Close()
}

function Send-Json {
    param([System.Net.HttpListenerResponse]$Response, [int]$StatusCode, $Value)
    $json = ConvertTo-Json -InputObject $Value -Depth 12
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    Send-Response -Response $Response -StatusCode $StatusCode -ContentType 'application/json; charset=utf-8' -Body $bytes
}

function Read-RequestJson {
    param([System.Net.HttpListenerRequest]$Request)
    if ($Request.ContentLength64 -gt 262144) { throw 'La solicitud excede el limite de 256 KB.' }
    $reader = New-Object System.IO.StreamReader($Request.InputStream, $Request.ContentEncoding)
    try { $raw = $reader.ReadToEnd() } finally { $reader.Dispose() }
    if ([string]::IsNullOrWhiteSpace($raw)) { throw 'El cuerpo de la solicitud esta vacio.' }
    return ($raw | ConvertFrom-Json)
}

function Get-OllamaReply {
    param([object[]]$Messages)
    $payload = @{
        model = $OllamaModel
        messages = $Messages
        stream = $false
        options = @{ temperature = 0.65 }
    } | ConvertTo-Json -Depth 12

    try {
        $result = Invoke-RestMethod -Uri "$OllamaUrl/api/chat" -Method Post -ContentType 'application/json' -Body $payload -TimeoutSec 300
    } catch {
        throw "No se pudo consultar Ollama en $OllamaUrl. Confirma que Ollama este instalado y activo, que el modelo '$OllamaModel' exista (ollama pull $OllamaModel) y vuelve a intentar. Detalle: $($_.Exception.Message)"
    }

    if ([string]::IsNullOrWhiteSpace($result.message.content)) { throw 'Ollama devolvio una respuesta vacia.' }
    return [string]$result.message.content
}

function Get-SearchResults {
    param([string]$Query)
    $encoded = [uri]::EscapeDataString($Query)
    try {
        $page = Invoke-WebRequest -UseBasicParsing -Uri "https://www.bing.com/search?q=$encoded" -TimeoutSec 25 -Headers @{ 'User-Agent' = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Akeno/1.0' }
    } catch {
        throw "No se pudo consultar Bing. Comprueba tu conexion a internet. Detalle: $($_.Exception.Message)"
    }

    $html = [string]$page.Content
    $results = @()

    foreach ($resultBlock in [regex]::Matches($html, '(?is)<li[^>]*class="[^"]*\bb_algo\b[^"]*"[^>]*>.*?</li>')) {
        if ($results.Count -ge 6) { break }
        $block = $resultBlock.Value
        $match = [regex]::Match($block, '(?is)<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>(.*?)</a>')
        if (-not $match.Success) { continue }
        $url = [System.Net.WebUtility]::HtmlDecode($match.Groups[1].Value)
        if ($url -match '^(?i)https?://(?:www\.)?bing\.com/ck/a\?[^#]*?[&?]u=a1([^&]+)') {
            $encodedUrl = $Matches[1].Replace('-', '+').Replace('_', '/')
            switch ($encodedUrl.Length % 4) {
                2 { $encodedUrl += '==' }
                3 { $encodedUrl += '=' }
            }
            try {
                $decodedBytes = [Convert]::FromBase64String($encodedUrl)
                $url = [System.Text.Encoding]::UTF8.GetString($decodedBytes)
            } catch { continue }
        }
        try {
            $parsedUrl = [uri]$url
            if ($parsedUrl.Scheme -notin @('http', 'https')) { continue }
        } catch { continue }

        $titleText = $match.Groups[2].Value -replace '<[^>]+>', ' '
        $titleText = $titleText -replace '\s+', ' '
        $title = [System.Net.WebUtility]::HtmlDecode($titleText.Trim())
        $snippetMatch = [regex]::Match($block, '(?is)<p[^>]*>(.*?)</p>')
        $snippet = ''
        if ($snippetMatch.Success) {
            $snippetText = $snippetMatch.Groups[1].Value -replace '<[^>]+>', ' '
            $snippetText = $snippetText -replace '\s+', ' '
            $snippet = [System.Net.WebUtility]::HtmlDecode($snippetText.Trim())
        }
        if ($title) {
            $results += [pscustomobject]@{ title = $title; url = $url; snippet = $snippet }
        }
    }
    if ($results.Count -eq 0) { throw 'Bing no devolvio resultados legibles. Intenta reformular la consulta.' }
    return ,$results
}

function Get-VideoTranscript {
    param([string]$VideoUrl)
    $videoId = $null
    if ($VideoUrl -match '^(?i)https?://(?:www\.)?youtube\.com/watch\?(?:.*?&)?v=([A-Za-z0-9_-]{11})(?:[&#]|$)') {
        $videoId = $Matches[1]
    } elseif ($VideoUrl -match '^(?i)https?://youtu\.be/([A-Za-z0-9_-]{11})(?:[?&#/]|$)') {
        $videoId = $Matches[1]
    } elseif ($VideoUrl -match '^(?i)https?://(?:www\.)?youtube\.com/shorts/([A-Za-z0-9_-]{11})(?:[?&#/]|$)') {
        $videoId = $Matches[1]
    }
    if (-not $videoId) { throw 'Pega un enlace valido de YouTube (video, Short o youtu.be).' }

    try {
        $watchPage = Invoke-WebRequest -UseBasicParsing -Uri "https://www.youtube.com/watch?v=$videoId" -TimeoutSec 25 -Headers @{ 'User-Agent' = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Akeno/1.0' }
    } catch {
        throw "No se pudo abrir el video de YouTube. Detalle: $($_.Exception.Message)"
    }

    $captionMatch = [regex]::Match([string]$watchPage.Content, '(?is)"captionTracks"\s*:\s*\[\s*\{.*?"baseUrl"\s*:\s*"([^"]+)"')
    if (-not $captionMatch.Success) {
        throw 'No encontre subtitulos publicos en este video. Si tienes la transcripcion, pegala en el modo Conversacion para resumirla.'
    }

    $captionUrl = $captionMatch.Groups[1].Value.Replace('\u0026', '&')
    $captionUrl = [System.Net.WebUtility]::HtmlDecode($captionUrl)
    if ($captionUrl -notmatch '^https://www\.youtube\.com/api/timedtext\?') {
        throw 'YouTube devolvio una pista de subtitulos con un formato no compatible.'
    }
    try {
        $captionResponse = Invoke-WebRequest -UseBasicParsing -Uri $captionUrl -TimeoutSec 25 -Headers @{ 'User-Agent' = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Akeno/1.0' }
    } catch {
        throw "No se pudo descargar la transcripcion del video. Detalle: $($_.Exception.Message)"
    }

    try { [xml]$captionXml = [string]$captionResponse.Content } catch { throw 'La transcripcion del video no tiene un formato que pueda leer.' }
    $lines = @()
    foreach ($node in $captionXml.SelectNodes('//text')) {
        $line = [System.Net.WebUtility]::HtmlDecode($node.InnerText).Trim()
        if ($line) { $lines += $line }
    }
    $transcript = ($lines -join ' ') -replace '\s+', ' '
    if ([string]::IsNullOrWhiteSpace($transcript)) { throw 'El video tiene una pista de subtitulos vacia.' }
    if ($transcript.Length -gt 24000) { $transcript = $transcript.Substring(0, 24000) }
    return @{ videoId = $videoId; transcript = $transcript }
}

function Handle-ApiRequest {
    param([System.Net.HttpListenerContext]$Context)
    $request = $Context.Request
    $response = $Context.Response
    $path = $request.Url.AbsolutePath
    $origin = $request.Headers['Origin']

    if ($origin -and $origin -ne "http://127.0.0.1:$Port") {
        return (Send-Json -Response $response -StatusCode 403 -Value @{ error = 'Origen no permitido.' })
    }

    if ($request.HttpMethod -eq 'GET' -and $path -eq '/api/status') {
        try {
            $tags = Invoke-RestMethod -Uri "$OllamaUrl/api/tags" -TimeoutSec 5
            $models = @($tags.models | ForEach-Object { $_.name })
            return (Send-Json -Response $response -StatusCode 200 -Value @{
                ollama = $true
                model = $OllamaModel
                modelAvailable = ($models -contains $OllamaModel) -or ($models | Where-Object { $_ -like "$OllamaModel`:*" }).Count -gt 0
                models = $models
            })
        } catch {
            return (Send-Json -Response $response -StatusCode 200 -Value @{ ollama = $false; model = $OllamaModel; detail = $_.Exception.Message })
        }
    }

    if ($request.HttpMethod -ne 'POST') {
        return (Send-Json -Response $response -StatusCode 405 -Value @{ error = 'Metodo HTTP no permitido.' })
    }
    if ($request.ContentType -notlike 'application/json*') {
        return (Send-Json -Response $response -StatusCode 415 -Value @{ error = 'El contenido debe enviarse como JSON.' })
    }

    $data = Read-RequestJson -Request $request
    switch ($path) {
        '/api/chat' {
            $message = [string]$data.message
            if ([string]::IsNullOrWhiteSpace($message)) { throw 'Escribe un mensaje antes de enviarlo.' }
            if ($message.Length -gt 12000) { throw 'El mensaje no puede superar los 12,000 caracteres.' }
            $messages = @(
                @{ role = 'system'; content = 'Eres Akeno, una asistente original, calida, elegante, ingeniosa y segura. Hablas en el idioma del usuario. Eres honesta sobre tus limites, nunca inventas hechos ni afirmas haber realizado acciones externas. No imites personajes, dialogos ni voces existentes. Responde con claridad y utilidad.' }
            )
            foreach ($item in @($data.history | Select-Object -Last 8)) {
                if ($item.role -in @('user', 'assistant') -and -not [string]::IsNullOrWhiteSpace([string]$item.content)) {
                    $messages += @{ role = [string]$item.role; content = ([string]$item.content).Substring(0, [Math]::Min(4000, ([string]$item.content).Length)) }
                }
            }
            $messages += @{ role = 'user'; content = $message }
            return (Send-Json -Response $response -StatusCode 200 -Value @{ answer = (Get-OllamaReply -Messages $messages) })
        }
        '/api/research' {
            $query = [string]$data.query
            if ([string]::IsNullOrWhiteSpace($query)) { throw 'Escribe un tema para investigar.' }
            if ($query.Length -gt 500) { throw 'La consulta de investigacion es demasiado larga.' }
            $results = Get-SearchResults -Query $query
            $sourceText = ($results | ForEach-Object { "[$($_.title)]`nURL: $($_.url)`nFragmento del buscador: $($_.snippet)" }) -join "`n`n"
            $prompt = "Investiga este tema usando SOLO los resultados y fragmentos proporcionados: $query`n`nDistingue hechos de incertidumbres, evita afirmaciones que los fragmentos no respalden y cita las fuentes con [1], [2], etc. Indica si la evidencia disponible es limitada.`n`nRESULTADOS:`n$sourceText"
            $answer = Get-OllamaReply -Messages @(
                @{ role = 'system'; content = 'Eres una asistente de investigacion cuidadosa. No inventes datos, no presentes fragmentos de buscador como si hubieras leido articulos completos y cita las fuentes numeradas que recibes. Responde en espanol.' },
                @{ role = 'user'; content = $prompt }
            )
            return (Send-Json -Response $response -StatusCode 200 -Value @{ answer = $answer; sources = $results })
        }
        '/api/youtube' {
            $video = Get-VideoTranscript -VideoUrl ([string]$data.url)
            $prompt = "Resume este video de YouTube en espanol. Incluye: resumen breve, ideas clave en viñetas y conclusiones. No inventes contenido. Si el fragmento termina antes de completar una idea, indicalo. Transcripcion:`n$($video.transcript)"
            $answer = Get-OllamaReply -Messages @(
                @{ role = 'system'; content = 'Eres una asistente que resume videos basandose exclusivamente en su transcripcion. Separa las ideas principales de cualquier incertidumbre.' },
                @{ role = 'user'; content = $prompt }
            )
            return (Send-Json -Response $response -StatusCode 200 -Value @{ answer = $answer; videoUrl = "https://www.youtube.com/watch?v=$($video.videoId)" })
        }
        '/api/create' {
            $kind = [string]$data.kind
            $promptText = [string]$data.prompt
            if ([string]::IsNullOrWhiteSpace($promptText)) { throw 'Describe que quieres crear.' }
            if ($promptText.Length -gt 4000) { throw 'La descripcion no puede superar los 4,000 caracteres.' }
            $instructions = switch ($kind) {
                'presentacion' { 'Crea el contenido de una presentacion en espanol de 5 a 7 diapositivas. Cada diapositiva debe tener un titulo claro, de 2 a 4 viñetas breves y separarse de la siguiente con una linea que contenga solo ---. Termina con una diapositiva de cierre.' }
                'documento' { 'Redacta un documento claro y bien organizado en espanol con titulo, secciones y conclusion. Usa Markdown.' }
                'guion' { 'Crea en espanol un guion de video original con narracion, escenas numeradas, indicaciones visuales y duracion estimada. No afirmes que es un archivo de video renderizado.' }
                'imagen' { 'Escribe un concepto visual original para una imagen: tema, composicion, paleta de color, atmosfera y un prompt conciso para un generador de imagen. Aclara que esto es un brief, no una imagen fotorrealista generada.' }
                default { throw 'Tipo de creacion no reconocido.' }
            }
            $answer = Get-OllamaReply -Messages @(
                @{ role = 'system'; content = 'Eres Akeno, una creadora original y cuidadosa. Sigue las instrucciones, no inventes fuentes y responde en espanol.' },
                @{ role = 'user'; content = "$instructions`n`nSolicitud: $promptText" }
            )
            return (Send-Json -Response $response -StatusCode 200 -Value @{ answer = $answer; kind = $kind })
        }
        default { return (Send-Json -Response $response -StatusCode 404 -Value @{ error = 'Endpoint no encontrado.' }) }
    }
}

function Send-StaticFile {
    param([System.Net.HttpListenerContext]$Context)
    $path = $Context.Request.Url.AbsolutePath
    if ($path -eq '/') { $path = '/index.html' }
    $relativePath = [uri]::UnescapeDataString($path.TrimStart('/')).Replace('/', '\')
    $publicRootPath = [System.IO.Path]::GetFullPath($PublicRoot).TrimEnd('\') + '\'
    $fullPath = [System.IO.Path]::GetFullPath((Join-Path $PublicRoot $relativePath))
    if (-not $fullPath.StartsWith($publicRootPath, [System.StringComparison]::OrdinalIgnoreCase)) {
        return (Send-Json -Response $Context.Response -StatusCode 403 -Value @{ error = 'Ruta no permitida.' })
    }
    if (-not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
        return (Send-Json -Response $Context.Response -StatusCode 404 -Value @{ error = 'Archivo no encontrado.' })
    }
    $extension = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
    $contentType = switch ($extension) {
        '.html' { 'text/html; charset=utf-8' }
        '.css' { 'text/css; charset=utf-8' }
        '.js' { 'application/javascript; charset=utf-8' }
        '.svg' { 'image/svg+xml; charset=utf-8' }
        default { 'application/octet-stream' }
    }
    $bytes = [System.IO.File]::ReadAllBytes($fullPath)
    Send-Response -Response $Context.Response -StatusCode 200 -ContentType $contentType -Body $bytes
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
try {
    $listener.Start()
} catch {
    Write-Error "No se pudo abrir http://127.0.0.1:$Port/. Cierra otra instancia o elige otro puerto. Detalle: $($_.Exception.Message)"
    exit 1
}

Write-Host "Akeno esta lista en http://127.0.0.1:$Port/ (modelo: $OllamaModel). Presiona Ctrl+C para detenerla." -ForegroundColor Cyan
try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        try {
            if ($context.Request.Url.AbsolutePath.StartsWith('/api/')) {
                Handle-ApiRequest -Context $context
            } else {
                Send-StaticFile -Context $context
            }
        } catch {
            try {
                if ($context.Response.OutputStream.CanWrite) {
                    Send-Json -Response $context.Response -StatusCode 400 -Value @{ error = $_.Exception.Message }
                }
            } catch {
                try { $context.Response.Close() } catch {}
            }
        }
    }
} finally {
    if ($listener.IsListening) { $listener.Stop() }
    $listener.Close()
}
