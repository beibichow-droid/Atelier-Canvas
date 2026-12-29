The supplied V2.3OT package is used as a behaviour reference. Business logic, prompts and UI are implemented within Canvas using its existing generation, media and SQL history paths.

`assets/template.png` depicts the brown-and-white calf from the application icon, redrawn as a pixel character (256 × 256, 8 columns × 4 rows, 32 × 64 per cell). Its pose/layout follows the supplied public reference from https://frameronin.com/base/characterspritecreater2.3ot2_%281%29.png. Its row semantics are not an official animation contract; the image itself controls pose and orientation.

The local processing follows the observed behaviour: pixel-centre nearest-neighbour resize to 256 × 256, then four-neighbour flood fill from the upper-left corner with RGB distance at most 80. The generated original remains stored separately from the processed PNG. No private Gemini instructions or demo server code are included.
