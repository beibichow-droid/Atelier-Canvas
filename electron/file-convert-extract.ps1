$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$target = [IO.Path]::GetFullPath($env:ATELIER_CONVERT_TARGET)
$root = $target.TrimEnd('\') + '\'
$archive = [IO.Compression.ZipFile]::OpenRead($env:ATELIER_CONVERT_ARCHIVE)
try {
    foreach ($entry in $archive.Entries) {
        $name = $entry.FullName.Replace('\', '/')
        $dest = [IO.Path]::GetFullPath([IO.Path]::Combine($target, $name))
        if ($name.StartsWith('/') -or $name.Contains(':') -or ($name.Split('/') -contains '..') -or ((($entry.ExternalAttributes -shr 16) -band 0xF000) -eq 0xA000) -or !$dest.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) { throw 'Unsafe archive entry' }
    }
    [IO.Directory]::CreateDirectory($target) | Out-Null
    foreach ($entry in $archive.Entries) {
        $dest = [IO.Path]::GetFullPath([IO.Path]::Combine($target, $entry.FullName))
        if (!$entry.Name) { [IO.Directory]::CreateDirectory($dest) | Out-Null; continue }
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest)) | Out-Null
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $dest, $false)
    }
} finally { $archive.Dispose() }
