# VeltriX

Photograph the form, keep the passport photo. VeltriX finds the ID photo in every picture you took, straightens the angle, turns it upright and crops it to size, a whole batch at a time.

Everything runs in the browser. Photos are never uploaded.

**[Open the app](https://veltrix-nine-alpha.vercel.app/editor)**

![The crop screen, with a tilted photo framed and the straightened result beside it](public/app-crop.webp)

## What it does

- **Auto-crop, ID photo.** Finds the photo by the face in it, whichever way up it is, follows its four edges, removes white print margins and corrects the camera angle. If a picture holds several photos, each can become its own image.
- **Auto-crop, document.** Finds the outline of a page or card and flattens it.
- **Auto-crop all.** Works through the queue and marks the results worth a second look.
- **Manual crop.** A rectangle or four free corners, with a magnifier while dragging, fine rotation and fixed proportions (35 × 45, 25 × 35, square, custom).
- **Output limits.** Largest width, height and file size, for one image or the whole batch.
- **Rename.** Drag into order, then number with a prefix.
- **Print.** Fill a page with ID photos at true size, or place images freely in mm, cm or inches. Saves PDF, PNG or JPG.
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
| `src/printStudio` | Page layout and PDF export |
| `src/pages` | Home page and editor shell |

Face detection uses MediaPipe's BlazeFace model (Apache 2.0), served from this app. The wordmark is set in Kola, see `src/assets/fonts/Kola-LICENSE.txt`.
