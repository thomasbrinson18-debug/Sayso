param([string]$Dir, [string]$OutJson)
# Classify each logo: "light" (mostly white/very light -> needs a dark tile), "empty" (almost nothing visible), or "ok".
Add-Type -AssemblyName System.Drawing
$result = @{}
Get-ChildItem -LiteralPath $Dir -Filter *.png | ForEach-Object {
  $bmp = New-Object System.Drawing.Bitmap($_.FullName)
  $rect = New-Object System.Drawing.Rectangle(0, 0, $bmp.Width, $bmp.Height)
  $data = $bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $n = $data.Stride * $bmp.Height
  $buf = New-Object byte[] $n
  [System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $buf, 0, $n)
  $bmp.UnlockBits($data); $bmp.Dispose()
  $opaque = 0; $lumSum = 0.0; $total = $n / 4
  for ($i = 0; $i -lt $n; $i += 4) {
    $a = $buf[$i + 3]
    if ($a -gt 40) {                                     # BGRA
      $opaque++
      $lumSum += 0.114 * $buf[$i] + 0.587 * $buf[$i + 1] + 0.299 * $buf[$i + 2]
    }
  }
  $domain = [System.IO.Path]::GetFileNameWithoutExtension($_.Name)
  if ($opaque / $total -lt 0.02) { $result[$domain] = 'empty' }
  elseif (($lumSum / $opaque) -gt 225) { $result[$domain] = 'light' }
  else { $result[$domain] = 'ok' }
}
$result | ConvertTo-Json -Compress | Set-Content -LiteralPath $OutJson -Encoding UTF8
$g = $result.Values | Group-Object | ForEach-Object { "$($_.Name)=$($_.Count)" }
$g -join ' '
