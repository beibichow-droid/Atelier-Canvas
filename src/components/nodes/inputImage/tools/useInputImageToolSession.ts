import { useCallback, useState } from 'react';
import type { ColorAdjustParams } from '../../../../utils/colorAdjustProcessor';

/** Node-local UI only. Document drafts and generation tasks retain their existing owners. */
export function useInputImageToolSession() {
  const angle = useState(false);
  const marker = useState(false);
  const annotation = useState(false);
  const crop = useState(false);
  const eraser = useState(false);
  const eraserPainting = useState(false);
  const edit = useState(false);
  const menu = useState(false);
  const light = useState(false);
  const portraitTexture = useState(false);
  const faceRetouch = useState(false);
  const moodAdjust = useState(false);
  const move = useState(false);
  const color = useState(false);
  const lut = useState(false);
  const videoDepth = useState(false);
  const videoAspectCrop = useState(false);
  const videoTrim = useState(false);
  const videoReverse = useState(false);
  const videoExtractAudio = useState(false);
  const videoCompress = useState(false);
  const videoToGif = useState(false);
  const panorama = useState(false);
  const grid = useState(false);
  const gridSource = useState('');
  const freeSplit = useState(false);
  const freeSplitSource = useState('');
  const expand = useState(false);
  const expandSource = useState('');
  const compare = useState(false);
  const colorPreview = useState<ColorAdjustParams | null>(null);
  const closeGridSplit = useCallback(() => { grid[1](false); gridSource[1](''); }, []);
  const closeFreeSplit = useCallback(() => { freeSplit[1](false); freeSplitSource[1](''); }, []);
  return { angle, marker, annotation, crop, eraser, eraserPainting, edit, menu, light, portraitTexture, faceRetouch, moodAdjust, move,
    color, lut, videoDepth, videoAspectCrop, videoTrim, videoReverse, videoExtractAudio, videoCompress, videoToGif, panorama, grid, gridSource, freeSplit, freeSplitSource, expand, expandSource,
    compare, colorPreview, closeGridSplit, closeFreeSplit };
}
