$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$target = [IO.Path]::GetFullPath($env:ATELIER_UPSCALE_TARGET)
for ($probe = $target; $probe; $probe = [IO.Path]::GetDirectoryName($probe)) {
    if ((Test-Path -LiteralPath $probe) -and ((Get-Item -LiteralPath $probe -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Install path contains a directory link' }
}
[IO.Directory]::CreateDirectory($target) | Out-Null
$is7z = $env:ATELIER_UPSCALE_ARCHIVE.EndsWith('.7z')
if ($is7z) {
    $listing = & $env:ATELIER_UPSCALE_7ZR l -slt -ba $env:ATELIER_UPSCALE_ARCHIVE
    if ($LASTEXITCODE -ne 0) { throw '7-Zip could not read the downloaded archive' }
    if ($listing | Where-Object { $_ -match '^(Symbolic Link|Hard Link) =' }) { throw 'Archive contains a link' }
    $entries = @($listing | Where-Object { $_.StartsWith('Path = ') } | ForEach-Object { $_.Substring(7) })
} else {
    $entries = & tar.exe -tf $env:ATELIER_UPSCALE_ARCHIVE
    if ($LASTEXITCODE -ne 0) { throw 'Windows tar could not read the downloaded archive' }
}
foreach ($entry in $entries) {
    $name = $entry.Replace('\', '/')
    if ($name.StartsWith('/') -or $name.Contains(':') -or ($name.Split('/') -contains '..')) { throw 'Unsafe archive path' }
}
$links = Get-ChildItem -LiteralPath $target -Recurse -Force | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint } | Select-Object -First 1
if ($links) { throw 'Install directory contains a link' }
if ($is7z) {
    $roots = @($entries | ForEach-Object { $_.Replace('\', '/').Split('/')[0] } | Select-Object -Unique)
    if ($roots.Count -ne 1 -or $env:ATELIER_UPSCALE_STRIP -ne '1') { throw 'Unexpected portable archive layout' }
    $staging = Join-Path $target '.extract'
    & $env:ATELIER_UPSCALE_7ZR x $env:ATELIER_UPSCALE_ARCHIVE "-o$staging" -y -bsp0 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Portable runtime extraction failed' }
    # Merge only this verified archive into its owned cache; existing model files stay in place.
    function Merge-ExtractedDirectory([string]$source, [string]$destination) {
        $source = [IO.Path]::GetFullPath($source)
        $destination = [IO.Path]::GetFullPath($destination)
        if (!$source.StartsWith($staging + '\', [StringComparison]::OrdinalIgnoreCase) -or
            !($destination -eq $target -or $destination.StartsWith($target + '\', [StringComparison]::OrdinalIgnoreCase))) { throw 'Extraction escaped its cache directory' }
        foreach ($item in Get-ChildItem -LiteralPath $source -Force) {
            $next = Join-Path $destination $item.Name
            if ($item.PSIsContainer -and (Test-Path -LiteralPath $next)) { Merge-ExtractedDirectory $item.FullName $next }
            else { Move-Item -LiteralPath $item.FullName -Destination $next -Force }
        }
        Remove-Item -LiteralPath $source
    }
    Merge-ExtractedDirectory (Join-Path $staging $roots[0]) $target
} else {
    & tar.exe -xf $env:ATELIER_UPSCALE_ARCHIVE --strip-components=$env:ATELIER_UPSCALE_STRIP -C $target
    if ($LASTEXITCODE -ne 0) { throw 'Component extraction failed' }
}
