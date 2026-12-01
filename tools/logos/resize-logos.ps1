param([string]$RawDir, [string]$OutDir, [int]$Size = 128, [int]$MinSource = 48)
# Shrink downloaded logos to a square transparent PNG (logo centered, aspect kept). Skips anything too small.
Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$saved = 0; $small = 0; $bad = 0
Get-ChildItem -LiteralPath $RawDir -File | Where-Object { $_.Extension -in '.png', '.jpg', '.gif', '.ico' } | ForEach-Object {
  $domain = [System.IO.Path]::GetFileNameWithoutExtension($_.Name)
  $src = $null
  try {
    if ($_.Extension -eq '.ico') {
      $icon = New-Object System.Drawing.Icon($_.FullName, 256, 256)
      $src = $icon.ToBitmap(); $icon.Dispose()
    } else {
      $bytes = [System.IO.File]::ReadAllBytes($_.FullName)
      $ms = New-Object System.IO.MemoryStream(,$bytes)
      $src = New-Object System.Drawing.Bitmap($ms)
    }
    if ($src.Width -lt $MinSource -or $src.Height -lt $MinSource) { $small++; return }
    $scale = [Math]::Min($Size / $src.Width, $Size / $src.Height)
    if ($scale -gt 1) { $scale = 1 }                     # never enlarge
    $w = [int][Math]::Round($src.Width * $scale); $h = [int][Math]::Round($src.Height * $scale)
    $dst = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($dst)
    $g.Clear([System.Drawing.Color]::Transparent)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.DrawImage($src, [int](($Size - $w) / 2), [int](($Size - $h) / 2), $w, $h)
    $g.Dispose()
    $dst.Save((Join-Path $OutDir "$domain.png"), [System.Drawing.Imaging.ImageFormat]::Png)
    $dst.Dispose(); $saved++
  } catch { $bad++ }
  finally { if ($src) { $src.Dispose() } }
}
"saved=$saved too_small=$small unreadable=$bad"
