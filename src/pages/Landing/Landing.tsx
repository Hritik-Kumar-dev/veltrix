import { ArrowRight, Download } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CropDemo } from './CropDemo';
import { PhotoSheet } from './PhotoSheet';
import './landing.css';

const DOWNLOADS = [
  { system: 'Windows', url: import.meta.env.VITE_WINDOWS_URL },
  { system: 'Linux', url: import.meta.env.VITE_LINUX_URL },
].filter((d): d is { system: string; url: string } => typeof d.url === 'string' && d.url !== '');

const DETAILS = [
  { title: 'Exact sizes', text: 'Crop to 35 × 45, 25 × 35, square or your own proportions, and lock them for the whole batch.' },
  { title: 'File size limits', text: 'Set a limit such as 50 KB and every photo is saved under it, at the best quality that fits.' },
  { title: 'Names in order', text: 'Drag photos into roll-number order and number them with a prefix: class-7_001.jpg and on.' },
  { title: 'Pages and cards', text: 'Documents photographed at an angle come out flat. PDFs open as one image per page.' },
];

const OpenButton = () => <Link to="/editor" className="btn btn--primary btn--large">Open VeltriX <ArrowRight size={18} /></Link>;

export default function Landing() {
  return (
    <div className="landing">
      <header className="landing-bar">
        <Link to="/" className="brand"><img src="/veltrix-mark.webp" alt="" width={34} height={34} /><span>VeltriX</span></Link>
        <Link to="/editor" className="btn">Open the app</Link>
      </header>

      <main>
        <section className="hero">
          <div className="hero-text">
            <h1>Photograph the form. Keep the passport photo.</h1>
            <p>VeltriX finds the ID photo in every picture you took, straightens the angle, turns it upright and crops it to size. A whole class in one go.</p>
            <div className="hero-actions">
              <OpenButton />
              {DOWNLOADS.map(({ system, url }) => <a key={system} className="btn btn--large" href={url}><Download size={17} /> {system}</a>)}
            </div>
          </div>
          <CropDemo />
        </section>

        <section className="batch">
          <h2>Crop the batch, then look at the few it was unsure of</h2>
          <p>Drop in the folder and press Auto-crop all. Anything doubtful is marked for a second look, and you can drag any corner yourself.</p>
          <img src="/app-crop.webp" width={2000} height={1250} loading="lazy" alt="The VeltriX crop screen: a queue of forms on the left, a tilted passport photo framed in the middle, the straightened result on the right" />
        </section>

        <section className="details">
          <h2>Ready for the office that asked for them</h2>
          <dl>{DETAILS.map(({ title, text }) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>
        </section>

        <section className="printing">
          <PhotoSheet />
          <div>
            <h2>Print a sheet at true size</h2>
            <p>Fill an A4 page with 25 passport photos, ready to cut. Or place images freely on A4, A3, Legal, B4 or your own page, measured in millimetres, and save it as a PDF.</p>
          </div>
        </section>

        <section className="private">
          <h2>The photos stay on your computer</h2>
          <p>Finding, cropping and saving all happen inside your browser. There is no account, and no photo is uploaded.</p>
          <OpenButton />
        </section>
      </main>
    </div>
  );
}
