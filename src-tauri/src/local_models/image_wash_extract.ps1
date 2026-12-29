$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.IO.Compression.FileSystem
$target = [IO.Path]::GetFullPath($env:ATELIER_WASH_TARGET)
$expected = [long]$env:ATELIER_WASH_BYTES
$root = $target.TrimEnd('\') + '\'
$parent = [IO.Directory]::GetParent($target).FullName
for ($probe = $parent; $probe; $probe = [IO.Path]::GetDirectoryName($probe)) {
    if ((Test-Path -LiteralPath $probe) -and ((Get-Item -LiteralPath $probe -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Install path contains a directory link' }
}
$archive = [IO.Compression.ZipFile]::OpenRead($env:ATELIER_WASH_ARCHIVE)
try {
    $sum = 0L
    foreach ($entry in $archive.Entries) {
        $name = $entry.FullName.Replace('\', '/')
        if ($name.StartsWith('/') -or $name.Contains(':') -or ($name.Split('/') -contains '..') -or ((($entry.ExternalAttributes -shr 16) -band 0xF000) -eq 0xA000)) { throw 'Unsafe archive entry' }
        $destination = [IO.Path]::GetFullPath([IO.Path]::Combine($target, $name))
        if (!$destination.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) { throw 'Archive path escapes install directory' }
        $sum += $entry.Length
    }
    if ($sum -ne $expected) { throw 'Archive size does not match release manifest' }
    $free = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($target)).AvailableFreeSpace
    $needed = $sum + [Math]::Max(2GB, [Math]::Ceiling($sum * 0.1))
    if ($free -lt $needed) { throw ('Insufficient disk space; required {0:N1} GB, available {1:N1} GB' -f ($needed / 1GB), ($free / 1GB)) }
    [IO.Directory]::CreateDirectory($target) | Out-Null
    $marker = Join-Path $target '.atelier-image-wash-install'
    if ((Get-ChildItem -LiteralPath $target -Force | Measure-Object).Count -gt 0 -and !(Test-Path -LiteralPath $marker)) { throw 'Refusing to overwrite an unmanaged directory' }
    [IO.File]::WriteAllText($marker, '1')
    $done = 0L
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $checked = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    foreach ($entry in $archive.Entries) {
        $destination = [IO.Path]::GetFullPath([IO.Path]::Combine($target, $entry.FullName))
        for ($probe = $destination; $probe -and $probe.StartsWith($target, [StringComparison]::OrdinalIgnoreCase); $probe = [IO.Path]::GetDirectoryName($probe)) {
            if (!$checked.Add($probe)) { break }
            if (([IO.File]::Exists($probe) -or [IO.Directory]::Exists($probe)) -and ([IO.File]::GetAttributes($probe) -band [IO.FileAttributes]::ReparsePoint)) { throw 'Install directory contains a link' }
        }
        if (!$entry.Name) { [IO.Directory]::CreateDirectory($destination) | Out-Null; continue }
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination)) | Out-Null
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $destination, $true)
        $done += $entry.Length
        if ($timer.ElapsedMilliseconds -ge 200) { [Console]::WriteLine("WASH_BYTES=$done"); $timer.Restart() }
    }
    foreach ($directory in @('ComfyUI/user', 'ComfyUI/input', 'ComfyUI/output', 'ComfyUI/models')) {
        [IO.Directory]::CreateDirectory((Join-Path $target $directory)) | Out-Null
    }
    [Console]::WriteLine("WASH_BYTES=$done")
} finally { $archive.Dispose() }
