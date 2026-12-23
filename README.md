# VeltriX

Get any photo ready to print. VeltriX finds the passport photo on a form, straightens it, clears the background and fits it on the page with little waste, one photo or a whole class at a time.

Everything runs in the browser. Photos are never uploaded.

**[Open the app](https://veltrix.hritikkumar.me/editor)**

![The crop screen, with a tilted photo framed and the straightened result beside it](public/app-crop.webp)

## What it does

- **Auto-crop, ID photo.** Finds the photo by the face in it, whichever way up it is, follows its four edges, removes white print margins and corrects the camera angle. If a picture holds several photos, each can become its own image.
- **Auto-crop, document.** Finds the outline of a page or card and flattens it.
- **Auto-crop all.** Works through the queue and marks the results worth a second look.
- **Manual crop.** A rectangle or four free corners, with a magnifier while dragging, fine rotation and fixed proportions (35 × 45, 25 × 35, square, custom).
- **Output limits.** Largest width, height and file size, for one image or the whole batch.
- **Background.** Removes the background of photos by finding the subject, and of drawings by their plain colour, exactly to the line. Leaves it clear or puts a colour behind, with brushes to correct the result.
- **Rename.** Drag into order, then number with a prefix.
- **Print, free layout.** Select pictures, set their exact size and copies, and they are packed at any angle by their real outline onto the least paper. Drag one anywhere and it stays there. The pictures you choose get a cutting outline, with a white border as wide as you like. Pictures never overlap or leave the page. Quality, colour and background can be changed right beside the picture. Saves PDF at true size, PNG or JPG.
- **Print, passport photos.** Indian passport, 2 × 2 inch, PAN card, stamp or your own size, with the number of photos per row and per person. When they need more than one page, it asks: more pages or smaller photos.
- **Leftover paper.** A dotted line marks where to cut off the blank rest. The rest gets a number, printed on it and kept in a list, and can be chosen as paper later.
- **Quality.** HD and UHD redraw missing detail in small pictures. Automatic or manual correction of light and colour.
- **Import and export.** JPG, PNG, WebP and PDF in, by file picker, drop or paste. ZIP or separate files out.

The original image is always kept, and work in progress is saved in the browser until you clear it.

## Shortcuts

| Key | Action |
|---|---|
| `Space` | Save and go to the next image |
| `A` | Auto-crop |
| `←` `→` | Turn by 1° |
| `Ctrl` + `←` `→` | Turn by 90° |
| `↑` `↓` in the queue | Previous or next image |
| `Alt` + `↑` `↓` in the queue | Move the image |
| Arrow keys on a crop handle | Nudge it |

## Development

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # unit tests
npm run lint
npm run build
```

Set `VITE_WINDOWS_URL` and `VITE_LINUX_URL` to show desktop download buttons on the home page.

| Folder | Contents |
|---|---|
| `src/autoCrop` | Face and border detection. `quadSearch.ts` finds the outline, `peelMargin.ts` removes print margins |
| `src/core` | Crop geometry, rendering, encoding, storage, import and export. No React |
| `src/components`, `src/hooks` | The editor |
| `src/background` | Background removal. `matte.ts` cleans up the outline |
| `src/enhance` | Colour correction |
| `src/imaging` | Runs the image models in a worker, downloads and keeps the large one |
| `src/printStudio` | Page layout and PDF export. `nest.ts` packs outlines, `squeeze.ts` makes the result shorter, `arrange.ts` spreads them over saved paper and new pages |
| `src/pages` | Home page and editor shell |

Face detection uses MediaPipe's BlazeFace model (Apache 2.0), served from this app. Background removal uses ISNet (MIT), 88 MB, downloaded once from Hugging Face when first needed and kept in the browser. Only the model is downloaded; pictures stay on the device. Enlarging uses Real-ESRGAN (BSD 3-Clause), see `public/models/upscale-LICENSE.txt`. The wordmark is set in Kola, see `src/assets/fonts/Kola-LICENSE.txt`.
