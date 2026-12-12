# Reproduce the geometric sidebar mark at Windows shell and tray sizes.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$assets = Join-Path $PSScriptRoot '../assets'
$sizes = 16,20,24,32,40,48,64,128,256
$green = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#155c45'))
$cream = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#fcfff7'))
$lime = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#b4dd6a'))
function Get-WorkspaceVertices([int[]]$coordinates) {
    for ($index = 0; $index -lt $coordinates.Length; $index += 2) {
        [Drawing.PointF]::new($coordinates[$index], $coordinates[$index + 1])
    }
}
$icon = [IO.MemoryStream]::new()
$writer = [IO.BinaryWriter]::new($icon)
try {
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$sizes.Count)
    $offset = 6 + 16 * $sizes.Count
    foreach ($size in $sizes) {
        $bitmap = [Drawing.Bitmap]::new($size, $size)
        $canvas = [Drawing.Graphics]::FromImage($bitmap)
        $png = [IO.MemoryStream]::new()
        try {
            $canvas.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
            $canvas.ScaleTransform($size / 100, $size / 100)
            $canvas.FillPolygon($green, [Drawing.PointF[]](Get-WorkspaceVertices @(0,0, 76,0, 100,24, 100,100, 0,100)))
            $canvas.FillPolygon($cream, [Drawing.PointF[]](Get-WorkspaceVertices @(16,23, 32,23, 32,53, 50,38, 50,57, 16,77)))
            $canvas.FillPolygon($lime, [Drawing.PointF[]](Get-WorkspaceVertices @(84,77, 68,77, 68,47, 50,62, 50,43, 84,23)))
            $bitmap.Save($png, [Drawing.Imaging.ImageFormat]::Png)
            if ($size -eq 256) { [IO.File]::WriteAllBytes((Join-Path $assets 'workspace.png'), $png.ToArray()) }
            $writer.Write([byte]($size % 256))
            $writer.Write([byte]($size % 256))
            $writer.Write([uint16]0)
            $writer.Write([uint16]1)
            $writer.Write([uint16]32)
            $writer.Write([uint32]$png.Length)
            $writer.Write([uint32]$offset)
            $position = $icon.Position
            $icon.Position = $offset
            $writer.Write($png.ToArray())
            $offset = $icon.Position
            $icon.Position = $position
        } finally {
            $png.Dispose()
            $canvas.Dispose()
            $bitmap.Dispose()
        }
    }
    [IO.File]::WriteAllBytes((Join-Path $assets 'workspace.ico'), $icon.ToArray())
} finally {
    $writer.Dispose()
    $icon.Dispose()
    $green.Dispose()
    $cream.Dispose()
    $lime.Dispose()
}
