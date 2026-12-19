# PDF Studio
Folder: `index.html` (layout), `style.css`, `app.js` (all logic), `README.md`.

## Run
No install or build. In this folder run `python -m http.server 8000`, then open http://localhost:8000.
Internet is needed to load PDF.js 3.11.174 and pdf-lib 1.17.1 from cdnjs. Your PDF is not uploaded.

## Included
Edit/delete existing horizontal text line by line, add text, highlight, freehand draw, move, undo/redo,
zoom, rotate/reorder/duplicate/delete/add pages, merge, extract one page, export.

## Not included
OCR for scans, signatures, images, eraser tool (select a stroke in Move mode and delete it), highlight
opacity control, resizable text boxes, text alignment, paragraph reflow, multi-page selection, split.

## Limitations
- Edits cover the old line and draw new text. The old text remains in the file and searchable. This is not redaction.
- Replacement uses Helvetica, Times or Courier (Latin characters only), so it may not match the original.
- Gradient or image backgrounds will show a visible patch.
- Merged or copied pages may lose bookmarks and form behaviour.

## Testing
Only a JavaScript syntax check was run. Try each feature in a browser with a copy of your file.
