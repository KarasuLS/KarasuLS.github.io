@echo off
setlocal
cd /d "%~dp0"

set "PORT=8765"
set "URL=http://127.0.0.1:%PORT%/"

echo ==================================================
echo   3D Water Ring Toss - Local Server Launcher
echo   URL: %URL%
echo   Keep this window open while playing.
echo   Close this window to stop the server.
echo ==================================================
echo.

where python >nul 2>&1
if errorlevel 1 goto try_py
echo [Mode] Python http.server
start "" /b powershell -NoProfile -Command "Start-Sleep -Milliseconds 800; Start-Process '%URL%'"
python -m http.server %PORT% --bind 127.0.0.1
goto done

:try_py
where py >nul 2>&1
if errorlevel 1 goto try_node
echo [Mode] Python launcher (py -3)
start "" /b powershell -NoProfile -Command "Start-Sleep -Milliseconds 800; Start-Process '%URL%'"
py -3 -m http.server %PORT% --bind 127.0.0.1
goto done

:try_node
where node >nul 2>&1
if errorlevel 1 goto try_ps
echo [Mode] Node.js static server
start "" /b powershell -NoProfile -Command "Start-Sleep -Milliseconds 800; Start-Process '%URL%'"
node -e "const http=require('http'),fs=require('fs'),path=require('path');const m={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.json':'application/json','.png':'image/png','.wasm':'application/wasm'};http.createServer((q,s)=>{let u=decodeURIComponent((q.url||'/').split('?')[0]);if(u==='/')u='/index.html';let f=path.join(process.cwd(),u);if(fs.existsSync(f)&&fs.statSync(f).isFile()){s.writeHead(200,{'Content-Type':m[path.extname(f).toLowerCase()]||'application/octet-stream'});fs.createReadStream(f).pipe(s)}else{s.writeHead(404);s.end('Not Found')}}).listen(%PORT%,'127.0.0.1',()=>console.log('Listening on %URL%'));"
goto done

:try_ps
echo [Mode] Windows PowerShell HttpListener
start "" /b powershell -NoProfile -Command "Start-Sleep -Milliseconds 800; Start-Process '%URL%'"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$root=(Get-Location).Path;$l=New-Object System.Net.HttpListener;$l.Prefixes.Add('%URL%');$l.Start();Write-Host 'Listening on %URL%';$m=@{'.html'='text/html; charset=utf-8';'.css'='text/css; charset=utf-8';'.js'='application/javascript; charset=utf-8';'.json'='application/json';'.png'='image/png';'.wasm'='application/wasm'};while($l.IsListening){$c=$l.GetContext();$r=$c.Request.Url.AbsolutePath.TrimStart('/');if([string]::IsNullOrEmpty($r)){$r='index.html'};$f=Join-Path $root $r;if(Test-Path $f -PathType Leaf){$e=[System.IO.Path]::GetExtension($f).ToLower();$c.Response.ContentType=if($m.ContainsKey($e)){$m[$e]}else{'application/octet-stream'};$b=[System.IO.File]::ReadAllBytes($f);$c.Response.ContentLength64=$b.Length;$c.Response.OutputStream.Write($b,0,$b.Length)}else{$c.Response.StatusCode=404};$c.Response.OutputStream.Close()}"

:done
endlocal
