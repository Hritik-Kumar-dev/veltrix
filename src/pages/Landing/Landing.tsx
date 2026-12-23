import { ArrowRight, Download } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Film } from './Film';
import { PackedPaper } from './PackedPaper';
import { PassportSheet } from './PassportSheet';
import { Repair } from './Repair';
import { Run } from './Run';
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
  { title: 'Light and colour', text: 'Correct a dull photo with one click, or set brightness, warmth and sharpness yourself.' },
  { title: 'Any paper', text: 'A4, A3, Legal, B4 or your own page, in mm, cm or inches. Save it as PDF, PNG or JPG at true size.' },
];

const OpenButton = () => <Link to="/editor" className="btn btn--primary btn--large">Open VeltriX <ArrowRight size={18} /></Link>;

export default function Landing() {
  return (
    <div className="landing">
      <header className="landing-bar">
        <Link to="/" className="brand"><img src="/veltrix-mark.webp" alt="" width={34} height={34} /><span>VeltriX</span></Link>
        <nav aria-label="On this page">
          <a href="#video">Video</a>
          <a href="#crop">Crop</a>
          <a href="#background">Background</a>
          <a href="#print">Print</a>
        </nav>
        <Link to="/editor" className="btn">Open the app</Link>
      </header>

      <main>
        <section className="hero">
          <Run />
          <div className="hero-text">
            <h1>Get any photo ready to print</h1>
            <p>VeltriX finds the passport photo on a form, straightens it, clears the background and fits it on the page. One photo or a whole class, in your browser.</p>
            <div className="hero-actions">
              <OpenButton />
              {DOWNLOADS.map(({ system, url }) => <a key={system} className="btn btn--large" href={url}><Download size={17} /> {system}</a>)}
            </div>
          </div>
        </section>

        <Film />

        <section className="batch" id="crop">
          <div className="batch-head">
            <h2>Photograph the forms. Keep the passport photos.</h2>
            <p>Drop in the whole folder and press Auto-crop all. VeltriX finds the passport photo in each picture, turns it upright and cuts it to its edges. Anything doubtful is marked for a second look.</p>
          </div>
          <img src="/app-crop.webp" width={2000} height={1250} loading="lazy" alt="The VeltriX crop screen: a queue of forms on the left, a tilted passport photo framed in the middle, the straightened result on the right" />
        </section>

        <section className="repair" id="background">
          <h2>Make a poor picture worth printing</h2>
          <Repair />
        </section>

        <PackedPaper />

        <section className="passport"><PassportSheet /></section>

        <section className="details">
          <h2>Ready for the office that asked for them</h2>
          <dl>{DETAILS.map(({ title, text }) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>
        </section>

        <section className="private">
          <h2>Your photos stay on your computer</h2>
          <div>
            <p>Cropping, cutting out and printing all happen inside your browser. There is no account, and no photo is uploaded.</p>
            <Link to="/editor" className="btn btn--large">Open VeltriX <ArrowRight size={18} /></Link>
          </div>
        </section>
      </main>

      <footer className="landing-foot">
        <span className="brand">VeltriX</span>
        <p>
          Cartoons: <a href="https://github.com/microsoft/fluentui-emoji">Fluent Emoji</a> by Microsoft, <a href="/landing/toppers/LICENSE.txt">MIT licence</a>. Dog photo: <a href="https://wordpress.org/photos/">WordPress Photo Directory</a>, CC0.
        </p>
      </footer>
    </div>
  );
}
