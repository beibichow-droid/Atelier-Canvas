# Requires Photoshop on Windows. Creates its own document and restores the active document.
$ErrorActionPreference = 'Stop'
$dir = Join-Path ([IO.Path]::GetTempPath()) ('atelier-psd-test-' + [guid]::NewGuid())
[void][IO.Directory]::CreateDirectory($dir)
$ps = New-Object -ComObject Photoshop.Application
$script = [IO.File]::ReadAllText((Join-Path $PSScriptRoot '../../src-tauri/src/psd_workbench.jsx'))
$source = Join-Path $dir 'source.psd'
$asset = Join-Path $dir 'asset.png'
$fixture = @'
(function(p){
 var prev = app.documents.length ? app.activeDocument : null, doc, icon;
 try {
  doc=app.documents.add(UnitValue(160,'px'),UnitValue(120,'px'),72,'PSD test',NewDocumentMode.RGB,DocumentFill.TRANSPARENT);
  var group=doc.layerSets.add();group.name='UI';
  var art=group.artLayers.add();art.name='Icon';doc.activeLayer=art;
  doc.selection.select([[16,20],[64,20],[64,68],[16,68]]); var c=new SolidColor();c.rgb.hexValue='0088FF';doc.selection.fill(c);doc.selection.deselect();
  var title=group.artLayers.add();title.kind=LayerKind.TEXT;title.name='Title';title.textItem.contents='Original';title.textItem.size=12;title.textItem.position=[UnitValue(70,'px'),UnitValue(30,'px')];
  var slot=doc.layerSets.add();slot.name='Clip test';
  var base=art.duplicate(slot,ElementPlacement.PLACEATBEGINNING);base.name='Frame';
  var face=base.duplicate();face.name='Face';face.grouped=true;
  doc.saveAs(new File(p.source),new PhotoshopSaveOptions(),true);
  icon=app.documents.add(UnitValue(32,'px'),UnitValue(32,'px'),72,'Icon test',NewDocumentMode.RGB,DocumentFill.TRANSPARENT);
  icon.selection.selectAll();c.rgb.hexValue='FF3300';icon.selection.fill(c);icon.selection.deselect();
  icon.saveAs(new File(p.asset),new PNGSaveOptions(),true);
 } finally {if(icon)icon.close(SaveOptions.DONOTSAVECHANGES);if(doc)doc.close(SaveOptions.DONOTSAVECHANGES);if(prev)app.activeDocument=prev;}
})(
'@
[void]$ps.DoJavaScript($fixture + (@{source=$source;asset=$asset}|ConvertTo-Json -Compress) + ')')
function Apply-Job($params) {
 $json = $params | ConvertTo-Json -Depth 15 -Compress
 return ($ps.DoJavaScript($script.Replace('__PSD_JOB__',$json)) | ConvertFrom-Json)
}
$initial = Apply-Job @{action='import';input=$source;preview="$dir/style.png"}
$hash = (Get-FileHash $source).Hash
$group = $initial.nodes | Where-Object name -eq 'UI'
if ($group.type -ne 'group') {throw 'Component classified as a text layer'}
$batch = Apply-Job @{action='batchImages';input=$source;output="$dir/group.psd";layerId=$group.src;bounds=$group.bbox;assets=@(@{asset=$asset;label='A'},@{asset=$asset;label='B'})}
if ($batch.variants.Count -ne 2 -or $batch.variants[0].id -eq $batch.variants[1].id) {throw 'Group did not retain both variants'}
$switched = Apply-Job @{action='select';input="$dir/group.psd";layerId=$group.src;folderId=$batch.folderId;selectedId=$batch.variants[0].id}
if ($switched.selectedName -ne 'A') {throw 'Could not switch the group variant'}
$slot = $initial.nodes | Where-Object name -eq 'Clip test'
$face = $slot.children | Where-Object name -eq 'Face'
$clipped = Apply-Job @{action='batchImages';input=$source;output="$dir/clipped.psd";layerId=$face.src;bounds=$face.bbox;assets=@(@{asset=$asset;label='A'},@{asset=$asset;label='B'})}
[void](Apply-Job @{action='select';input="$dir/clipped.psd";output="$dir/clip-selected.psd";layerId=$face.src;previousSelectedId=$clipped.selectedId;selectedId=$clipped.variants[0].id})
$clipTree = Apply-Job @{action='import';input="$dir/clip-selected.psd"}
$clipLayers = ($clipTree.nodes | Where-Object name -eq 'Clip test').children
if ((($clipLayers | Where-Object visible | ForEach-Object name | Sort-Object) -join ',') -ne 'A,Frame') {throw 'Switching a clipped variant changed the frame or left two images visible'}
$icon = $group.children | Where-Object name -eq 'Icon'
$title = $group.children | Where-Object name -eq 'Title'
$ref = Apply-Job @{action='reference';input=$source;preview="$dir/ref.png";layerId=$icon.src}
[void][Reflection.Assembly]::LoadWithPartialName('System.Drawing')
$crop = [Drawing.Bitmap]::FromFile("$dir/ref.png")
try {
 if ($crop.Width -ne 48 -or $crop.Height -ne 48 -or $crop.GetPixel(24,24).A -ne 255) {throw 'Layer reference was empty or included the rest of the document'}
} finally { $crop.Dispose() }
$image = Apply-Job @{action='image';input=$source;output="$dir/one.psd";preview="$dir/one.png";layerId=$icon.src;bounds=$icon.bbox;asset=$asset;label='Variant'}
$words = Apply-Job @{action='text';input="$dir/one.psd";output="$dir/two.psd";preview="$dir/two.png";layerId=$title.src;text='Changed';label='Alt text'}
$check = Apply-Job @{action='import';input="$dir/two.psd";preview="$dir/check.png"}
$children = ($check.nodes | Where-Object name -eq 'UI').children
$alt = ($children | Where-Object src -eq $image.folderId).children | Where-Object src -eq $image.selectedId
$altText = ($children | Where-Object src -eq $words.folderId).children | Where-Object src -eq $words.selectedId
if (!$alt.visible -or ($alt.bbox -join ',') -ne ($icon.bbox -join ',') -or $altText.text.content -ne 'Changed') {throw 'Reopened PSD did not preserve the edit or placement'}
$restored = Apply-Job @{action='select';input="$dir/two.psd";output="$dir/restored.psd";preview="$dir/restored.png";layerId=$icon.src;folderId=$image.folderId;selectedId=$icon.src}
$last = Apply-Job @{action='import';input="$dir/restored.psd";preview="$dir/last.png"}
$variants = (($last.nodes | Where-Object name -eq 'UI').children | Where-Object src -eq $image.folderId).children
if (!(($variants | Where-Object src -eq $icon.src).visible) -or ($variants | Where-Object src -eq $alt.src).visible -or (Get-FileHash $source).Hash -ne $hash) {throw 'Original variant or PSD changed'}
$hidden = Apply-Job @{action='visibility';input="$dir/two.psd";output="$dir/hidden.psd";preview="$dir/hidden.png";eyes=@(@{id=$image.folderId;visible=$false})}
$closed = Apply-Job @{action='import';input="$dir/hidden.psd"}
$variantGroup = ($closed.nodes | Where-Object name -eq 'UI').children | Where-Object src -eq $image.folderId
if ($variantGroup.visible -or !(($variantGroup.children | Where-Object src -eq $alt.src).visible) -or ($variantGroup.children | Where-Object src -eq $icon.src).visible) {throw 'Closing the eye changed the chosen variant'}
$reveal = Apply-Job @{action='visibility';input="$dir/hidden.psd";output="$dir/reveal.psd";preview="$dir/reveal.png";eyes=@(@{id=$image.folderId;visible=$true})}
$shown = Apply-Job @{action='import';input="$dir/reveal.psd"}
if (!((($shown.nodes | Where-Object name -eq 'UI').children | Where-Object src -eq $image.folderId).visible)) {throw 'Reopening the eye did not reveal the variant group'}
Write-Output "Photoshop round trip passed: $dir"
